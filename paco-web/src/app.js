import {createClient} from '@supabase/supabase-js';
import {createBackend,isUnauthenticated,message} from './backend.js';
import {petError,today,ageLabel,vaccineError,vaccineReminder,formatDate,formatWeight,birthFromAge,HEALTH_KINDS,healthError,formatDistance,escapeHtml as esc} from './domain.js';
import {breedsForSpecies} from './breeds.js';
import {exifDate,photoDate} from './exif.js';

const app=document.querySelector('#app');
// En la web la API vive en el mismo dominio. La app híbrida define window.PAWCO_CONFIG.apiBase.
const API_BASE=(window.PAWCO_CONFIG&&window.PAWCO_CONFIG.apiBase)||'';
const BULK_MAX=30;
const AUTH_SCREENS=['welcome','login','register','forgot','confirm','recovery-sent'];
const TABS=['home','diary','health','profile'];
const SPECIES={DOG:'Perro',CAT:'Gato',OTHER:'Otra mascota'};
const state={
 screen:'loading',tab:'home',user:null,pets:[],pet:null,memories:[],vaccinations:[],
 email:'',purpose:'signup',busy:false,error:'',notice:'',lastSend:0,recovery:false,signedAt:0,
 petEditing:null,petRequestId:null,memoryEditing:null,memoryRequestId:null,memoryTitle:'',vaccineEditing:null,vaccineRequestId:null,
 health:[],healthAvailable:true,healthFilter:'ALL',healthKind:null,healthEditing:null,healthRequestId:null,
 nearbyKind:'vet',nearbyStatus:'idle',nearbyPlaces:[],
 bulk:{items:[],phase:'pick',summary:''}
};
let api,config;

/* ---------- Piezas de interfaz ---------- */
const ICONS={
 home:'<path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z"/>',
 diary:'<path d="M6 4h11a1 1 0 0 1 1 1v15H7a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M9 9h6M9 13h4"/>',
 plus:'<path d="M12 5v14M5 12h14"/>',
 health:'<path d="M12 20s-7-4.3-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.7 12 20 12 20z"/><path d="M9.5 12.5h1.7l.8-1.8 1 3.3.8-1.5h1.2"/>',
 profile:'<circle cx="12" cy="9" r="3.5"/><path d="M5 20c.8-3.4 3.6-5 7-5s6.2 1.6 7 5"/>',
 edit:'<path d="M5 19h3.5L19 8.5 15.5 5 5 15.5z"/><path d="m13.5 7 3.5 3.5"/>',
 camera:'<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13" r="3.2"/>',
 back:'<path d="M14.5 5.5 8 12l6.5 6.5"/>',
 pin:'<path d="M12 21s-6.5-6.1-6.5-11A6.5 6.5 0 0 1 18.5 10c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.4"/>'
};
const icon=name=>'<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">'+ICONS[name]+'</svg>';
const brand='<a href="/" class="brand" aria-label="Pawco, inicio"><img class="brand-mark" src="/paco-mark.svg" alt=""><span class="brand-copy"><strong>Pawco</strong><small>dejando huella</small></span></a>';
const legalLinks='<nav class="legal-links" aria-label="Información legal"><a href="/privacidad" target="_blank" rel="noopener">Privacidad</a><a href="/terminos" target="_blank" rel="noopener">Términos</a><a href="/ayuda" target="_blank" rel="noopener">Ayuda</a></nav>';
function field(name,label,type='text',value='',attrs='',hint=''){
 return '<label class="field"><span class="field-label">'+label+'</span>'+(hint?'<span class="field-hint">'+hint+'</span>':'')+'<input name="'+name+'" type="'+type+'" value="'+esc(value)+'" '+attrs+'></label>';
}
function textarea(name,label,value,attrs=''){
 return '<label class="field"><span class="field-label">'+label+'</span><textarea name="'+name+'" rows="4" '+attrs+'>'+esc(value)+'</textarea></label>';
}
function password(name,label,hint=''){
 const current=state.screen==='login'||state.screen==='delete-account';
 return '<div class="password-field">'+field(name,label,'password','','required '+(current?'':'minlength="10" ')+'autocomplete="'+(current?'current-password':'new-password')+'"',hint)+'<button type="button" class="text-button show-password" data-show="'+name+'">Mostrar</button></div>';
}
const submit=label=>'<button class="primary" type="submit" data-label="'+esc(label)+'">'+esc(label)+'</button>';
const backButton=()=>'<button type="button" class="back" data-action="back">'+icon('back')+'Volver</button>';
function alerts(){
 return '<p id="error" class="error" role="alert" '+(state.error?'':'hidden')+'>'+esc(state.error)+'</p>'+(state.notice?'<p class="notice" role="status">'+esc(state.notice)+'</p>':'');
}
function heading(text,body=''){
 return '<h1 class="page-title" tabindex="-1">'+text+'</h1>'+(body?'<p class="intro">'+body+'</p>':'');
}
// Campo de foto reutilizable dentro de un formulario: elegir, ver y quitar antes de guardar.
function photoField(currentUrl,kind,id){
 const enabled=config.photosEnabled;
 return '<div class="photo-field" data-kind="'+kind+'" data-id="'+esc(id||'')+'"><span class="field-label">Foto (opcional)</span>'
  +(currentUrl?'<div class="photo-current"><img src="'+esc(currentUrl)+'" alt="Foto actual"><button type="button" class="text-button danger" data-action="remove-photo">Quitar foto</button></div>':'')
  +'<input class="photo-input" id="photo-input" name="photo" type="file" accept="image/*" '+(enabled?'':'disabled')+'>'
  +'<label class="photo-picker" for="photo-input">'+icon('camera')+'<span>'+(currentUrl?'Cambiar la foto':'Elegir una foto')+'</span></label>'
  +'<div class="photo-preview" hidden><img alt="Foto elegida"><span class="photo-file-name"></span><button class="text-button" type="button" data-action="clear-photo">Quitar</button></div>'
  +'<p class="photo-status field-hint" role="status">'+(enabled?'Solo tú podrás verla.':'Las fotos no están disponibles en este momento.')+'</p></div>';
}

/* ---------- Pantallas de acceso ---------- */
function authLayout(content,footer=true){
 return '<div class="auth-shell"><aside class="story">'+brand+'<div class="story-copy"><h2>Las pequeñas cosas.<br>Una gran historia.</h2><p>Sus primeras veces, sus mejores días y su salud, en un solo lugar.</p></div><div class="dog-scene"><div class="orbit"></div><img src="/dog.svg" alt=""></div></aside><main class="auth-main"><div class="mobile-brand">'+brand+'</div><div class="form-content">'+content+'</div>'+(footer?legalLinks:'')+'</main></div>';
}
function statusScreen(title,body,actions){return authLayout(heading(title,body)+alerts()+actions,false);}
function auth(){
 const email=()=>field('email','Correo electrónico','email',state.email,'required autocomplete="email" inputmode="email" autocapitalize="none"');
 switch(state.screen){
  case 'login':return authLayout(backButton()+heading('Iniciar sesión')+'<form id="login" novalidate>'+email()+password('password','Contraseña')+alerts()+submit('Entrar')+'</form><div class="link-row"><button class="text-button" data-screen="forgot">Olvidé mi contraseña</button><button class="text-button" data-screen="register">Crear una cuenta</button></div>');
  case 'register':return authLayout(backButton()+heading('Crear cuenta','Te enviaremos un correo para confirmar que es tuyo.')+'<form id="register" novalidate>'+email()+password('password','Contraseña','Mínimo 10 caracteres.')+'<label class="check"><input type="checkbox" name="terms" required><span>Acepto los <a href="/terminos" target="_blank" rel="noopener">Términos de uso</a> y la <a href="/privacidad" target="_blank" rel="noopener">Política de privacidad</a>.</span></label>'+alerts()+submit('Crear cuenta')+'</form>');
  case 'forgot':return authLayout(backButton()+heading('Recuperar contraseña','Escribe tu correo y te enviaremos un enlace para crear una contraseña nueva.')+'<form id="forgot" novalidate>'+email()+alerts()+submit('Enviar enlace')+'</form>');
  case 'confirm':return authLayout(backButton()+heading('Revisa tu correo','Te enviamos un enlace para activar tu cuenta. Ábrelo desde este mismo dispositivo.')+'<p class="email-pill">'+esc(state.email)+'</p><p class="info-note">Si no lo ves en unos minutos, mira en la carpeta de correo no deseado.</p>'+alerts()+'<button class="primary" data-screen="login">Ya confirmé mi correo</button><button class="text-button" data-action="resend">Enviar el correo otra vez</button>');
  case 'recovery-sent':return authLayout(backButton()+heading('Revisa tu correo','Si hay una cuenta con ese correo, recibirás un enlace para crear una contraseña nueva. Ábrelo desde este mismo dispositivo.')+'<p class="email-pill">'+esc(state.email)+'</p><p class="info-note">Si no lo ves en unos minutos, mira en la carpeta de correo no deseado.</p>'+alerts()+'<button class="text-button" data-action="resend">Enviar el correo otra vez</button>');
  case 'reset':return authLayout(heading('Nueva contraseña','Al guardarla tendrás que iniciar sesión de nuevo.')+'<form id="reset" novalidate>'+password('password','Nueva contraseña','Mínimo 10 caracteres.')+password('confirm','Repite la contraseña')+alerts()+submit('Guardar contraseña')+'</form><button class="text-button" data-action="logout">Cancelar</button>',false);
  default:return authLayout(heading('El diario privado de tu mascota','Guarda sus recuerdos, sus fotos y sus vacunas. Solo tú puedes verlos.')+'<ul class="welcome-benefits"><li>Sus mejores momentos, con fecha y foto</li><li>Sus vacunas siempre a mano</li><li>Avisos cuando se acerca una dosis</li></ul>'+alerts()+'<button class="primary" data-screen="register">Crear cuenta</button><button class="secondary" data-screen="login">Ya tengo cuenta</button>');
 }
}

