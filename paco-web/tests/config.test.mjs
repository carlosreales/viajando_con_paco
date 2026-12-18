import {test} from 'node:test';import assert from 'node:assert/strict';
import {configFrom,publicConfig} from '../lib/config.mjs';
test('config fails closed and never exposes server secret',()=>{
 assert.equal(configFrom({}).ready,false);
 const c=configFrom({SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_example',SUPABASE_SERVICE_ROLE_KEY:'sb_secret_private'});
 assert.equal(c.ready,true);assert.equal(JSON.stringify(publicConfig(c)).includes('sb_secret_private'),false);
 assert.equal(publicConfig(c).photosEnabled,true);
});
test('rejects secret used as public key, arbitrary upstream and remote HTTP origin',()=>{
 for(const env of [
 {SUPABASE_PUBLISHABLE_KEY:'sb_secret_nope'},
 {SUPABASE_URL:'http://project.supabase.co'},
 {SUPABASE_URL:'https://attacker.test'},
 {APP_ORIGIN:'http://public.test'},
 {HOST:'public.test'},
 {PORT:'-1'}
 ])assert.throws(()=>configFrom(env));
});
test('accepts the Hostinger bind address and platform-assigned port',()=>{
 const config=configFrom({HOST:'0.0.0.0',PORT:'8080',APP_ORIGIN:'https://paco.example.com'});
 assert.equal(config.host,'0.0.0.0');assert.equal(config.port,8080);
});
test('uses Hostinger’s production port when PORT is not configured',()=>{
 assert.equal(configFrom({NODE_ENV:'production'}).port,3000);
 assert.equal(configFrom({}).port,4174);
});

test('local development accepts localhost and 127.0.0.1 alike; production origins stay exact',()=>{
 assert.deepEqual(configFrom({}).allowedOrigins,['http://127.0.0.1:4174','http://localhost:4174']);
 assert.deepEqual(configFrom({APP_ORIGIN:'http://localhost:5000',PORT:'5000'}).allowedOrigins,['http://localhost:5000','http://127.0.0.1:5000']);
 assert.deepEqual(configFrom({APP_ORIGIN:'https://viajandoconpaco.com'}).allowedOrigins,['https://viajandoconpaco.com']);
});
test('a public key pasted as the server key disables photos instead of failing silently at upload time',()=>{
 const base={SUPABASE_URL:'https://project.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_example'};
 const anon='x.'+Buffer.from(JSON.stringify({role:'anon'})).toString('base64url')+'.y',service='x.'+Buffer.from(JSON.stringify({role:'service_role'})).toString('base64url')+'.y';
 for(const wrong of ['sb_publishable_example','sb_publishable_other',anon,'not-a-key']){
  const c=configFrom({...base,SUPABASE_SERVICE_ROLE_KEY:wrong});
  assert.equal(c.serviceKey,'');assert.equal(c.serviceKeyProblem,'SERVICE_KEY_IS_NOT_SECRET');assert.equal(publicConfig(c).photosEnabled,false);
 }
 for(const right of ['sb_secret_example',service]){
  const c=configFrom({...base,SUPABASE_SERVICE_ROLE_KEY:right});
  assert.equal(c.serviceKey,right);assert.equal(c.serviceKeyProblem,'');assert.equal(publicConfig(c).photosEnabled,true);
 }
});
