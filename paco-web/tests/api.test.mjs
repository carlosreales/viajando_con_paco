import {test} from 'node:test';import assert from 'node:assert/strict';import {existsSync} from 'node:fs';import sharp from 'sharp';
import {createServer} from '../server.mjs';import {configFrom} from '../lib/config.mjs';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const PET='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',MEMORY='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',OTHER_PET='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
// Supabase simulado: el cliente del usuario solo ve sus filas (como RLS); el de servicio lo ve todo.
function fakeSupabase(){
 const db={
  tokens:{'token-a':A,'token-b':B},users:new Set([A,B]),
  paco_pets:[{id:PET,owner_id:A,photo_path:A+'/'+PET+'/pet.jpg'},{id:OTHER_PET,owner_id:B,photo_path:null}],
  paco_memories:[{id:MEMORY,owner_id:A,pet_id:PET,photo_path:A+'/'+PET+'/memory.jpg'}],
  files:new Set([A+'/'+PET+'/pet.jpg',A+'/'+PET+'/memory.jpg',B+'/'+OTHER_PET+'/other.jpg'])
 };
 function createClient(url,key,options){
  const token=/^Bearer (.+)$/.exec(options?.global?.headers?.Authorization||'')?.[1],service=key==='sb_secret_test';
  const viewer=db.tokens[token];
  const visible=table=>db[table].filter(row=>service||row.owner_id===viewer);
  function from(table){
   const filters=[];let action='select',patch=null;
   const run=()=>{
    const rows=visible(table).filter(row=>filters.every(([column,value])=>row[column]===value));
    if(action==='update')rows.forEach(row=>Object.assign(row,patch));
    if(action==='delete'){
     db[table]=db[table].filter(row=>!rows.includes(row));
     if(table==='paco_pets')db.paco_memories=db.paco_memories.filter(memory=>!rows.some(pet=>pet.id===memory.pet_id));
    }
    return rows;
   };
   const q={select:()=>q,eq:(column,value)=>{filters.push([column,value]);return q;},update:value=>{action='update';patch=value;return q;},delete:()=>{action='delete';return q;},
    single:async()=>{const rows=run();return rows.length===1?{data:{...rows[0]},error:null}:{data:null,error:{message:'no rows'}};},
    then:(resolve,reject)=>Promise.resolve({data:run(),error:null}).then(resolve,reject)};
   return q;
  }
  const storage={from:()=>({
   upload:async path=>{db.files.add(path);return {error:null};},
   remove:async paths=>{paths.forEach(path=>db.files.delete(path));return {error:null};},
   list:async prefix=>{
    const names=new Map();
    for(const file of db.files)if(file.startsWith(prefix+'/')){const rest=file.slice(prefix.length+1),folder=rest.includes('/');names.set(rest.split('/')[0],folder);}
    return {data:[...names].map(([name,folder])=>({name,id:folder?null:'object-id',metadata:folder?null:{}})),error:null};
   }
  })};
  const auth={getUser:async value=>db.tokens[value]&&db.users.has(db.tokens[value])?{data:{user:{id:db.tokens[value]}},error:null}:{data:{user:null},error:{message:'invalid'}},
   admin:{deleteUser:async id=>{db.users.delete(id);for(const table of ['paco_pets','paco_memories'])db[table]=db[table].filter(row=>row.owner_id!==id);return {error:null};}}};
  return {from,storage,auth};
 }
 return {db,createClient};
}
async function withServer(run,env={},deps={}){
 const fake=fakeSupabase();
 const config=configFrom({SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_example',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_test',APP_ORIGIN:'http://127.0.0.1:4174',...env});
 const server=createServer(config,{createClient:fake.createClient,...deps});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const call=(method,path,{token='token-a',origin=config.origin,headers={},body}={})=>fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{}),...headers},body});
 try{await run({call,db:fake.db,base,config});}finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
}
test('API rejects anonymous callers, foreign origins and malformed requests before touching data',async()=>{
 await withServer(async({call,db,base})=>{
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY,{token:null})).status,401);
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY,{token:'forged'})).status,401);
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY,{origin:'https://evil.example'})).status,403);
  assert.equal((await call('DELETE','/api/memories?id=not-a-uuid')).status,400);
  assert.equal((await call('GET','/api/memories')).status,405);assert.equal((await call('GET','/api/unknown')).status,404);
  assert.equal((await fetch(base+'/%E0%A4%A')).status,400);
  assert.equal(db.paco_memories.length,1);assert.equal(db.files.size,3);
 });
});
test('Hybrid app origins are allowed only when configured, including the CORS preflight',async()=>{
 await withServer(async({call})=>{
  const denied=await call('OPTIONS','/api/photos',{token:null,origin:'capacitor://localhost'});assert.equal(denied.status,403);assert.equal(denied.headers.get('access-control-allow-origin'),null);
 });
 await withServer(async({call})=>{
  const allowed=await call('OPTIONS','/api/photos',{token:null,origin:'capacitor://localhost'});
  assert.equal(allowed.status,204);assert.equal(allowed.headers.get('access-control-allow-origin'),'capacitor://localhost');assert.match(allowed.headers.get('access-control-allow-headers'),/Authorization/);
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY,{origin:'capacitor://localhost'})).status,200);
 },{EXTRA_ORIGINS:'capacitor://localhost,https://localhost'});
 assert.throws(()=>configFrom({EXTRA_ORIGINS:'http://evil.example'}));
});
test('A memory can only be deleted by its owner, and its photo goes with it',async()=>{
 await withServer(async({call,db})=>{
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY,{token:'token-b'})).status,404);assert.equal(db.paco_memories.length,1);
  assert.equal((await call('DELETE','/api/memories?id='+MEMORY)).status,200);
  assert.equal(db.paco_memories.length,0);assert.equal(db.files.has(A+'/'+PET+'/memory.jpg'),false);assert.equal(db.files.has(A+'/'+PET+'/pet.jpg'),true);
 });
});
test('Removing a photo keeps the record; deleting a pet removes its memories and every photo of that pet only',async()=>{
 await withServer(async({call,db})=>{
  assert.equal((await call('DELETE','/api/photos?kind=memory&id='+MEMORY)).status,200);
  assert.equal(db.paco_memories[0].photo_path,null);assert.equal(db.files.has(A+'/'+PET+'/memory.jpg'),false);
  assert.equal((await call('DELETE','/api/pets?id='+OTHER_PET)).status,404);
  assert.equal((await call('DELETE','/api/pets?id='+PET)).status,200);
  assert.equal(db.paco_pets.some(pet=>pet.id===PET),false);assert.equal(db.paco_memories.length,0);
  assert.deepEqual([...db.files],[B+'/'+OTHER_PET+'/other.jpg']);
 });
});
test('Account deletion needs explicit confirmation and erases the user, their rows and their photos',async()=>{
 await withServer(async({call,db})=>{
  assert.equal((await call('DELETE','/api/account')).status,400);
  assert.equal((await call('DELETE','/api/account',{headers:{'X-Confirm-Delete':B}})).status,400);
  assert.equal(db.users.has(A),true);assert.equal(db.files.size,3);
  assert.equal((await call('DELETE','/api/account',{headers:{'X-Confirm-Delete':A}})).status,200);
  assert.equal(db.users.has(A),false);assert.equal(db.paco_pets.some(pet=>pet.owner_id===A),false);
  assert.deepEqual([...db.files],[B+'/'+OTHER_PET+'/other.jpg']);assert.equal(db.users.has(B),true);
  assert.equal((await call('DELETE','/api/account',{headers:{'X-Confirm-Delete':A}})).status,401);
 });
});
test('Photo upload stores a normalized JPEG for the owner and replaces the previous file',async()=>{
 await withServer(async({call,db})=>{
  const photo=await sharp({create:{width:40,height:30,channels:3,background:'#3366aa'}}).png().toBuffer();
  assert.equal((await call('POST','/api/photos?kind=pet&id='+PET,{token:'token-b',body:photo})).status,404);
  const response=await call('POST','/api/photos?kind=pet&id='+PET,{body:photo});assert.equal(response.status,200);
  const {photo_path}=await response.json();assert.match(photo_path,new RegExp('^'+A+'/'+PET+'/.+\\.jpg$'));
  assert.equal(db.paco_pets[0].photo_path,photo_path);assert.equal(db.files.has(photo_path),true);assert.equal(db.files.has(A+'/'+PET+'/pet.jpg'),false);
  assert.equal((await call('POST','/api/photos?kind=pet&id='+PET,{body:Buffer.from('<svg></svg>')})).status,400);
 });
});
test('Static shell: installable assets, legal pages and security headers',{skip:!existsSync(new URL('../dist/index.html',import.meta.url))&&'ejecuta npm run build'},async()=>{
 await withServer(async({base})=>{
  const manifest=await fetch(base+'/manifest.webmanifest');assert.equal(manifest.status,200);assert.match(manifest.headers.get('content-type'),/manifest\+json/);
  const font=await fetch(base+'/fonts/bricolage-grotesque-400.ttf');assert.equal(font.status,200);assert.match(font.headers.get('cache-control'),/max-age=604800/);
  assert.equal((await fetch(base+'/icons/icon-192.png')).status,200);
  const home=await fetch(base+'/');assert.equal(home.status,200);assert.doesNotMatch(home.headers.get('content-security-policy'),/esm\.sh/);
  assert.equal((await fetch(base+'/',{headers:{'If-None-Match':home.headers.get('etag')}})).status,304);
  const privacy=await (await fetch(base+'/privacidad')).text();assert.match(privacy,/Política de privacidad/);assert.match(privacy,/mailto:hola@pawco\.test/);assert.match(privacy,/Ana &amp; Cía/);assert.doesNotMatch(privacy,/\{\{/);
  for(const page of ['/terminos','/eliminar-cuenta','/ayuda'])assert.equal((await fetch(base+page)).status,200);
  // Detector de mascotas: se sirve desde el propio dominio (sin terceros) y el modelo queda en caché.
  assert.match((await fetch(base+'/detector.js')).headers.get('content-type'),/javascript/);
  const model=await fetch(base+'/models/coco-ssd/model.json');assert.equal(model.status,200);assert.match(model.headers.get('content-type'),/application\/json/);
  const weights=await fetch(base+'/models/coco-ssd/weights.bin',{method:'HEAD'});assert.equal(weights.status,200);assert.match(weights.headers.get('cache-control'),/max-age=604800/);
  assert.equal((await fetch(base+'/.env')).status,404);assert.equal((await fetch(base+'/..%2f.env')).status,404);
 },{SUPPORT_EMAIL:'hola@pawco.test',LEGAL_NAME:'Ana & Cía'});
});
test('Nearby places: needs a session and a key, keeps the key server-side and returns only what the app shows',async()=>{
 await withServer(async({call})=>{
  assert.equal((await call('POST','/api/places',{body:JSON.stringify({kind:'vet',lat:41.39,lng:2.16})})).status,503);
 });
 const calls=[];
 const google=async(url,options)=>{calls.push([url,options]);return {ok:true,status:200,json:async()=>({places:[
  {id:'far',displayName:{text:'Clínica Lejana'},shortFormattedAddress:'Calle 2',location:{latitude:41.43,longitude:2.16},googleMapsUri:'https://maps.google.com/?cid=2',businessStatus:'OPERATIONAL'},
  {id:'near',displayName:{text:'Veterinaria Cerca'},shortFormattedAddress:'Calle 1',location:{latitude:41.391,longitude:2.16},googleMapsUri:'https://maps.google.com/?cid=1',businessStatus:'OPERATIONAL',nationalPhoneNumber:'600 000 000'},
  {id:'closed',displayName:{text:'Cerrada para siempre'},location:{latitude:41.39,longitude:2.16},businessStatus:'CLOSED_PERMANENTLY'},
  {id:'odd',displayName:{text:'Enlace raro'},location:{latitude:41.40,longitude:2.16},googleMapsUri:'javascript:alert(1)'}
 ]})};};
 await withServer(async({call,base})=>{
  const body=JSON.stringify({kind:'vet',lat:41.39,lng:2.16});
  assert.equal((await call('POST','/api/places',{token:null,body})).status,401);
  assert.equal((await call('POST','/api/places',{origin:'https://evil.example',body})).status,403);
  assert.equal((await call('POST','/api/places',{body:JSON.stringify({kind:'bank',lat:41.39,lng:2.16})})).status,400);
  assert.equal((await call('POST','/api/places',{body:JSON.stringify({kind:'vet',lat:'x',lng:2.16})})).status,400);
  assert.equal(calls.length,0);
  const response=await call('POST','/api/places',{body});assert.equal(response.status,200);
  const {places}=await response.json();
  assert.deepEqual(places.map(place=>place.id),['near','odd','far']);
  assert.deepEqual(Object.keys(places[0]).sort(),['address','distance','id','mapsUrl','name']);
  assert.ok(places[0].distance>90&&places[0].distance<130);assert.equal(places[1].mapsUrl,'');
  const [url,options]=calls[0];assert.equal(url,'https://places.googleapis.com/v1/places:searchNearby');
  assert.equal(options.headers['X-Goog-Api-Key'],'AIzaTestKey_0123456789abcdefghij');
  assert.doesNotMatch(options.headers['X-Goog-FieldMask'],/Phone|rating|OpeningHours|websiteUri/i);
  assert.deepEqual(JSON.parse(options.body).includedTypes,['veterinary_care']);
  const shop=await call('POST','/api/places',{body:JSON.stringify({kind:'shop',lat:41.39,lng:2.16})});assert.equal(shop.status,200);
  assert.deepEqual(JSON.parse(calls[1][1].body).includedTypes,['pet_store']);
  const config=await (await fetch(base+'/api/config')).json();assert.equal(config.placesEnabled,true);assert.equal(JSON.stringify(config).includes('AIza'),false);
  for(let i=0;i<4;i++)assert.equal((await call('POST','/api/places',{body})).status,200);
  assert.equal((await call('POST','/api/places',{body})).status,429);
  assert.equal((await call('POST','/api/places',{token:'token-b',body})).status,200);
 },{GOOGLE_PLACES_API_KEY:'AIzaTestKey_0123456789abcdefghij'},{fetch:google});
 assert.throws(()=>configFrom({GOOGLE_PLACES_API_KEY:'bad key with spaces'}));
});