/* ---------- Pantallas de la aplicación ---------- */
function petForm(){
 const p=state.petEditing,species=p?.species||'DOG',first=!state.pets.length;
 return (first?'':backButton())+heading(p?'Editar a '+esc(p.name):first?'¿Cómo se llama tu mascota?':'Nueva mascota',p?'':'Con el nombre y la edad es suficiente. Lo demás puedes completarlo después.')
  +'<form id="pet" novalidate>'+field('name','Nombre','text',p?.name||'','required maxlength="80" autocomplete="off" autocapitalize="words"')
  +'<fieldset class="choice-group"><legend class="field-label">¿Qué es?</legend><div class="choices">'+Object.entries(SPECIES).map(([v,l])=>'<label class="choice"><input type="radio" name="species" value="'+v+'" '+(species===v?'checked':'')+'><span>'+l+'</span></label>').join('')+'</div></fieldset>'
  +'<div id="breed-field">'+breedField(species,p?.breed||'')+'</div>'
  +'<div data-birth="exact">'+field('birthDate','Fecha de nacimiento','date',p?.birth_date||'','max="'+today()+'"')+'</div>'
  +'<div data-birth="approx" hidden><span class="field-label">¿Qué edad tiene más o menos?</span><div class="two-fields">'+field('ageYears','Años','number','','min="0" max="40" step="1" inputmode="numeric"')+field('ageMonths','Meses','number','','min="0" max="11" step="1" inputmode="numeric"')+'</div></div>'
  +'<label class="check"><input name="estimated" type="checkbox" '+(p?.estimated?'checked':'')+'><span>No sé la fecha exacta</span></label>'
  +'<details class="optional-details" '+(p?'open':'')+'><summary>Peso y sexo (opcional)</summary><div class="two-fields">'+field('weight','Peso en kg','text',p?.weight?String(p.weight).replace('.',','):'','inputmode="decimal" maxlength="6"')
  +'<label class="field"><span class="field-label">Sexo</span><select name="gender">'+[['UNKNOWN','No lo sé'],['MALE','Macho'],['FEMALE','Hembra']].map(([v,l])=>'<option value="'+v+'" '+(p?.gender===v?'selected':'')+'>'+l+'</option>').join('')+'</select></label></div></details>'
  +photoField(p?.photo||'','pet',p?.id)+alerts()+submit(p?'Guardar cambios':'Guardar')+'</form>'
  +(p?'<div class="danger-zone"><button class="text-button danger" data-action="delete-pet">Eliminar a '+esc(p.name)+'</button></div>':'');
}
function breedField(species,current=''){
 const breeds=breedsForSpecies(species);
 if(!breeds.length)return field('breed','Raza o tipo','text',current,'maxlength="80" autocomplete="off"');
 return '<div class="breed-picker">'+field('breed','Raza','text',current,'maxlength="80" autocomplete="off" autocorrect="off" role="combobox" aria-expanded="false" aria-controls="breed-options" placeholder="Buscar raza…"','Opcional. Escribe para buscar o abre la lista. Si no aparece la suya, escríbela.')
  +'<button type="button" class="breed-toggle" data-breed-toggle aria-controls="breed-options">Ver la lista de razas</button>'
  +'<ul class="breed-options" id="breed-options" role="listbox" aria-label="Razas" hidden></ul></div>';
}
const plain=text=>String(text).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
// keyboard=true cuando la lista se abre al escribir: en el móvil el teclado tapa media pantalla, así que
// se sube el campo arriba del todo y se limita la altura de la lista al hueco que queda visible.
function showBreedOptions(input,{showAll=false,keyboard=false}={}){
 const list=document.querySelector('#breed-options');if(!list)return;
 const species=document.querySelector('#pet [name=species]:checked')?.value||'DOG',query=showAll?'':plain(input.value.trim());
 const all=breedsForSpecies(species),matches=query?all.filter(b=>plain(b).includes(query)):all;
 // Primero las que empiezan por lo escrito; así «lab» muestra Labrador antes que otras coincidencias.
 matches.sort((x,y)=>Number(plain(y).startsWith(query))-Number(plain(x).startsWith(query)));
 list.innerHTML=matches.length?matches.map(b=>'<li role="option"><button type="button" class="breed-option" data-breed="'+esc(b)+'">'+esc(b)+'</button></li>').join('')
  :'<li class="breed-empty">No está en la lista. Se guardará tal como la escribiste.</li>';
 list.hidden=false;list.scrollTop=0;input.setAttribute('aria-expanded','true');
 const toggle=document.querySelector('[data-breed-toggle]');if(toggle)toggle.textContent='Ocultar la lista';
 if(keyboard)fitBreedOptions();
}
function fitBreedOptions(){
 const picker=document.querySelector('.breed-picker'),list=document.querySelector('#breed-options');
 if(!picker||!list||list.hidden)return;
 const visible=window.visualViewport?.height||window.innerHeight;
 list.style.maxHeight=Math.max(150,Math.min(300,Math.round(visible-230)))+'px';
 picker.scrollIntoView({block:'start',behavior:'auto'});
}
// El teclado del móvil tarda un instante en abrirse: se recoloca cuando cambia el espacio visible.
window.visualViewport?.addEventListener('resize',()=>{if(document.activeElement?.name==='breed')fitBreedOptions();});
function hideBreedOptions(){
 const list=document.querySelector('#breed-options');if(!list||list.hidden)return;
 list.hidden=true;list.style.maxHeight='';document.querySelector('#pet [name=breed]')?.setAttribute('aria-expanded','false');
 const toggle=document.querySelector('[data-breed-toggle]');if(toggle)toggle.textContent='Ver la lista de razas';
}
function memoryCard(m,compact=false){
 const age=ageLabel(state.pet.birth_date,m.event_date);
 return '<article class="memory-card'+(compact?' compact':'')+'">'
  +(m.photo?'<img class="memory-photo" src="'+esc(m.photo)+'" alt="Foto: '+esc(m.title)+'" loading="lazy">':'')
  +'<div class="memory-body"><p class="memory-date">'+esc(formatDate(m.event_date))+(age?' · tenía '+esc(age):'')+'</p><h3>'+esc(m.title)+'</h3>'+(m.note&&!compact?'<p class="memory-note">'+esc(m.note)+'</p>':'')+'</div>'
  +(compact?'':'<button class="card-action" data-action="edit-memory" data-id="'+m.id+'" aria-label="Editar el recuerdo '+esc(m.title)+'">'+icon('edit')+'Editar</button>')+'</article>';
}
function home(){
 const p=state.pet,kind=p.breed||SPECIES[p.species];
 const due=healthItems().filter(i=>i.remind&&['OVERDUE','DUE'].includes(vaccineReminder(i.next).kind)).sort((x,y)=>x.next<y.next?-1:1)[0];
 const latest=state.memories.slice(0,2);
 return '<h1 class="visually-hidden" tabindex="-1">Inicio de '+esc(p.name)+'</h1>'+alerts()
  +'<section class="pet-hero"><div class="pet-details"><h2>'+esc(p.name)+'</h2><p>'+esc(kind)+'</p><span class="age-chip">'+esc(ageLabel(p.birth_date))+(p.estimated?' aprox.':'')+'</span></div>'
  +'<img class="'+(p.photo?'pet-photo':'pet-illustration')+'" src="'+esc(p.photo||'/dog.svg')+'" alt="'+(p.photo?'Foto de '+esc(p.name):'')+'">'
  +'<button class="hero-edit" data-action="edit-pet">'+icon('edit')+(p.photo?'Editar':'Añadir foto')+'</button></section>'
  +(due?'<button class="vaccine-alert" data-tab="health"><span class="alert-icon">'+icon('health')+'</span><span><strong>'+esc(due.kindLabel)+': '+esc(due.title)+'</strong><small>'+esc(vaccineReminder(due.next).label)+'</small></span><b>Ver</b></button>':'')
  +'<button class="primary big" data-action="new-memory">'+icon('plus')+'Guardar un recuerdo</button>'
  +'<div class="stats"><div><strong>'+state.memories.length+'</strong><span>'+(state.memories.length===1?'recuerdo guardado':'recuerdos guardados')+'</span></div><div><strong>'+esc(formatWeight(p.weight)||'—')+'</strong><span>'+(p.weight?'último peso':'peso sin anotar')+'</span></div></div>'
  +(latest.length?'<section class="home-section"><div class="section-head"><h2>Últimos recuerdos</h2><button class="text-button" data-tab="diary">Ver todos</button></div>'+latest.map(m=>memoryCard(m,true)).join('')+'</section>'
   :'<section class="empty"><h2>Su diario está vacío</h2><p>Empieza por un momento que no quieras olvidar.</p><button class="secondary" data-action="new-memory" data-title="El día que llegó a casa">El día que llegó a casa</button></section>')
  +'<section class="home-section"><div class="section-head"><h2>Cerca de ti</h2></div><div class="near-buttons"><button class="near-button" data-action="nearby" data-kind="vet">'+icon('pin')+'Veterinarios</button><button class="near-button" data-action="nearby" data-kind="shop">'+icon('pin')+'Tiendas de mascotas</button></div></section>';
}
function diary(){
 if(!state.memories.length)return heading('Diario','Aquí verás los recuerdos de '+esc(state.pet.name)+', del más reciente al más antiguo.')+alerts()+'<section class="empty"><h2>Todavía no hay recuerdos</h2><p>Guarda el primero: una foto, una fecha y unas palabras.</p><button class="primary" data-action="new-memory">'+icon('plus')+'Guardar un recuerdo</button>'+bulkButton()+'</section>';
 let month='';
 const list=state.memories.map(m=>{
  const current=formatDate(m.event_date,'month'),head=current!==month?'<h2 class="month-heading">'+esc(current[0].toUpperCase()+current.slice(1))+'</h2>':'';
  month=current;return head+memoryCard(m);
 }).join('');
 return heading('Diario')+alerts()+'<button class="primary" data-action="new-memory">'+icon('plus')+'Guardar un recuerdo</button>'+bulkButton()+'<div class="timeline">'+list+'</div>';
}
const bulkButton=()=>config.photosEnabled?'<button class="secondary" data-action="bulk">'+icon('camera')+'Añadir varias fotos que ya tengo</button>':'';
// Carga de varias fotos: cada una se guarda como un recuerdo con la fecha en que se tomó.
function bulkScreen(){
 const b=state.bulk,name=esc(state.pet.name);
 if(b.phase==='pick')return backButton()+heading('Añadir varias fotos','Elige fotos de '+name+' que ya tengas. Cada una se guardará como un recuerdo con la fecha en que se tomó.')+alerts()
  +'<input class="photo-input" id="bulk-input" type="file" accept="image/*" multiple><label class="photo-picker" for="bulk-input">'+icon('camera')+'<span>Elegir fotos</span></label>'
  +'<p class="field-hint">Hasta '+BULK_MAX+' fotos por tanda. Después de elegirlas, tu teléfono puede tardar unos segundos en prepararlas. '+(canDetect()?'Buscaremos en tu teléfono cuáles son de una mascota; las fotos no se envían a ningún sitio para analizarlas.':'Podrás revisar la selección antes de guardar.')+'</p>';
 const count=b.items.filter(item=>item.selected).length;
 return backButton()+heading('Revisa las fotos')+alerts()+'<p class="info-note" id="bulk-summary" role="status">'+esc(b.summary)+'</p>'
  +'<form id="bulk" novalidate><div class="bulk-grid">'+b.items.map((item,i)=>'<label class="bulk-item'+(item.blocked?' blocked':'')+'"><input type="checkbox" data-bulk="'+i+'" '+(item.selected?'checked':'')+' '+(item.blocked?'disabled':'')+'><img src="'+esc(item.url)+'" alt="Foto '+(i+1)+'"><span class="bulk-date">'+esc(item.blocked?'Anterior a su nacimiento':formatDate(item.date,'short'))+'</span><span class="bulk-tag" '+(item.pet?'':'hidden')+'>Mascota</span></label>').join('')+'</div>'
  +field('title','Título para estos recuerdos','text','Un día con '+state.pet.name,'required maxlength="100" autocapitalize="sentences"','Podrás cambiar el título y la fecha de cada uno después, desde el Diario.')
  +'<button class="primary" type="submit" id="bulk-save" data-label="'+saveLabel(count)+'" '+(count?'':'disabled')+'>'+saveLabel(count)+'</button></form>';
}
const saveLabel=count=>count===1?'Guardar 1 recuerdo':'Guardar '+count+' recuerdos';
// El modelo reconoce bien perros y gatos; para otras especies se deja elegir a mano.
const canDetect=()=>['DOG','CAT'].includes(state.pet?.species);
function memoryForm(){
 const m=state.memoryEditing;
 return backButton()+heading(m?'Editar recuerdo':'Nuevo recuerdo')+'<form id="memory" novalidate>'
  +field('title','¿Qué pasó?','text',m?.title||state.memoryTitle||'','required maxlength="100" autocapitalize="sentences"','Por ejemplo: «Su primer paseo por la playa».')
  +field('date','¿Cuándo fue?','date',m?.event_date||today(),'required min="'+state.pet.birth_date+'" max="'+today()+'"')
  +textarea('note','Cuéntalo con tus palabras (opcional)',m?.note||'','maxlength="1000"')
  +photoField(m?.photo||'','memory',m?.id)+alerts()+submit(m?'Guardar cambios':'Guardar recuerdo')+'</form>'
  +(m?'<div class="danger-zone"><button class="text-button danger" data-action="delete-memory">Eliminar este recuerdo</button></div>':'');
}
const HEALTH_FILTERS=[['ALL','Todo'],['VACCINE','Vacunas'],['DEWORMING','Desparasitación'],['VET_VISIT','Veterinario'],['MEDICATION','Medicación'],['WEIGHT','Peso'],['CARE','Cuidados']];
const NEXT_LABELS={VACCINE:'Próxima dosis',DEWORMING:'Próxima',VET_VISIT:'Próxima revisión',MEDICATION:'Hasta',CARE:'Próxima vez'};
// Vacunas y demás registros en una sola lista, del más reciente al más antiguo.
function healthItems(){
 const vaccines=state.vaccinations.map(v=>({source:'vaccine',kind:'VACCINE',kindLabel:'Vacuna',id:v.id,title:v.vaccine_name,date:v.administered_on,next:v.next_due_on,notes:v.notes,remind:true}));
 const records=state.health.map(r=>({source:'record',kind:r.kind,kindLabel:HEALTH_KINDS[r.kind]?.label||'Registro',id:r.id,title:r.kind==='WEIGHT'?formatWeight(r.weight):r.title,date:r.happened_on,next:r.next_due_on,notes:r.notes,remind:!['MEDICATION','WEIGHT'].includes(r.kind)}));
 return [...vaccines,...records].sort((x,y)=>x.date<y.date?1:x.date>y.date?-1:0);
}
function healthCard(item){
 const status=item.remind?vaccineReminder(item.next):item.kind==='MEDICATION'&&item.next&&item.next>=today()?{kind:'UPCOMING',label:'En curso'}:{kind:'NONE',label:''};
 const edit=item.source==='vaccine'?'edit-vaccine':'edit-health',remove=item.source==='vaccine'?'delete-vaccine':'delete-health';
 return '<article class="vaccine-card"><div class="card-tags"><span class="kind-tag">'+esc(item.kindLabel)+'</span>'+(status.kind!=='NONE'?'<span class="vaccine-status '+status.kind.toLowerCase()+'">'+esc(status.label)+'</span>':'')+'</div>'
  +'<h3>'+esc(item.title)+'</h3><dl><div><dt>Fecha</dt><dd>'+esc(formatDate(item.date))+'</dd></div>'
  +(NEXT_LABELS[item.kind]&&(item.next||item.kind==='VACCINE')?'<div><dt>'+NEXT_LABELS[item.kind]+'</dt><dd>'+(item.next?esc(formatDate(item.next)):'Sin fecha anotada')+'</dd></div>':'')+'</dl>'
  +(item.notes?'<p class="vaccine-note">'+esc(item.notes)+'</p>':'')
  +'<div class="card-actions"><button class="card-action" data-action="'+edit+'" data-id="'+item.id+'" aria-label="Editar: '+esc(item.title)+'">'+icon('edit')+'Editar</button><button class="card-action danger" data-action="'+remove+'" data-id="'+item.id+'" aria-label="Eliminar: '+esc(item.title)+'">Eliminar</button></div></article>';
}
function health(){
 const all=healthItems(),items=state.healthFilter==='ALL'?all:all.filter(i=>i.kind===state.healthFilter);
 const chips=all.length?'<div class="chips" role="group" aria-label="Filtrar por tipo">'+HEALTH_FILTERS.filter(([key])=>key==='ALL'||all.some(i=>i.kind===key)).map(([key,label])=>'<button class="chip" data-filter="'+key+'" '+(state.healthFilter===key?'aria-pressed="true"':'aria-pressed="false"')+'>'+label+'</button>').join('')+'</div>':'';
 return heading('Salud','Vacunas, desparasitaciones, visitas al veterinario, medicación, peso y cuidados de '+esc(state.pet.name)+'.')+alerts()
  +'<button class="primary" data-action="new-health">'+icon('plus')+'Añadir a su salud</button>'+chips
  +(items.length?'<div class="vaccine-list">'+items.map(healthCard).join('')+'</div>'
   :all.length?'<section class="empty"><h2>No hay registros de este tipo</h2><p>Elige otro filtro o añade uno nuevo.</p></section>'
   :'<section class="empty"><h2>Todavía no hay nada anotado</h2><p>Empieza por su última vacuna o su peso de hoy.</p></section>');
}
function healthKindScreen(){
 const options=[['VACCINE','Vacuna'],...Object.entries(HEALTH_KINDS).map(([key,kind])=>[key,kind.add])].filter(([key])=>key==='VACCINE'||state.healthAvailable);
 return backButton()+heading('¿Qué quieres anotar?')+alerts()+'<div class="kind-list">'+options.map(([key,label])=>'<button class="row-link" data-action="pick-health" data-kind="'+key+'">'+esc(label)+'<span>+</span></button>').join('')+'</div>';
}
function healthForm(){
 const r=state.healthEditing,key=r?.kind||state.healthKind,kind=HEALTH_KINDS[key],birth=state.pet.birth_date;
 const title=key==='WEIGHT'?field('weight','Peso en kg','text',r?.weight?String(r.weight).replace('.',','):'','required inputmode="decimal" maxlength="6"','Por ejemplo: 12,5')
  :field('title',kind.titleLabel,'text',r?.title||'','required maxlength="100" autocapitalize="sentences"',kind.titleHint)
   +(kind.suggestions.length&&!r?'<div class="chips suggestions" role="group" aria-label="Sugerencias">'+kind.suggestions.map(text=>'<button type="button" class="chip" data-suggest="'+esc(text)+'">'+esc(text)+'</button>').join('')+'</div>':'');
 return backButton()+heading((r?'Editar: ':'')+esc(kind.add))+'<form id="health" novalidate>'+title
  +field('happenedOn',kind.dateLabel,'date',r?.happened_on||today(),'required min="'+birth+'" max="'+today()+'"')
  +(kind.nextLabel?field('nextDueOn',kind.nextLabel,'date',r?.next_due_on||'','min="'+birth+'"',key==='MEDICATION'?'':'Te avisaremos en Inicio cuando falten 30 días.'):'')
  +textarea('notes','Notas (opcional)',r?.notes||'','maxlength="1000"')+alerts()+submit(r?'Guardar cambios':'Guardar')+'</form>';
}
function nearbyScreen(){
 const vet=state.nearbyKind==='vet',what=vet?'Veterinarios':'Tiendas de mascotas';
 const mapsUrl='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(vet?'veterinario':'tienda de mascotas');
 const maps='<a class="secondary" href="'+mapsUrl+'" target="_blank" rel="noopener">Abrir en Google Maps</a>';
 let body='';
 if(!config.placesEnabled)body='<p class="intro">Abre Maps para ver los más cercanos a ti, con teléfono, horario y cómo llegar.</p>'+maps;
 else if(state.nearbyStatus==='loading')body='<p class="loading" role="status"><span class="spinner" aria-hidden="true"></span>Buscando cerca de ti…</p>';
 else if(state.nearbyStatus==='done')body=(state.nearbyPlaces.length?'<div class="vaccine-list">'+state.nearbyPlaces.map(place=>'<article class="place-card"><div><h3>'+esc(place.name)+'</h3><p class="memory-date">'+esc([formatDistance(place.distance),place.address].filter(Boolean).join(' · '))+'</p></div>'
    +(place.mapsUrl?'<a class="card-action" href="'+esc(place.mapsUrl)+'" target="_blank" rel="noopener" aria-label="Ver '+esc(place.name)+' en Maps">Ver en Maps</a>':'')+'</article>').join('')+'</div><p class="field-hint attribution">Resultados de Google Maps. Toca «Ver en Maps» para llamar, ver el horario o cómo llegar.</p>'
   :'<section class="empty"><h2>No encontramos ninguno cerca</h2><p>Buscamos en un radio de 8 km. Prueba en Google Maps.</p></section>')
   +'<button class="secondary" data-action="nearby-locate">Buscar de nuevo</button>'+maps;
 else body='<p class="intro">Usamos tu ubicación solo para esta búsqueda. No la guardamos.</p><button class="primary" data-action="nearby-locate">'+icon('pin')+'Buscar cerca de mí</button>'+maps;
 return backButton()+heading(what+' cerca')+alerts()+body;
}
function vaccineForm(){
 const v=state.vaccineEditing;
 return backButton()+heading(v?'Editar vacuna':'Nueva vacuna','Copia los datos de su cartilla o de lo que te indicó el veterinario.')+'<form id="vaccine" novalidate>'
  +field('vaccineName','Nombre de la vacuna','text',v?.vaccine_name||'','required maxlength="100" autocapitalize="sentences"','Por ejemplo: «Rabia».')
  +field('administeredOn','¿Cuándo se la pusieron?','date',v?.administered_on||today(),'required min="'+state.pet.birth_date+'" max="'+today()+'"')
  +field('nextDueOn','¿Cuándo le toca la siguiente? (opcional)','date',v?.next_due_on||'','min="'+state.pet.birth_date+'"','Te avisaremos en Inicio cuando falten 30 días.')
  +textarea('notes','Notas (opcional)',v?.notes||'','maxlength="1000"')+alerts()+submit(v?'Guardar cambios':'Guardar vacuna')+'</form>';
}
function profile(){
 const support=config.supportEmail?'<a class="row-link" href="mailto:'+esc(config.supportEmail)+'">Escribir a soporte<span>'+esc(config.supportEmail)+'</span></a>':'';
 return heading('Perfil')+alerts()
  +'<section class="settings-group"><h2>Tus mascotas</h2>'+state.pets.map(p=>'<button class="row-link" data-action="edit-pet" data-id="'+p.id+'">'+esc(p.name)+'<span>Editar</span></button>').join('')+'<button class="row-link" data-action="new-pet">Añadir otra mascota<span>+</span></button></section>'
  +'<section class="settings-group"><h2>Tu cuenta</h2><p class="row-text">Correo<span>'+esc(state.user.email)+'</span></p><button class="row-link" data-action="logout">Cerrar sesión</button><button class="row-link" data-action="logout-everywhere">Cerrar sesión en todos mis dispositivos</button></section>'
  +'<section class="settings-group"><h2>Tus datos</h2><button class="row-link" data-action="export">Descargar una copia de mis datos</button><p class="field-hint">Tus recuerdos y fotos son privados: solo se ven con tu cuenta.</p></section>'
  +'<section class="settings-group"><h2>Ayuda</h2><a class="row-link" href="/ayuda" target="_blank" rel="noopener">Preguntas frecuentes</a>'+support+'<a class="row-link" href="/privacidad" target="_blank" rel="noopener">Política de privacidad</a><a class="row-link" href="/terminos" target="_blank" rel="noopener">Términos de uso</a></section>'
  +'<div class="danger-zone"><button class="text-button danger" data-screen="delete-account">Eliminar mi cuenta</button></div>';
}
function deleteAccount(){
 return backButton()+heading('Eliminar mi cuenta','Se borrarán para siempre tu cuenta, tus mascotas, sus recuerdos, sus vacunas y todas las fotos. No se puede deshacer.')
  +'<p class="info-note">Si quieres conservar algo, vuelve a Perfil y descarga antes una copia de tus datos.</p><form id="delete-account" novalidate>'
  +password('password','Escribe tu contraseña para confirmar')+'<label class="check"><input type="checkbox" name="understood" required><span>Entiendo que se borrará todo y no se puede recuperar.</span></label>'+alerts()
  +'<button class="primary danger-button" type="submit" data-label="Eliminar mi cuenta para siempre">Eliminar mi cuenta para siempre</button></form>';
}
function shell(content){
 const main=state.screen==='home';
 const nav=[['home','home','Inicio'],['diary','diary','Diario'],null,['health','health','Salud'],['profile','profile','Perfil']];
 return '<div class="product-shell"><header class="product-header">'+brand
  +(state.pets.length>1&&main?'<label class="pet-switch"><span class="visually-hidden">Cambiar de mascota</span><select id="pet-selector">'+state.pets.map(p=>'<option value="'+p.id+'" '+(p.id===state.pet?.id?'selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>':'')
  +'</header><main class="product-main'+(main?'':' form-main')+'">'+content+'</main>'
  +(main?'<nav class="bottom-nav" aria-label="Secciones">'+nav.map(item=>item?'<button data-tab="'+item[0]+'" '+(state.tab===item[0]?'aria-current="page"':'')+'>'+icon(item[1])+'<span>'+item[2]+'</span></button>':'<button class="nav-add" data-action="new-memory" aria-label="Guardar un recuerdo">'+icon('plus')+'</button>').join('')+'</nav>':'')+'</div>';
}
function render(){
 const s=state.screen;
 if(s==='setup')app.innerHTML=statusScreen('Falta configurar Pawco','El servidor todavía no está conectado a Supabase. Revisa el archivo CONFIGURAR.md.','<button class="primary" data-action="reload">Comprobar de nuevo</button>');
 else if(s==='offline')app.innerHTML=statusScreen('Sin conexión','No pudimos conectar con Pawco. Revisa tu conexión a internet e inténtalo de nuevo.','<button class="primary" data-action="reload">Reintentar</button>');
 else if(s==='loading')app.innerHTML=authLayout('<p class="loading" role="status"><span class="spinner" aria-hidden="true"></span>Cargando…</p>',false);
 else if(s==='load-error')app.innerHTML=statusScreen('No pudimos cargar tus datos','Revisa tu conexión e inténtalo de nuevo.','<button class="primary" data-action="refresh">Reintentar</button><button class="secondary" data-action="logout">Cerrar sesión</button>');
 else{
  const content=s==='pet-form'?petForm():s==='memory-form'?memoryForm():s==='vaccine-form'?vaccineForm():s==='health-kind'?healthKindScreen():s==='health-form'?healthForm():s==='nearby'?nearbyScreen():s==='bulk'?bulkScreen():s==='delete-account'?deleteAccount():s==='home'?({home,diary,health,profile}[state.tab])():null;
  app.innerHTML=content?shell(content):auth();
 }
 syncBirthFields();
 document.querySelector('h1')?.focus({preventScroll:true});
}

/* ---------- Navegación (el botón Atrás del móvil funciona dentro de la app) ---------- */
function go(screen,{tab,replace=false,notice='',error=''}={}){
 state.error=error;state.notice=notice;state.screen=screen;if(tab)state.tab=tab;
 const depth=(history.state?.depth||0)+(replace?0:1);
 history[replace?'replaceState':'pushState']({screen,tab:state.tab,depth},'');
 render();window.scrollTo(0,0);
}
function goBack(){if((history.state?.depth||0)>0)history.back();else go(state.user&&state.pet?'home':'welcome',{replace:true});}
window.addEventListener('popstate',event=>{
 // Con un aviso abierto o una operación en curso, Atrás solo cierra el aviso: se restaura la entrada para no desalinear el historial.
 const dialog=document.querySelector('dialog[open]');
 if(dialog||state.busy||state.recovery||['loading','setup','offline','load-error'].includes(state.screen)){
  dialog?.close('cancel');history.pushState({screen:state.screen,tab:state.tab,depth:(event.state?.depth||0)+1},'');return;
 }
 const entry=event.state||{};state.error='';state.notice='';
 if(state.user){
  if(!state.pet){state.screen='pet-form';}
  else{state.screen='home';state.tab=TABS.includes(entry.tab)?entry.tab:'home';}
 }else state.screen=AUTH_SCREENS.includes(entry.screen)&&(state.email||!['confirm','recovery-sent'].includes(entry.screen))?entry.screen:'welcome';
 render();window.scrollTo(0,0);
});
// Aviso de espera a pantalla completa: cualquier operación que tarde muestra que la app está trabajando.
const veil=document.createElement('div');veil.className='veil';veil.hidden=true;veil.setAttribute('role','status');veil.setAttribute('aria-live','polite');
veil.innerHTML='<div class="veil-box"><span class="spinner" aria-hidden="true"></span><p class="veil-text"></p><progress class="veil-progress" hidden></progress><p class="veil-hint">No cierres esta pantalla.</p></div>';
document.body.append(veil);
let waitTimer=0,waitPaused=false;
function showWait(text,done,total){
 clearTimeout(waitTimer);waitTimer=0;
 veil.querySelector('.veil-text').textContent=text;
 const bar=veil.querySelector('.veil-progress');
 if(total){bar.max=total;bar.value=done;bar.hidden=false;}else bar.hidden=true;
 veil.hidden=false;
}
function hideWait(){clearTimeout(waitTimer);waitTimer=0;veil.hidden=true;}
// Solo aparece si la operación tarda más de un instante, para no parpadear en acciones rápidas.
function armWait(text){clearTimeout(waitTimer);waitTimer=setTimeout(()=>{if(state.busy&&!waitPaused&&veil.hidden)showWait(text);},400);}
// Cede el turno al navegador para que pinte el aviso antes de un trabajo pesado.
const nextFrame=()=>new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
// Sustituye a window.confirm: texto claro, botones grandes y funciona igual en la app híbrida.
function confirmDialog({title,body,confirmLabel,danger=false}){
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');dialog.className='confirm-dialog';
  dialog.innerHTML='<h2>'+esc(title)+'</h2><p>'+esc(body)+'</p><div class="dialog-actions"><button class="secondary" value="cancel">Cancelar</button><button class="primary'+(danger?' danger-button':'')+'" value="ok">'+esc(confirmLabel)+'</button></div>';
  dialog.addEventListener('click',event=>{const b=event.target.closest('button');if(b)dialog.close(b.value);});
  dialog.addEventListener('close',()=>{dialog.remove();waitPaused=false;if(state.busy)armWait('Un momento…');resolve(dialog.returnValue==='ok');});
  // Mientras se espera la respuesta de la persona no hay nada «cargando»: se retira el aviso de espera.
  waitPaused=true;hideWait();
  document.body.append(dialog);dialog.showModal();
 });
}
function showError(error,text){state.error=text||message(error);const e=document.querySelector('#error');if(e){e.textContent=state.error;e.hidden=false;e.scrollIntoView({block:'nearest'});}else render();}
function clearPrivate(){resetBulk();Object.assign(state,{user:null,pets:[],pet:null,memories:[],vaccinations:[],health:[],healthFilter:'ALL',healthEditing:null,nearbyPlaces:[],nearbyStatus:'idle',email:'',recovery:false,petEditing:null,memoryEditing:null,vaccineEditing:null});}
function sessionEnded(){clearPrivate();go('login',{replace:true,notice:'Tu sesión terminó. Inicia sesión para continuar.'});}

