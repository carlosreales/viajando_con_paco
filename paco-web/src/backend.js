export function isUnauthenticated(error){
 const text=String(error?.message||error?.error||'');
 return error?.status===401||text.includes('UNAUTHENTICATED');
}
// Traduce los códigos técnicos a frases que cualquier persona pueda entender y resolver.
const MESSAGES=[
 ['PACO_PET_LIMIT','Por ahora puedes tener dos mascotas en tu cuenta.'],
 ['PACO_MEMORY_LIMIT','Has llegado al máximo de recuerdos para esta mascota.'],
 ['PACO_BIRTH_AFTER_MEMORY','Hay recuerdos anteriores a esa fecha de nacimiento. Cambia primero esos recuerdos.'],
 ['PACO_INVALID_VACCINATION_DATE','La fecha de la vacuna debe estar entre su nacimiento y hoy.'],
 ['PACO_INVALID_VACCINATION_DUE_DATE','La próxima dosis no puede ser anterior a la fecha de la vacuna.'],
 ['PACO_INVALID_DATE','Revisa la fecha: no puede ser futura ni anterior a su nacimiento.'],
 ['PHOTO_TOO_LARGE','La foto es demasiado grande. Prueba con otra.'],
 ['PHOTO_FORMAT','No pudimos leer esa foto. Prueba con otra imagen.'],
 ['PHOTO_INVALID','No pudimos leer esa foto. Prueba con otra imagen.'],
 ['PHOTOS_NOT_CONFIGURED','Las fotos no están disponibles en este momento.'],
 ['SERVICE_NOT_CONFIGURED','Esta función no está disponible en este momento.'],
 ['ORIGIN_NOT_ALLOWED','Abre Pawco desde su dirección oficial e inténtalo de nuevo.'],
 ['PHOTO_UPLOAD_FAILED','No pudimos guardar la foto. Inténtalo de nuevo en un momento.'],
 ['PHOTO_LINK_FAILED','No pudimos guardar la foto. No se cambió nada; inténtalo de nuevo.'],
 ['DELETE_FAILED','No pudimos eliminarlo. No se cambió nada; inténtalo de nuevo.'],
 ['STORAGE_UNAVAILABLE','No pudimos completar la operación. Inténtalo de nuevo en un momento.'],
 ['WRONG_PASSWORD','La contraseña no es correcta.'],
 ['PACO_INVALID_HEALTH_DATE','La fecha debe estar entre su nacimiento y hoy.'],
 ['PACO_INVALID_HEALTH_DUE_DATE','La próxima fecha no puede ser anterior a la del registro.'],
 ['PACO_HEALTH_LIMIT','Has llegado al máximo de registros de salud para esta mascota.'],
 ['PLACES_NOT_CONFIGURED','La búsqueda de lugares cercanos no está disponible en este momento.'],
 ['PLACES_UNAVAILABLE','No pudimos consultar los lugares cercanos. Inténtalo de nuevo en un momento.'],
 ['EMAIL_ALREADY_REGISTERED','Ya existe una cuenta con ese correo. Inicia sesión o recupera tu contraseña.'],
 ['NOT_FOUND','No lo encontramos. Puede que ya se haya eliminado.'],
 ['TRY_LATER','Hay demasiadas operaciones a la vez. Espera un momento e inténtalo de nuevo.']
];
export function message(error){
 const text=String(error?.message||error?.error||'');
 for(const [code,phrase]of MESSAGES)if(text.includes(code))return phrase;
 if(isUnauthenticated(error))return 'Tu sesión ha caducado. Vuelve a iniciar sesión.';
 return 'No se pudo completar. Revisa tu conexión e inténtalo de nuevo.';
}
async function responseData(response){
 try{return await response.json();}catch{return {error:'SERVER_ERROR'};}
}
function serverError(response,result){
 const error=Error(result?.error||'SERVER_ERROR');error.status=response.status;return error;
}
function checked(result){if(result.error)throw result.error;return result.data;}
function authRedirect(config){return config.authRedirectTo||config.origin;}
export function createBackend(config,injected,createClient){
 if(!injected&&typeof createClient!=='function')throw Error('SUPABASE_CLIENT_UNAVAILABLE');
 const client=injected||createClient(config.url,config.publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,flowType:'pkce',...(config.authStorage?{storage:config.authStorage}:{})}});
 // apiBase vacío en la web; en la app híbrida apunta al servidor publicado.
 const base=config.apiBase||'';
 async function server(method,path,{body,headers={}}={}){
  const {data}=await client.auth.getSession();
  if(!data.session)throw Error('UNAUTHENTICATED');
  const response=await fetch(base+path,{method,headers:{Authorization:'Bearer '+data.session.access_token,...headers},body});
  const result=await responseData(response);if(!response.ok)throw serverError(response,result);return result;
 }
 return {
  client,
  async user(){const {data,error}=await client.auth.getUser();return error?null:data.user;},
  async login(email,password){return checked(await client.auth.signInWithPassword({email,password}));},
  async register(email,password){
   const result=await client.auth.signUp({email,password,options:{emailRedirectTo:authRedirect(config)}});
   if(result.data?.session){await client.auth.signOut();throw Error('EMAIL_CONFIRMATION_REQUIRED');}
   // Para un correo ya registrado y confirmado, Supabase responde "bien" con un usuario sin identidades y no envía nada.
   // Se avisa a la persona en lugar de dejarla esperando un correo que nunca llegará.
   const identities=result.data?.user?.identities;
   if(!result.error&&Array.isArray(identities)&&identities.length===0)throw Error('EMAIL_ALREADY_REGISTERED');
   return checked(result);
  },
  async verify(email,token,purpose){return checked(await client.auth.verifyOtp({email,token,type:purpose==='recovery'?'recovery':'signup'}));},
  async recover(email){return checked(await client.auth.resetPasswordForEmail(email,{redirectTo:authRedirect(config)}));},
  async resend(email,purpose){return purpose==='recovery'?checked(await client.auth.resetPasswordForEmail(email,{redirectTo:authRedirect(config)})):checked(await client.auth.resend({type:'signup',email,options:{emailRedirectTo:authRedirect(config)}}));},
  async reset(password){checked(await client.auth.updateUser({password}));checked(await client.auth.signOut({scope:'global'}));},
  // Salir solo de este dispositivo es lo habitual; "todos los dispositivos" queda como opción aparte.
  async logout(){checked(await client.auth.signOut({scope:'local'}));},
  async logoutEverywhere(){checked(await client.auth.signOut({scope:'global'}));},
  async pets(){return checked(await client.from('paco_pets').select('*').order('created_at'));},
  async savePet(p,id,editing){
   const body={name:p.name.trim(),species:p.species,birth_date:p.birthDate,estimated:p.estimated,breed:p.breed||'',gender:p.gender||'UNKNOWN',weight:p.weight?Number(String(p.weight).replace(',','.')):null};
   if(editing)return checked(await client.from('paco_pets').update(body).eq('id',id).select().single());
   const result=await client.from('paco_pets').insert({...body,id}).select().single();
   if(result.error?.code==='23505')return checked(await client.from('paco_pets').update(body).eq('id',id).select().single());
   return checked(result);
  },
  async deletePet(id){return server('DELETE','/api/pets?id='+encodeURIComponent(id));},
  async memories(petId){return checked(await client.from('paco_memories').select('*').eq('pet_id',petId).order('event_date',{ascending:false}).order('id').limit(500));},
  async saveMemory(p,id,editing){
   const body={title:p.title.trim(),event_date:p.date,note:p.note||''};
   if(editing)return checked(await client.from('paco_memories').update(body).eq('id',id).select().single());
   const result=await client.from('paco_memories').insert({...body,pet_id:p.petId,id}).select().single();
   if(result.error?.code==='23505')return checked(await client.from('paco_memories').select('*').eq('id',id).single());
   return checked(result);
  },
  async deleteMemory(id){return server('DELETE','/api/memories?id='+encodeURIComponent(id));},
  async vaccinations(petId){return checked(await client.from('paco_vaccinations').select('*').eq('pet_id',petId).order('next_due_on',{ascending:true,nullsFirst:false}).order('administered_on',{ascending:false}).order('id'));},
  async saveVaccination(v,id,editing){
   const body={vaccine_name:v.vaccineName.trim(),administered_on:v.administeredOn,next_due_on:v.nextDueOn||null,notes:v.notes||''};
   if(editing)return checked(await client.from('paco_vaccinations').update(body).eq('id',id).select().single());
   const result=await client.from('paco_vaccinations').insert({...body,id,pet_id:v.petId}).select().single();
   if(result.error?.code==='23505')return checked(await client.from('paco_vaccinations').select('*').eq('id',id).single());
   return checked(result);
  },
  async deleteVaccination(id){return checked(await client.from('paco_vaccinations').delete().eq('id',id));},
  async healthRecords(petId){return checked(await client.from('paco_health_records').select('*').eq('pet_id',petId).order('happened_on',{ascending:false}).order('id').limit(1000));},
  async saveHealthRecord(r,id,editing){
   const body={title:r.title.trim(),happened_on:r.happenedOn,next_due_on:r.nextDueOn||null,weight:r.weight?Number(String(r.weight).replace(',','.')):null,notes:r.notes||''};
   if(editing)return checked(await client.from('paco_health_records').update(body).eq('id',id).select().single());
   const result=await client.from('paco_health_records').insert({...body,id,pet_id:r.petId,kind:r.kind}).select().single();
   if(result.error?.code==='23505')return checked(await client.from('paco_health_records').select('*').eq('id',id).single());
   return checked(result);
  },
  async deleteHealthRecord(id){return checked(await client.from('paco_health_records').delete().eq('id',id));},
  async updatePetWeight(id,weight){return checked(await client.from('paco_pets').update({weight}).eq('id',id).select().single());},
  // La ubicación viaja en el cuerpo de la petición, nunca en la dirección, y el servidor no la guarda.
  async nearby(kind,lat,lng){return server('POST','/api/places',{headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,lat,lng})});},
  async signedPhoto(path){if(!path)return '';const result=await client.storage.from('paco-photos').createSignedUrl(path,3600);return result.error?'':result.data.signedUrl;},
  // Una sola llamada para todas las fotos del diario, en lugar de una por recuerdo.
  async signedPhotos(paths){
   const wanted=[...new Set(paths.filter(Boolean))],urls={};
   if(!wanted.length)return urls;
   const result=await client.storage.from('paco-photos').createSignedUrls(wanted,3600);
   if(result.error)return urls;
   for(const item of result.data||[])if(!item.error&&item.signedUrl)urls[item.path]=item.signedUrl;
   return urls;
  },
  async upload(kind,id,file){
   if(!file||file.size>8388608)throw Error('PHOTO_TOO_LARGE');
   return server('POST','/api/photos?kind='+kind+'&id='+encodeURIComponent(id),{headers:{'Content-Type':'application/octet-stream'},body:file});
  },
  async removePhoto(kind,id){return server('DELETE','/api/photos?kind='+kind+'&id='+encodeURIComponent(id));},
  // Copia completa de los datos del usuario: mascotas, recuerdos y vacunas.
  async exportData(){
   const pets=await this.pets();
   const items=await Promise.all(pets.map(async pet=>({pet,memories:await this.memories(pet.id),vaccinations:await this.vaccinations(pet.id),health:await this.healthRecords(pet.id)})));
   return {version:3,exportedAt:new Date().toISOString(),items};
  },
  // Se vuelve a pedir la contraseña antes de un borrado que no se puede deshacer.
  async deleteAccount(email,password){
   const login=await client.auth.signInWithPassword({email,password});
   if(login.error||!login.data?.user)throw Error('WRONG_PASSWORD');
   await server('DELETE','/api/account',{headers:{'X-Confirm-Delete':login.data.user.id}});
   try{await client.auth.signOut({scope:'local'});}catch{/* la cuenta ya no existe */}
  }
 };
}
