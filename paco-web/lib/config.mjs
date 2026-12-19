export function configFrom(env){
 const defaultPort=env.NODE_ENV==='production'?3000:4174;
 const port=Number(env.PORT||defaultPort);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('INVALID_PORT');
 const host=env.HOST||'127.0.0.1';
 if(!['127.0.0.1','localhost','0.0.0.0'].includes(host))throw Error('INVALID_HOST');
 const origin=env.APP_ORIGIN||'http://127.0.0.1:'+port;
 const app=new URL(origin);
 if(app.origin!==origin||!['http:','https:'].includes(app.protocol))throw Error('INVALID_ORIGIN');
 if(app.protocol==='http:'&&!['127.0.0.1','localhost'].includes(app.hostname))throw Error('HTTPS_REQUIRED');
 const url=env.SUPABASE_URL||'',key=env.SUPABASE_PUBLISHABLE_KEY||'';
 if(url){const u=new URL(url);if(u.protocol!=='https:'||!u.hostname.endsWith('.supabase.co')||u.pathname!=='/'||u.search||u.username||u.password)throw Error('INVALID_SUPABASE_URL');}
 if(key&&!key.startsWith('sb_publishable_')){
  try{const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url').toString());if(claims.role!=='anon')throw Error();}catch{throw Error('PUBLIC_KEY_MUST_BE_ANON');}
 }
 // Orígenes adicionales autorizados a llamar a /api (p. ej. la app híbrida: capacitor://localhost, https://localhost).
 const extraOrigins=String(env.EXTRA_ORIGINS||'').split(',').map(v=>v.trim()).filter(Boolean);
 for(const extra of extraOrigins){
  const u=new URL(extra);
  const native=extra==='capacitor://localhost'||extra==='https://localhost'||extra==='http://localhost';
  if(!native&&(u.protocol!=='https:'||u.origin!==extra))throw Error('INVALID_EXTRA_ORIGIN');
 }
 const supportEmail=String(env.SUPPORT_EMAIL||'').trim();
 if(supportEmail&&!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(supportEmail))throw Error('INVALID_SUPPORT_EMAIL');
 const legalName=String(env.LEGAL_NAME||'').trim().slice(0,120);
 // En desarrollo, localhost y 127.0.0.1 son la misma máquina: se aceptan los dos para que las fotos
 // y los borrados funcionen se abra la app con una dirección u otra. Solo afecta a orígenes locales.
 if(app.protocol==='http:')extraOrigins.push('http://'+(app.hostname==='localhost'?'127.0.0.1':'localhost')+(app.port?':'+app.port:''));
 // La clave de servidor debe ser la secreta (sb_secret_… o JWT con rol service_role). Si por error se pega la pública,
 // Supabase trata al servidor como visitante anónimo y rechaza guardar fotos y borrar datos: se desactiva y se avisa.
 let serviceKey=String(env.SUPABASE_SERVICE_ROLE_KEY||'').trim(),serviceKeyProblem='';
 if(serviceKey){
  let role='';
  if(!serviceKey.startsWith('sb_')){try{role=JSON.parse(Buffer.from(serviceKey.split('.')[1],'base64url').toString()).role||'';}catch{role='invalid';}}
  if(serviceKey===key||serviceKey.startsWith('sb_publishable_')||(role&&role!=='service_role')){serviceKeyProblem='SERVICE_KEY_IS_NOT_SECRET';serviceKey='';}
 }
 // Clave de Google Places: solo la usa el servidor para buscar veterinarios y tiendas cercanas. Nunca llega al navegador.
 const placesKey=String(env.GOOGLE_PLACES_API_KEY||'').trim();
 if(placesKey&&!/^[A-Za-z0-9_-]{20,120}$/.test(placesKey))throw Error('INVALID_PLACES_KEY');
 return {port,host,origin,url,key,serviceKey,serviceKeyProblem,placesKey,ready:!!(url&&key),allowedOrigins:[origin,...extraOrigins],supportEmail,legalName};
}
export function publicConfig(config){return {configured:config.ready,url:config.ready?config.url:'',publishableKey:config.ready?config.key:'',origin:config.origin,photosEnabled:config.ready&&!!config.serviceKey,supportEmail:config.supportEmail||'',placesEnabled:config.ready&&!!config.placesKey};}