/* ---------- Datos ---------- */
async function load({silent=false}={}){
 const user=await api.user();if(!user){clearPrivate();go('login',{replace:true});return;}
 state.user=user;if(!silent){state.screen='loading';render();}
 try{
  const pets=await api.pets();
  // No restaurar datos si la sesión se cerró mientras la petición estaba en curso.
  if(!state.user||state.user.id!==user.id)return;
  state.pets=pets;
  if(!pets.length){state.pet=null;state.petEditing=null;state.petRequestId=crypto.randomUUID();go('pet-form',{replace:true});return;}
  state.pet=pets.find(p=>p.id===state.pet?.id)||pets[0];
  await loadPet();
 }catch(e){if(isUnauthenticated(e)){sessionEnded();return;}state.screen='load-error';state.error=message(e);render();}
}
async function loadPet({notice='',error='',tab}={}){
 const userId=state.user?.id,pet=state.pet;
 if(!pet)return;
 // Si la tabla de salud aún no existe (migración 006 sin aplicar), la app sigue funcionando solo con vacunas.
 const [memories,vaccinations,health]=await Promise.all([api.memories(pet.id),api.vaccinations(pet.id),api.healthRecords(pet.id).catch(e=>{if(isUnauthenticated(e))throw e;return null;})]);
 const urls=await api.signedPhotos([pet.photo_path,...memories.map(m=>m.photo_path)]);
 if(state.user?.id!==userId||state.pet?.id!==pet.id)return;
 state.pet={...pet,photo:urls[pet.photo_path]||''};
 state.memories=memories.map(m=>({...m,photo:urls[m.photo_path]||''}));
 state.vaccinations=vaccinations;state.health=health||[];state.healthAvailable=health!==null;state.signedAt=Date.now();
 go('home',{replace:true,notice,error,tab});
}
// Los enlaces privados de las fotos caducan: se renuevan al volver a la app tras un rato.
document.addEventListener('visibilitychange',()=>{
 if(document.visibilityState!=='visible'||!state.user||!state.pet||state.screen!=='home'||state.busy)return;
 if(Date.now()-state.signedAt>45*60000)loadPet().catch(()=>{});
});
async function busy(form,work){
 if(state.busy)return;state.busy=true;form?.setAttribute('aria-busy','true');
 const controls=[...(form?.querySelectorAll('button')||[])],old=controls.map(b=>b.disabled);controls.forEach(b=>b.disabled=true);
 const main=form?.querySelector('[type=submit]');if(main)main.textContent='Guardando…';
 armWait(form?'Guardando…':'Un momento…');
 try{await work();}
 catch(e){if(isUnauthenticated(e))sessionEnded();else showError(e);}
 finally{
  state.busy=false;hideWait();
  if(form?.isConnected){form.removeAttribute('aria-busy');controls.forEach((b,i)=>b.disabled=old[i]);if(main)main.textContent=main.dataset.label||'Guardar';}
 }
}

