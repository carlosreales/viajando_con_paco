import http from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createClient as supabaseClient} from '@supabase/supabase-js';
import {configFrom,publicConfig} from './lib/config.mjs';
import {PhotoError,normalizePhoto,readLimited,validId,MAX_FILE} from './lib/photos.mjs';

const root=fileURLToPath(new URL('./dist',import.meta.url));
const BUCKET='paco-photos';
const TYPES={
 '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
 '.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.ttf':'font/ttf','.woff2':'font/woff2',
 '.webmanifest':'application/manifest+json; charset=utf-8','.txt':'text/plain; charset=utf-8',
 '.json':'application/json; charset=utf-8','.bin':'application/octet-stream'
};
// Direcciones legibles para las páginas públicas que exigen las tiendas de aplicaciones.
const PAGES={'/':'index.html','/privacidad':'privacidad.html','/terminos':'terminos.html','/eliminar-cuenta':'eliminar-cuenta.html','/ayuda':'ayuda.html'};
// Los archivos estables se guardan una semana; el resto se revalida con ETag en cada visita.
const LONG_CACHE=new Set(['.ttf','.woff2','.png','.ico','.svg','.bin']);
const TABLES={pet:'paco_pets',memory:'paco_memories'};

// Tipos de lugar de Google para cada búsqueda de «cerca de ti».
const PLACE_TYPES={vet:['veterinary_care'],shop:['pet_store']};
// Solo campos del nivel «Pro» de Places: nombre, dirección, posición y enlace a Maps.
// Teléfono, horario y valoraciones son de un nivel más caro; se consultan abriendo el lugar en Maps.
const PLACE_FIELDS='places.id,places.displayName,places.shortFormattedAddress,places.location,places.googleMapsUri,places.businessStatus';
function distanceMeters(a,b){
 const rad=v=>v*Math.PI/180,dLat=rad(b.lat-a.lat),dLng=rad(b.lng-a.lng);
 const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLng/2)**2;
 return Math.round(12742000*Math.asin(Math.sqrt(h)));
}
async function readJson(req,max=2048){
 const chunks=[];let total=0;
 for await(const chunk of req){total+=chunk.length;if(total>max)throw new HttpError(413,'BODY_TOO_LARGE');chunks.push(chunk);}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8')||'{}');}catch{throw new HttpError(400,'INVALID_INPUT');}
}

