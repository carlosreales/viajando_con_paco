import {test} from 'node:test';import assert from 'node:assert/strict';import {createBackend,isUnauthenticated,message} from '../src/backend.js';
test('Auth calls provider; verification scopes recovery and signup; reset signs out globally',async()=>{
 const calls=[];const auth={};
 for(const method of ['signInWithPassword','signUp','verifyOtp','resetPasswordForEmail','updateUser','signOut','resend']){
  auth[method]=async params=>{calls.push([method,params]);return {data:{},error:null};};
 }
 const api=createBackend({}, {auth});
 await api.login('a@example.com','password-123');await api.verify('a@example.com','123456','signup');
 await api.verify('a@example.com','123456','recovery');await api.reset('new-password-123');
 assert.equal(calls[0][0],'signInWithPassword');
 assert.equal(calls[1][1].type,'signup');assert.equal(calls[2][1].type,'recovery');
 assert.deepEqual(calls.at(-1),['signOut',{scope:'global'}]);
});
test('Registration refuses unverified auto-login configuration',async()=>{
 let out=false;
 const api=createBackend({}, {auth:{signUp:async()=>({data:{session:{}},error:null}),signOut:async()=>{out=true;return {};}}});
 await assert.rejects(api.register('a@example.com','password-123'),/EMAIL_CONFIRMATION_REQUIRED/);assert.equal(out,true);
});
test('Authentication emails return to the verified browser origin when it is supplied',async()=>{
 const calls=[];const auth={
  signUp:async value=>{calls.push(['signUp',value]);return {data:{},error:null};},
  resetPasswordForEmail:async (...value)=>{calls.push(['resetPasswordForEmail',...value]);return {data:{},error:null};},
  resend:async value=>{calls.push(['resend',value]);return {data:{},error:null};}
 };
 const api=createBackend({origin:'http://127.0.0.1:4174',authRedirectTo:'https://viajandoconpaco.com'}, {auth});
 await api.register('a@example.com','password-123');await api.recover('a@example.com');await api.resend('a@example.com','recovery');
 assert.equal(calls[0][1].options.emailRedirectTo,'https://viajandoconpaco.com');
 assert.equal(calls[1][2].redirectTo,'https://viajandoconpaco.com');
 assert.equal(calls[2][2].redirectTo,'https://viajandoconpaco.com');
});
test('Photo upload preserves server status and makes expired sessions actionable',async()=>{
 const auth={getSession:async()=>({data:{session:{access_token:'token'}}})};
 const api=createBackend({}, {auth});const originalFetch=globalThis.fetch;
 globalThis.fetch=async()=>({ok:false,status:401,json:async()=>({error:'UNAUTHENTICATED'})});
 try{
  await assert.rejects(api.upload('pet','123e4567-e89b-12d3-a456-426614174000',new Blob(['photo'])),error=>{
   assert.equal(error.status,401);assert.equal(error.message,'UNAUTHENTICATED');assert.equal(isUnauthenticated(error),true);return true;
  });
 }finally{globalThis.fetch=originalFetch;}
 assert.equal(message({status:401}),'Tu sesión ha caducado. Vuelve a iniciar sesión.');
 assert.match(message(Error('PHOTO_UPLOAD_FAILED')),/No pudimos guardar la foto/);
 assert.match(message(Error('ORIGIN_NOT_ALLOWED')),/dirección oficial/);
});

test('Sign-out is local by default; deletions go through the authenticated server API',async()=>{
 const outs=[],requests=[];
 const auth={signOut:async value=>{outs.push(value);return {error:null};},getSession:async()=>({data:{session:{access_token:'token'}}}),signInWithPassword:async({password})=>password==='right-password'?{data:{user:{id:'user-1'}},error:null}:{data:{},error:{message:'bad'}}};
 const api=createBackend({apiBase:'https://app.example'}, {auth});const originalFetch=globalThis.fetch;
 globalThis.fetch=async(url,options)=>{requests.push([url,options]);return {ok:true,status:200,json:async()=>({deleted:true})};};
 try{
  await api.logout();assert.deepEqual(outs[0],{scope:'local'});
  await api.logoutEverywhere();assert.deepEqual(outs[1],{scope:'global'});
  await api.deleteMemory('m1');await api.deletePet('p1');await api.removePhoto('pet','p1');
  assert.deepEqual(requests.map(r=>r[1].method+' '+r[0]),['DELETE https://app.example/api/memories?id=m1','DELETE https://app.example/api/pets?id=p1','DELETE https://app.example/api/photos?kind=pet&id=p1']);
  assert.equal(requests[0][1].headers.Authorization,'Bearer token');
  await assert.rejects(api.deleteAccount('a@example.com','wrong'),/WRONG_PASSWORD/);assert.equal(requests.length,3);
  await api.deleteAccount('a@example.com','right-password');
  assert.equal(requests[3][0],'https://app.example/api/account');assert.equal(requests[3][1].headers['X-Confirm-Delete'],'user-1');
 }finally{globalThis.fetch=originalFetch;}
});
test('Export includes vaccinations; diary photos are signed in one batch',async()=>{
 const rows={paco_pets:[{id:'p1'}],paco_memories:[{id:'m1'}],paco_vaccinations:[{id:'v1'}]};let batches=0;
 const query=table=>{const q={select:()=>q,eq:()=>q,order:()=>q,limit:()=>q,then:resolve=>resolve({data:rows[table],error:null})};return q;};
 const storage={from:()=>({createSignedUrls:async paths=>{batches++;return {data:paths.map(path=>({path,signedUrl:'signed:'+path,error:null})),error:null};}})};
 const api=createBackend({}, {from:query,storage});
 const data=await api.exportData();assert.equal(data.items[0].vaccinations[0].id,'v1');assert.equal(data.items[0].memories[0].id,'m1');
 const urls=await api.signedPhotos(['a.jpg',null,'b.jpg','a.jpg']);assert.equal(batches,1);assert.deepEqual(urls,{'a.jpg':'signed:a.jpg','b.jpg':'signed:b.jpg'});
 assert.deepEqual(await api.signedPhotos([null]),{});assert.equal(batches,1);
});
test('Registering an email that already has a confirmed account says so instead of promising an email',async()=>{
 const api=createBackend({}, {auth:{signUp:async()=>({data:{user:{id:'x',identities:[]},session:null},error:null})}});
 await assert.rejects(api.register('a@example.com','password-123'),/EMAIL_ALREADY_REGISTERED/);
 assert.match(message(Error('EMAIL_ALREADY_REGISTERED')),/Ya existe una cuenta/);
 const fresh=createBackend({}, {auth:{signUp:async()=>({data:{user:{id:'x',identities:[{id:'i'}]},session:null},error:null})}});
 assert.equal((await fresh.register('b@example.com','password-123')).user.id,'x');
});