// El peso del perfil es siempre el del registro de peso más reciente.
async function syncPetWeight(){
 const latest=(await api.healthRecords(state.pet.id)).filter(r=>r.kind==='WEIGHT').sort((x,y)=>x.happened_on<y.happened_on?1:-1)[0];
 if(latest&&Number(latest.weight)!==Number(state.pet.weight))await api.updatePetWeight(state.pet.id,Number(latest.weight));
}
function locate(){
 return new Promise((resolve,reject)=>{
  if(!navigator.geolocation){reject(Error('GEO_UNSUPPORTED'));return;}
  navigator.geolocation.getCurrentPosition(position=>resolve(position.coords),()=>reject(Error('GEO_DENIED')),{enableHighAccuracy:false,timeout:12000,maximumAge:300000});
 });
}

/* ---------- Carga de varias fotos ---------- */
function resetBulk(){
 for(const item of state.bulk.items)URL.revokeObjectURL(item.url);
 state.bulk={items:[],phase:'pick',summary:''};
}
let detectorPromise=null;
// El detector (unos 5 MB) se descarga solo la primera vez que hace falta y queda en la caché del navegador.
function loadDetector(){
 detectorPromise||=import(/* se carga aparte, bajo demanda */ API_BASE+'/detector.js').then(module=>module.createDetector(API_BASE+'/models/coco-ssd/model.json')).catch(()=>{detectorPromise=null;return null;});
 return detectorPromise;
}
// Decodifica la foto una sola vez a tamaño reducido: sirve para reconocer la mascota y para la miniatura.
async function smallCanvas(file,max){
 const bitmap=await createImageBitmap(file),scale=Math.min(1,max/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
 return canvas;
}
async function thumbnailUrl(source){
 const scale=Math.min(1,280/Math.max(source.width,source.height)),canvas=document.createElement('canvas');
 canvas.width=Math.max(1,Math.round(source.width*scale));canvas.height=Math.max(1,Math.round(source.height*scale));
 canvas.getContext('2d').drawImage(source,0,0,canvas.width,canvas.height);
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.72));
 return blob?URL.createObjectURL(blob):'';
}
function refreshBulkCount(){
 const count=state.bulk.items.filter(item=>item.selected).length,button=document.querySelector('#bulk-save');
 if(button&&!state.busy){button.textContent=saveLabel(count);button.dataset.label=saveLabel(count);button.disabled=!count;}
}
// Prepara la tanda con un aviso de progreso visible: lee la fecha, crea la miniatura y busca la mascota, foto a foto.
async function chooseBulk(files){
 resetBulk();
 const images=[...files].filter(file=>file.type.startsWith('image/')||/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name));
 if(!images.length){showError(null,'Elige al menos una foto.');return;}
 const batch=images.slice(0,BULK_MAX),total=batch.length,now=today(),birth=state.pet.birth_date,items=[];
 let detector=null;
 if(canDetect()){
  showWait('Preparando el reconocimiento de mascotas… La primera vez tarda un poco más.');await nextFrame();
  detector=await loadDetector();
 }
 for(const [index,file] of batch.entries()){
  showWait((detector?'Revisando tus fotos… ':'Preparando tus fotos… ')+(index+1)+' de '+total,index,total);await nextFrame();
  let exif='';try{exif=exifDate(await file.slice(0,262144).arrayBuffer());}catch{/* sin fecha */}
  const date=photoDate(exif,file.lastModified,now),blocked=date<birth;
  let url='',pet=null;
  try{
   const canvas=await smallCanvas(file,640);
   url=await thumbnailUrl(canvas);
   if(detector&&!blocked){try{pet=Boolean(await detector.detect(canvas));}catch{pet=null;}}
   canvas.width=canvas.height=0;
  }catch{/* formato que este navegador no sabe mostrar: se sube igual y se usa la foto original como miniatura */}
  items.push({id:crypto.randomUUID(),file,url:url||URL.createObjectURL(file),date,blocked,pet,selected:!blocked});
 }
 const usable=items.filter(item=>!item.blocked),withPet=usable.filter(item=>item.pet).length;
 // Solo se desmarcan las fotos analizadas sin mascota; las que no se pudieron leer quedan a criterio de la persona.
 if(withPet)for(const item of usable)if(item.pet===false)item.selected=false;
 const extra=images.length>BULK_MAX?' Elegiste '+images.length+'; en esta tanda van las primeras '+BULK_MAX+'.':'';
 const summary=!canDetect()?'Revisa la selección y pulsa guardar.'
  :!detector?'No pudimos analizar las fotos automáticamente. Revisa tú la selección.'
  :!withPet?'No reconocimos ninguna mascota en estas fotos. Quedan todas marcadas: quita las que no quieras.'
  :(withPet===usable.length?'Todas parecen fotos de una mascota.':'Encontramos una mascota en '+withPet+' de '+usable.length+' fotos y dejamos marcadas solo esas.')+' Revisa la selección antes de guardar.';
 state.bulk={items,phase:'review',summary:summary+extra};
 state.error='';hideWait();render();
}
async function saveBulk(title){
 const batch=state.bulk,chosen=batch.items.filter(item=>item.selected&&!item.blocked);
 batch.phase='saving';let saved=0,failed=0,stopped='';
 for(const item of chosen){
  showWait('Guardando '+(saved+failed+1)+' de '+chosen.length+'…',saved+failed,chosen.length);await nextFrame();
  let created=false;
  try{
   const photo=await preparePhoto(item.file);
   await api.saveMemory({title,date:item.date,note:'',petId:state.pet.id},item.id,false);created=true;
   await api.upload('memory',item.id,photo);saved++;
  }catch(e){
   if(isUnauthenticated(e))throw e;
   // Un recuerdo creado sin su foto no sirve aquí: se retira para no dejar entradas vacías.
   if(created)await api.deleteMemory(item.id).catch(()=>{});
   failed++;
   if(String(e?.message).includes('PACO_MEMORY_LIMIT')){stopped=' '+message(e);break;}
  }
 }
 resetBulk();showWait('Actualizando tu diario…');
 const notice=saved?(saved===1?'1 recuerdo guardado.':saved+' recuerdos guardados.'):'';
 const error=failed?(failed===1?'1 foto no se pudo guardar.':failed+' fotos no se pudieron guardar.')+(stopped||' Puedes intentarlo de nuevo con esas.'):'';
 await loadPet({notice,error,tab:'diary'});
}