class HttpError extends Error{constructor(status,code){super(code);this.status=status;this.code=code;}}
const escapeHtml=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function createServer(config,deps={}){
 const createClient=deps.createClient||supabaseClient,httpFetch=deps.fetch||fetch;
 const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
 const admin=config.ready&&config.serviceKey?createClient(config.url,config.serviceKey,opts):null;
 const allowed=new Set(config.allowedOrigins||[config.origin]);
 const secure=config.origin.startsWith('https:');
 const uploads=new Map(),hits=new Map(),searches=new Map(),busyUsers=new Set();let active=0;

 // Límite por ventana de un minuto. Se evalúa antes de consultar a Supabase para no amplificar tráfico.
 function limited(store,key,max){
  const now=Date.now();
  for(const [k,times]of store)if(!times.some(t=>now-t<60000))store.delete(k);
  const times=(store.get(key)||[]).filter(t=>now-t<60000);
  if(times.length>=max)return true;
  store.set(key,[...times,now]);return false;
 }
 async function authenticate(req){
  const token=/^Bearer (.+)$/.exec(req.headers.authorization||'')?.[1];
  if(!token||token.length>8192)throw new HttpError(401,'UNAUTHENTICATED');
  const client=createClient(config.url,config.key,{...opts,global:{headers:{Authorization:'Bearer '+token}}});
  const {data,error}=await client.auth.getUser(token);
  if(error||!data?.user)throw new HttpError(401,'UNAUTHENTICATED');
  return {user:data.user,client};
 }
 // La propiedad se comprueba con el cliente del usuario (RLS); el servicio solo actúa después.
 async function ownedRecord(client,user,kind,id){
  if(!validId(id)||!TABLES[kind])throw new HttpError(400,'INVALID_INPUT');
  const {data,error}=await client.from(TABLES[kind]).select('*').eq('id',id).single();
  if(error||!data||data.owner_id!==user.id)throw new HttpError(404,'NOT_FOUND');
  return data;
 }
 async function removeFiles(paths){
  const list=paths.filter(Boolean);
  for(let i=0;i<list.length;i+=100){
   const {error}=await admin.storage.from(BUCKET).remove(list.slice(i,i+100));
   if(error)return false;
  }
  return true;
 }
 // Devuelve todas las fotos bajo un prefijo (usuario o usuario/mascota).
 async function filesUnder(prefix,depth){
  const found=[];
  for(let offset=0;;offset+=1000){
   const {data,error}=await admin.storage.from(BUCKET).list(prefix,{limit:1000,offset});
   if(error)throw new HttpError(502,'STORAGE_UNAVAILABLE');
   for(const item of data||[]){
    const full=prefix+'/'+item.name;
    if(item.id===null||item.metadata===null){if(depth>0)found.push(...await filesUnder(full,depth-1));}
    else found.push(full);
   }
   if(!data||data.length<1000)break;
  }
  return found;
 }

 async function api(req,res,url,send){
  const route=req.method+' '+url.pathname;
  if(route==='GET /api/health')return send(200,{status:'ok'});
  if(route==='GET /api/config')return send(200,publicConfig(config));
  const known=['POST /api/photos','DELETE /api/photos','DELETE /api/memories','DELETE /api/pets','DELETE /api/account','POST /api/places'];
  const paths=['/api/health','/api/config','/api/photos','/api/memories','/api/pets','/api/account','/api/places'];
  if(!known.includes(route))return paths.includes(url.pathname)?send(405,{error:'METHOD_NOT_ALLOWED'}):send(404,{error:'NOT_FOUND'});
  const places=route==='POST /api/places';
  if(places&&!(config.ready&&config.placesKey))return send(503,{error:'PLACES_NOT_CONFIGURED'});
  if(!places&&!admin)return send(503,{error:route==='POST /api/photos'?'PHOTOS_NOT_CONFIGURED':'SERVICE_NOT_CONFIGURED'});
  if(!allowed.has(req.headers.origin))return send(403,{error:'ORIGIN_NOT_ALLOWED'});
  const ip=String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress||'unknown';
  if(limited(hits,ip,120))return send(429,{error:'TRY_LATER'});
  if(route==='POST /api/photos'&&Number(req.headers['content-length']||0)>MAX_FILE)return send(413,{error:'PHOTO_TOO_LARGE'});
  const {user,client}=await authenticate(req);

  if(places){
   // Cada búsqueda cuesta dinero en Google: solo usuarios con sesión y con un tope por minuto.
   // La ubicación llega en el cuerpo (no en la URL), se usa para esta consulta y no se guarda ni se registra.
   const body=await readJson(req),lat=Number(body.lat),lng=Number(body.lng);
   if(!PLACE_TYPES[body.kind]||!Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180)return send(400,{error:'INVALID_INPUT'});
   if(limited(searches,user.id,6))return send(429,{error:'TRY_LATER'});
   const response=await httpFetch('https://places.googleapis.com/v1/places:searchNearby',{method:'POST',
    headers:{'Content-Type':'application/json','X-Goog-Api-Key':config.placesKey,'X-Goog-FieldMask':PLACE_FIELDS},
    body:JSON.stringify({includedTypes:PLACE_TYPES[body.kind],maxResultCount:12,rankPreference:'DISTANCE',languageCode:'es',locationRestriction:{circle:{center:{latitude:lat,longitude:lng},radius:8000}}}),
    signal:AbortSignal.timeout(8000)}).catch(()=>null);
   if(!response||!response.ok){console.warn('PLACES_FAILED',response?.status||'network');return send(502,{error:'PLACES_UNAVAILABLE'});}
   const data=await response.json().catch(()=>({}));
   const found=(data.places||[]).filter(place=>(!place.businessStatus||place.businessStatus==='OPERATIONAL')&&place.location&&place.displayName?.text).map(place=>({
    id:String(place.id||''),name:String(place.displayName.text).slice(0,120),address:String(place.shortFormattedAddress||'').slice(0,200),
    mapsUrl:String(place.googleMapsUri||'').startsWith('https://')?place.googleMapsUri:'',
    distance:distanceMeters({lat,lng},{lat:place.location.latitude,lng:place.location.longitude})
   })).sort((x,y)=>x.distance-y.distance);
   return send(200,{places:found});
  }
  const id=url.searchParams.get('id'),kind=url.searchParams.get('kind');

  if(route==='POST /api/photos'){
   const record=await ownedRecord(client,user,kind,id);
   if(busyUsers.has(user.id)||active>=4||limited(uploads,user.id,40))return send(429,{error:'TRY_LATER'});
   busyUsers.add(user.id);active++;
   try{
    const bytes=await normalizePhoto(await readLimited(req));
    const petId=kind==='pet'?id:record.pet_id;
    const photoPath=user.id+'/'+petId+'/'+randomUUID()+'.jpg';
    const {error:uploadError}=await admin.storage.from(BUCKET).upload(photoPath,bytes,{contentType:'image/jpeg',upsert:false});
    if(uploadError)return send(502,{error:'PHOTO_UPLOAD_FAILED'});
    // El dueño ya fue autenticado y autorizado; la escritura de servicio se limita a ese mismo dueño.
    const {data:updated,error:updateError}=await admin.from(TABLES[kind]).update({photo_path:photoPath}).eq('id',id).eq('owner_id',user.id).select('id').single();
    if(updateError||!updated){await removeFiles([photoPath]);return send(502,{error:'PHOTO_LINK_FAILED'});}
    if(record.photo_path&&!await removeFiles([record.photo_path]))console.warn('PHOTO_CLEANUP_PENDING');
    return send(200,{photo_path:photoPath});
   }finally{busyUsers.delete(user.id);active--;}
  }

  if(route==='DELETE /api/photos'){
   const record=await ownedRecord(client,user,kind,id);
   if(!record.photo_path)return send(200,{deleted:false});
   const {error}=await admin.from(TABLES[kind]).update({photo_path:null}).eq('id',id).eq('owner_id',user.id);
   if(error)return send(502,{error:'DELETE_FAILED'});
   if(!await removeFiles([record.photo_path]))console.warn('PHOTO_CLEANUP_PENDING');
   return send(200,{deleted:true});
  }

  if(route==='DELETE /api/memories'){
   const record=await ownedRecord(client,user,'memory',id);
   const {error}=await admin.from('paco_memories').delete().eq('id',id).eq('owner_id',user.id);
   if(error)return send(502,{error:'DELETE_FAILED'});
   if(record.photo_path&&!await removeFiles([record.photo_path]))console.warn('PHOTO_CLEANUP_PENDING');
   return send(200,{deleted:true});
  }

  if(route==='DELETE /api/pets'){
   await ownedRecord(client,user,'pet',id);
   // Se reúnen las fotos antes de borrar: después ya no habría registros que las referencien.
   const photos=await filesUnder(user.id+'/'+id,0);
   const {error}=await admin.from('paco_pets').delete().eq('id',id).eq('owner_id',user.id);
   if(error)return send(502,{error:'DELETE_FAILED'});
   if(!await removeFiles(photos))console.warn('PHOTO_CLEANUP_PENDING');
   return send(200,{deleted:true});
  }

  if(route==='DELETE /api/account'){
   // Guardia contra borrados accidentales: el cliente debe enviar la confirmación explícita.
   if(req.headers['x-confirm-delete']!==user.id)return send(400,{error:'CONFIRMATION_REQUIRED'});
   const photos=await filesUnder(user.id,1);
   if(!await removeFiles(photos))return send(502,{error:'DELETE_FAILED'});
   // Las tablas paco_* se eliminan en cascada (ON DELETE CASCADE sobre auth.users).
   const {error}=await admin.auth.admin.deleteUser(user.id);
   if(error)return send(502,{error:'DELETE_FAILED'});
   console.log('ACCOUNT_DELETED');
   return send(200,{deleted:true});
  }
 }

 return http.createServer(async(req,res)=>{
  const connect=config.ready?config.url:'';
  res.setHeader('Content-Security-Policy',`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data: ${connect}; connect-src 'self' ${connect}; font-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'; form-action 'self'`);
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Permissions-Policy','geolocation=(self), microphone=(), payment=(), usb=()');
  if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000');
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
  try{
   let url;
   try{url=new URL(req.url,config.origin);decodeURIComponent(url.pathname);}catch{return send(400,{error:'BAD_REQUEST'});}
   if(url.pathname.startsWith('/api/')){
    const origin=req.headers.origin;
    if(origin&&allowed.has(origin)){
     res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
     res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type, X-Confirm-Delete');
     res.setHeader('Access-Control-Allow-Methods','GET, POST, DELETE, OPTIONS');res.setHeader('Access-Control-Max-Age','600');
    }
    if(req.method==='OPTIONS'){res.writeHead(origin&&allowed.has(origin)?204:403,{'Cache-Control':'no-store'});return res.end();}
    return await api(req,res,url,send);
   }
   if(!['GET','HEAD'].includes(req.method))return send(405,{error:'METHOD_NOT_ALLOWED'});
   const name=PAGES[url.pathname]||decodeURIComponent(url.pathname).slice(1);
   const target=path.resolve(root,name),ext=path.extname(target);
   if(!target.startsWith(root+path.sep)||!TYPES[ext])return send(404,{error:'NOT_FOUND'});
   const info=await stat(target);
   const etag='W/"'+info.size.toString(16)+'-'+Math.round(info.mtimeMs).toString(16)+'"';
   const headers={'Content-Type':TYPES[ext],'ETag':etag,'Cache-Control':LONG_CACHE.has(ext)?'public, max-age=604800':'no-cache'};
   if(req.headers['if-none-match']===etag){res.writeHead(304,headers);return res.end();}
   let bytes=await readFile(target);
   if(ext==='.html'&&name!=='index.html'){
    // Datos del responsable configurables sin tocar el código (SUPPORT_EMAIL y LEGAL_NAME).
    const email=config.supportEmail||'',owner=config.legalName||'Pawco';
    const contact=email?'<a href="mailto:'+escapeHtml(email)+'">'+escapeHtml(email)+'</a>':'el correo de soporte indicado en la aplicación';
    bytes=Buffer.from(bytes.toString('utf8').replaceAll('{{CONTACTO}}',contact).replaceAll('{{RESPONSABLE}}',escapeHtml(owner)));
    delete headers.ETag;headers['Cache-Control']='no-cache';
   }
   res.writeHead(200,headers);res.end(req.method==='HEAD'?undefined:bytes);
  }catch(error){
   if(error instanceof PhotoError)return send(error.status,{error:error.code});
   if(error instanceof HttpError)return send(error.status,{error:error.code});
   if(error.code==='ENOENT'||error.code==='EISDIR')return send(404,{error:'NOT_FOUND'});
   // Sin datos personales: solo método, ruta y tipo de fallo, para poder depurar en Hostinger.
   console.warn('REQUEST_FAILED',req.method,String(req.url||'').split('?')[0].slice(0,80),error?.name||'Error');
   if(!res.headersSent)send(500,{error:'SERVER_ERROR'});else res.end();
  }
 });
}
export function startServer(env=process.env){
 const config=configFrom(env),server=createServer(config);
 // 120 s: una foto grande por red móvil lenta no debe cortarse a mitad de la subida.
 server.requestTimeout=120000;server.headersTimeout=15000;
 server.on('error',error=>console.error('SERVER_LISTEN_FAILED',error.code||'UNKNOWN'));
 if(config.serviceKeyProblem)console.error('AVISO: SUPABASE_SERVICE_ROLE_KEY no es la clave secreta del proyecto (parece la clave pública). Las fotos y los borrados quedan desactivados hasta corregirla. En Supabase: Project Settings → API Keys → Secret key.');
 server.listen(config.port,config.host,()=>console.log('Pawco: '+config.origin+' — '+(config.ready?'Supabase configurado':'Pendiente de configuración')));
 return server;
}
if(!process.env.NODE_TEST_CONTEXT){
 try{startServer();}
 catch{console.error('Configuración inválida. Revisa .env y CONFIGURAR.md.');process.exitCode=1;}
}