/* ---------- Fotos ---------- */
// Reduce la foto en el propio dispositivo: sube más rápido con mala cobertura y acepta fotos de iPhone (HEIC) donde el navegador sabe leerlas.
async function preparePhoto(file){
 try{
  const bitmap=await createImageBitmap(file);
  const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement('canvas');canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close?.();
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.86));
  if(blob)return blob;
 }catch{/* se intenta con el archivo original */}
 if(/^image\/(jpeg|png|webp)$/.test(file.type))return file;
 throw Error('PHOTO_FORMAT');
}
function clearPhoto(){
 const holder=document.querySelector('.photo-field');if(!holder)return;
 const input=holder.querySelector('.photo-input'),preview=holder.querySelector('.photo-preview'),image=preview.querySelector('img');
 if(image.dataset.objectUrl)URL.revokeObjectURL(image.dataset.objectUrl);
 image.removeAttribute('src');delete image.dataset.objectUrl;input.value='';preview.hidden=true;holder.querySelector('.photo-file-name').textContent='';
}
function previewPhoto(input){
 const holder=input.closest('.photo-field'),file=input.files?.[0];if(!holder)return;
 if(!file){clearPhoto();return;}
 const preview=holder.querySelector('.photo-preview'),image=preview.querySelector('img');
 if(image.dataset.objectUrl)URL.revokeObjectURL(image.dataset.objectUrl);
 const objectUrl=URL.createObjectURL(file);image.src=objectUrl;image.dataset.objectUrl=objectUrl;
 holder.querySelector('.photo-file-name').textContent='Se guardará al pulsar «Guardar».';preview.hidden=false;
}
// Guarda la foto elegida después de guardar el registro. Devuelve un aviso si la foto falló pero lo demás se guardó.
async function uploadChosenPhoto(form,kind,id){
 const file=form.querySelector('.photo-input')?.files?.[0];
 if(!file||!config.photosEnabled)return '';
 try{await api.upload(kind,id,await preparePhoto(file));return '';}
 catch(e){if(isUnauthenticated(e))throw e;return 'Lo demás se guardó, pero la foto no: '+message(e);}
}
function syncBirthFields(){
 const box=document.querySelector('#pet [name=estimated]');if(!box)return;
 const exact=document.querySelector('[data-birth=exact]'),approx=document.querySelector('[data-birth=approx]');
 // Al editar se conserva la fecha ya guardada; el modo "edad aproximada" solo aparece si no hay fecha escrita.
 const useApprox=box.checked&&!exact.querySelector('input').value;
 exact.hidden=useApprox;approx.hidden=!useApprox;
}

/* ---------- Eventos ---------- */
app.addEventListener('submit',event=>{
 event.preventDefault();const form=event.target,data=new FormData(form);
 if(!form.checkValidity()){
  const invalid=form.querySelector(':invalid');
  const label=invalid?.closest('.field')?.querySelector('.field-label')?.textContent;
  showError(null,invalid?.type==='checkbox'?'Marca la casilla para continuar.':invalid?.type==='email'&&invalid.value?'Revisa el correo: parece incompleto.':invalid?.validity.tooShort?'La contraseña debe tener al menos 10 caracteres.':label?'Completa el campo «'+label+'».':'Revisa los campos marcados.');
  invalid?.focus();return;
 }
 busy(form,async()=>{
  const email=String(data.get('email')||'').trim().toLowerCase();
  if(form.id==='login'){
   state.email=email;
   try{await api.login(email,String(data.get('password')));}
   catch{showError(null,'No pudimos iniciar sesión. Revisa el correo y la contraseña. Si acabas de crear la cuenta, confirma primero tu correo.');return;}
   form.reset();await load();
  }
  if(form.id==='register'){
   state.email=email;
   try{await api.register(email,String(data.get('password')));}
   catch(e){
    if(!String(e?.message).includes('EMAIL_ALREADY_REGISTERED'))throw e;
    form.reset();go('login',{error:'Ya existe una cuenta con ese correo. Inicia sesión aquí o pulsa «Olvidé mi contraseña».'});return;
   }
   form.reset();state.purpose='signup';state.lastSend=Date.now();go('confirm');
  }
  if(form.id==='forgot'){state.email=email;await api.recover(email);state.purpose='recovery';state.lastSend=Date.now();go('recovery-sent');}
  if(form.id==='reset'){
   if(!state.recovery){showError(null,'Abre primero el enlace de recuperación que te enviamos por correo.');return;}
   if(data.get('password')!==data.get('confirm')){showError(null,'Las dos contraseñas no coinciden.');return;}
   await api.reset(String(data.get('password')));form.reset();clearPrivate();go('login',{replace:true,notice:'Contraseña cambiada. Ya puedes iniciar sesión.'});
  }
  if(form.id==='pet'){
   const p=Object.fromEntries(data);delete p.photo;p.estimated=data.has('estimated');p.breed=String(p.breed||'').trim();p.weight=String(p.weight||'').trim().replace(',','.');
   if(!p.birthDate&&p.estimated){p.birthDate=birthFromAge(p.ageYears,p.ageMonths);if(!p.birthDate){showError(null,'Indica su edad aproximada en años o en meses.');return;}}
   const error=petError(p);if(error){showError(null,error);return;}
   const editing=Boolean(state.petEditing),record=await api.savePet(p,state.petRequestId,editing);
   const warning=await uploadChosenPhoto(form,'pet',record.id);
   state.pet=record;state.petEditing=null;state.tab='home';
   await load({silent:true});
   if(state.screen==='home'){state.notice=warning?'':(editing?'Cambios guardados.':'¡Listo! '+record.name+' ya tiene su espacio.');state.error=warning;render();}
  }
  if(form.id==='memory'){
   const m=Object.fromEntries(data);if(!m.title.trim()){showError(null,'Escribe qué pasó.');return;}
   const editing=Boolean(state.memoryEditing),record=await api.saveMemory({...m,petId:state.pet.id},state.memoryRequestId,editing);
   const warning=await uploadChosenPhoto(form,'memory',record.id);
   state.memoryEditing=null;state.memoryTitle='';
   await loadPet({notice:warning?'':(editing?'Cambios guardados.':'Recuerdo guardado.'),error:warning,tab:'diary'});
  }
  if(form.id==='vaccine'){
   const v=Object.fromEntries(data),error=vaccineError(v,state.pet.birth_date);if(error){showError(null,error);return;}
   await api.saveVaccination({...v,petId:state.pet.id},state.vaccineRequestId,Boolean(state.vaccineEditing));state.vaccineEditing=null;
   await loadPet({notice:'Vacuna guardada.',tab:'health'});
  }
  if(form.id==='health'){
   const editing=state.healthEditing,kind=editing?.kind||state.healthKind;
   const r={...Object.fromEntries(data),kind};if(kind==='WEIGHT')r.title='Peso';
   const error=healthError(r,state.pet.birth_date);if(error){showError(null,error);return;}
   await api.saveHealthRecord({...r,petId:state.pet.id},state.healthRequestId,Boolean(editing));
   if(kind==='WEIGHT')await syncPetWeight();
   state.healthEditing=null;
   if(state.healthFilter!=='ALL'&&state.healthFilter!==kind)state.healthFilter='ALL';
   await (kind==='WEIGHT'?load({silent:true}).then(()=>{if(state.screen==='home'){state.tab='health';state.notice='Guardado.';render();}}):loadPet({notice:'Guardado.',tab:'health'}));
  }
  if(form.id==='bulk'){
   const title=String(data.get('title')||'').trim();if(!title){showError(null,'Escribe un título para estos recuerdos.');return;}
   if(!state.bulk.items.some(item=>item.selected&&!item.blocked)){showError(null,'Marca al menos una foto.');return;}
   await saveBulk(title);
  }
  if(form.id==='delete-account'){
   const ok=await confirmDialog({title:'¿Eliminar tu cuenta?',body:'Se borrará todo para siempre. Esta acción no se puede deshacer.',confirmLabel:'Sí, eliminar',danger:true});
   if(!ok)return;
   await api.deleteAccount(state.user.email,String(data.get('password')));
   clearPrivate();go('welcome',{replace:true,notice:'Tu cuenta y todos tus datos se han eliminado.'});
  }
 });
});
app.addEventListener('click',event=>{
 const b=event.target.closest('button');if(!b||state.busy)return;
 if(b.dataset.breed){const input=document.querySelector('#pet [name=breed]');input.value=b.dataset.breed;hideBreedOptions();input.blur();return;}
 // Botón «Ver la lista»: abre todas las razas sin sacar el teclado, para elegir solo con el dedo.
 if('breedToggle' in b.dataset){
  const list=document.querySelector('#breed-options'),input=document.querySelector('#pet [name=breed]');
  if(list.hidden){input.blur();showBreedOptions(input,{showAll:true});}else hideBreedOptions();
  return;
 }
 if(b.dataset.filter){state.healthFilter=b.dataset.filter;state.error='';state.notice='';render();return;}
 if(b.dataset.suggest){const input=document.querySelector('#health [name=title]');if(input){input.value=b.dataset.suggest;input.focus();}return;}
 if(b.dataset.show){const input=document.querySelector('[name="'+b.dataset.show+'"]');input.type=input.type==='password'?'text':'password';b.textContent=input.type==='password'?'Mostrar':'Ocultar';return;}
 if(b.dataset.screen){go(b.dataset.screen);return;}
 if(b.dataset.tab){const fromHome=state.screen==='home'&&state.tab==='home';go('home',{tab:b.dataset.tab,replace:!fromHome});return;}
 const action=b.dataset.action;if(!action)return;
 const find=(list,what)=>{const item=list.find(x=>x.id===b.dataset.id);if(!item)showError(null,'No encontramos '+what+'. Puede que ya se haya eliminado.');return item;};
 busy(null,async()=>{
  switch(action){
   case 'back':goBack();break;
   case 'reload':location.reload();break;
   case 'refresh':await load();break;
   case 'clear-photo':clearPhoto();break;
   case 'logout':await api.logout();clearPrivate();go('login',{replace:true});break;
   case 'logout-everywhere':{
    if(!await confirmDialog({title:'¿Cerrar sesión en todos tus dispositivos?',body:'Tendrás que iniciar sesión de nuevo en cada uno. Tus datos no se borran.',confirmLabel:'Cerrar sesión'}))return;
    await api.logoutEverywhere();clearPrivate();go('login',{replace:true});break;
   }
   case 'resend':
    if(Date.now()-state.lastSend<60000){showError(null,'Espera un minuto antes de pedir otro correo.');return;}
    await api.resend(state.email,state.purpose);state.lastSend=Date.now();state.notice='Correo enviado. Revisa también el correo no deseado.';state.error='';render();break;
   case 'new-pet':state.petEditing=null;state.petRequestId=crypto.randomUUID();go('pet-form');break;
   case 'edit-pet':{
    const pet=b.dataset.id?find(state.pets,'esa mascota'):state.pet;if(!pet)return;
    if(pet.id!==state.pet.id){state.pet=pet;await loadPet();}
    state.petEditing=state.pet;state.petRequestId=state.pet.id;go('pet-form');break;
   }
   case 'delete-pet':{
    const pet=state.petEditing;
    if(!await confirmDialog({title:'¿Eliminar a '+pet.name+'?',body:'Se borrarán también sus recuerdos, sus vacunas y sus fotos. No se puede deshacer.',confirmLabel:'Sí, eliminar',danger:true}))return;
    await api.deletePet(pet.id);state.pet=null;state.petEditing=null;state.tab='home';
    await load({silent:true});if(state.screen==='home'){state.notice='Se eliminó a '+pet.name+'.';render();}
    break;
   }
   case 'new-memory':state.memoryEditing=null;state.memoryTitle=b.dataset.title||'';state.memoryRequestId=crypto.randomUUID();go('memory-form');break;
   case 'edit-memory':{const memory=find(state.memories,'ese recuerdo');if(!memory)return;state.memoryEditing=memory;state.memoryRequestId=memory.id;go('memory-form');break;}
   case 'delete-memory':{
    const memory=state.memoryEditing;
    if(!await confirmDialog({title:'¿Eliminar este recuerdo?',body:'«'+memory.title+'» y su foto se borrarán para siempre.',confirmLabel:'Sí, eliminar',danger:true}))return;
    await api.deleteMemory(memory.id);state.memoryEditing=null;await loadPet({notice:'Recuerdo eliminado.',tab:'diary'});break;
   }
   case 'remove-photo':{
    const holder=b.closest('.photo-field');
    if(!await confirmDialog({title:'¿Quitar esta foto?',body:'La foto se borrará. Podrás poner otra cuando quieras.',confirmLabel:'Quitar foto',danger:true}))return;
    await api.removePhoto(holder.dataset.kind,holder.dataset.id);
    if(holder.dataset.kind==='pet'){await load({silent:true});if(state.screen==='home'){state.notice='Foto quitada.';render();}}
    else{state.memoryEditing=null;await loadPet({notice:'Foto quitada.',tab:'diary'});}
    break;
   }
   case 'bulk':resetBulk();go('bulk');break;
   case 'new-vaccine':state.vaccineEditing=null;state.vaccineRequestId=crypto.randomUUID();go('vaccine-form');break;
   case 'new-health':go('health-kind');break;
   case 'pick-health':
    if(b.dataset.kind==='VACCINE'){state.vaccineEditing=null;state.vaccineRequestId=crypto.randomUUID();go('vaccine-form',{replace:true});}
    else if(HEALTH_KINDS[b.dataset.kind]){state.healthEditing=null;state.healthKind=b.dataset.kind;state.healthRequestId=crypto.randomUUID();go('health-form',{replace:true});}
    break;
   case 'edit-health':{const record=find(state.health,'ese registro');if(!record)return;state.healthEditing=record;state.healthKind=record.kind;state.healthRequestId=record.id;go('health-form');break;}
   case 'delete-health':{
    const record=find(state.health,'ese registro');if(!record)return;
    const name=record.kind==='WEIGHT'?'el peso de '+formatWeight(record.weight):'«'+record.title+'»';
    if(!await confirmDialog({title:'¿Eliminar este registro?',body:'Se quitará '+name+' del '+formatDate(record.happened_on)+'.',confirmLabel:'Sí, eliminar',danger:true}))return;
    await api.deleteHealthRecord(record.id);
    if(record.kind==='WEIGHT'){await syncPetWeight();await load({silent:true});if(state.screen==='home'){state.tab='health';state.notice='Registro eliminado.';render();}}
    else await loadPet({notice:'Registro eliminado.',tab:'health'});
    break;
   }
   case 'nearby':state.nearbyKind=b.dataset.kind==='shop'?'shop':'vet';state.nearbyStatus='idle';state.nearbyPlaces=[];go('nearby');break;
   case 'nearby-locate':{
    state.nearbyStatus='loading';state.error='';render();
    try{
     const coords=await locate();
     state.nearbyPlaces=(await api.nearby(state.nearbyKind,coords.latitude,coords.longitude)).places||[];state.nearbyStatus='done';render();
    }catch(e){
     if(isUnauthenticated(e))throw e;
     state.nearbyStatus='idle';
     state.error=String(e?.message).startsWith('GEO_')?'No pudimos obtener tu ubicación. Revisa que el navegador tenga permiso de ubicación, o abre Google Maps.':message(e);render();
    }
    break;
   }
   case 'edit-vaccine':{const vaccine=find(state.vaccinations,'esa vacuna');if(!vaccine)return;state.vaccineEditing=vaccine;state.vaccineRequestId=vaccine.id;go('vaccine-form');break;}
   case 'delete-vaccine':{
    const vaccine=find(state.vaccinations,'esa vacuna');if(!vaccine)return;
    if(!await confirmDialog({title:'¿Eliminar esta vacuna?',body:'«'+vaccine.vaccine_name+'» se quitará de su cartilla.',confirmLabel:'Sí, eliminar',danger:true}))return;
    await api.deleteVaccination(vaccine.id);await loadPet({notice:'Vacuna eliminada.',tab:'health'});break;
   }
   case 'export':{
    const url=URL.createObjectURL(new Blob([JSON.stringify(await api.exportData(),null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download='pawco-mis-datos-'+today()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    state.notice='Copia descargada con tus mascotas, recuerdos y vacunas. Las fotos no van dentro del archivo.';render();break;
   }
  }
 });
});
app.addEventListener('change',event=>{
 const target=event.target;
 if(target.id==='pet-selector'){const id=target.value;busy(null,async()=>{state.pet=state.pets.find(p=>p.id===id);await loadPet({tab:state.tab});});return;}
 if(target.id==='bulk-input'){const files=[...target.files];busy(null,()=>chooseBulk(files));return;}
 if(target.dataset.bulk!==undefined){const item=state.bulk.items[Number(target.dataset.bulk)];if(item&&!item.blocked){item.selected=target.checked;refreshBulkCount();}return;}
 if(target.name==='photo'){previewPhoto(target);return;}
 if(target.name==='species'){document.querySelector('#breed-field').innerHTML=breedField(target.value,'');return;}
 if(target.name==='estimated'||target.name==='birthDate')syncBirthFields();
});

app.addEventListener('input',event=>{if(event.target.name==='breed'&&event.target.closest('.breed-picker'))showBreedOptions(event.target,{keyboard:true});});
app.addEventListener('focusin',event=>{
 const target=event.target;
 if(target.name==='breed'&&target.closest('.breed-picker')){showBreedOptions(target,{keyboard:true});setTimeout(fitBreedOptions,350);}
 else if(!target.closest?.('.breed-picker'))hideBreedOptions();
});
app.addEventListener('keydown',event=>{if(event.key==='Escape')hideBreedOptions();});

/* ---------- Arranque ---------- */
function authRedirectOrigin(fallback){
 try{
  const url=new URL(window.location.origin);
  const local=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
  return url.protocol==='https:'||(url.protocol==='http:'&&local)?url.origin:fallback;
 }catch{return fallback;}
}
async function start(){
 history.replaceState({screen:'loading',tab:'home',depth:0},'');
 try{
  const response=await fetch(API_BASE+'/api/config');if(!response.ok)throw Error();config=await response.json();
 }catch{
  // Un fallo de red no es un problema de instalación: se ofrece reintentar, sin mensajes técnicos.
  state.screen='offline';render();return;
 }
 if(!config.configured){state.screen='setup';render();return;}
 try{
  config.authRedirectTo=authRedirectOrigin(config.origin);config.apiBase=API_BASE;
  api=createBackend(config,null,createClient);
  api.client.auth.onAuthStateChange(event=>{
   if(event==='PASSWORD_RECOVERY'){state.recovery=true;go('reset',{replace:true});}
   if(event==='SIGNED_OUT'&&state.user){clearPrivate();go('login',{replace:true});}
  });
  const user=await api.user();if(state.recovery)return;
  if(user)await load();else go('welcome',{replace:true});
 }catch{state.screen='offline';render();}
}
start();
