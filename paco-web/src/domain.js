export function dateValid(value) {
 if (!/^\d{4}-\d{2}-\d{2}$/.test(value||'')) return false;
 const d=new Date(value+'T00:00:00Z');
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value;
}
export function today() {
 const d=new Date(); return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
export function petError(p,now=today()) {
 if(!p.name?.trim()||p.name.trim().length>80)return 'Escribe su nombre (máximo 80 caracteres).';
 if(!['DOG','CAT','OTHER'].includes(p.species))return 'Selecciona una especie.';
 if((p.breed||'').length>80)return 'La raza no puede superar 80 caracteres.';
 const oldest=String(Number(now.slice(0,4))-40)+now.slice(4);
 if(!dateValid(p.birthDate)||p.birthDate>now||p.birthDate<oldest)return 'Elige una fecha válida entre hoy y hace 40 años.';
 if(p.weight&&(!Number.isFinite(Number(p.weight))||Number(p.weight)<0.1||Number(p.weight)>120))return 'El peso debe estar entre 0,1 y 120 kg.';
 return '';
}
export function ageLabel(birth,now=today()) {
 if(!dateValid(birth)||birth>now)return '';
 const [by,bm,bd]=birth.split('-').map(Number),[y,m,d]=now.split('-').map(Number);
 const anniversary=Math.min(bd,new Date(Date.UTC(y,m,0)).getUTCDate());
 const months=(y-by)*12+m-bm-(d<anniversary?1:0);
 const days=Math.floor((Date.parse(now)-Date.parse(birth))/86400000);
 if(months<1)return days+(days===1?' día':' días');
 if(months<3)return Math.floor(days/7)+' semanas';
 if(months<24)return months+' meses';
 return Math.floor(months/12)+' años'+(months%12?' y '+months%12+' meses':'');
}
export function vaccineError(v,birthDate,now=today()) {
 if(!v.vaccineName?.trim()||v.vaccineName.trim().length>100)return 'Escribe el nombre de la vacuna (máximo 100 caracteres).';
 if(!dateValid(v.administeredOn)||v.administeredOn<birthDate||v.administeredOn>now)return 'La fecha de la vacuna debe estar entre su nacimiento y hoy.';
 if(v.nextDueOn&&(!dateValid(v.nextDueOn)||v.nextDueOn<v.administeredOn))return 'La próxima dosis no puede ser anterior a la fecha de la vacuna.';
 if((v.notes||'').length>1000)return 'Las notas no pueden superar 1.000 caracteres.';
 return '';
}
export function vaccineReminder(nextDueOn,now=today()) {
 if(!dateValid(nextDueOn))return {kind:'NONE',label:''};
 const days=Math.floor((Date.parse(nextDueOn+'T00:00:00Z')-Date.parse(now+'T00:00:00Z'))/86400000);
 if(days<0)return {kind:'OVERDUE',label:'Vencida'};
 if(days===0)return {kind:'DUE',label:'Vence hoy'};
 if(days<=30)return {kind:'DUE',label:'Vence en '+days+' '+(days===1?'día':'días')};
 return {kind:'UPCOMING',label:'Próxima: '+formatDate(nextDueOn,'short')};
}
export function escapeHtml(v) { return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
// Fechas legibles: "15 de diciembre de 2026" (long), "15 dic 2026" (short) o "diciembre de 2026" (month).
export function formatDate(value,style='long') {
 if(!dateValid(value))return '';
 const [y,m,d]=value.split('-').map(Number);
 if(style==='month')return MONTHS[m-1]+' de '+y;
 if(style==='short')return d+' '+MONTHS[m-1].slice(0,3)+' '+y;
 return d+' de '+MONTHS[m-1]+' de '+y;
}
// Peso con coma decimal, como se escribe en español: 28,5 kg.
export function formatWeight(weight) {
 const n=Number(weight);
 if(!Number.isFinite(n)||n<=0)return '';
 return String(Math.round(n*10)/10).replace('.',',')+' kg';
}
// Para quien no conoce la fecha exacta: calcula un nacimiento aproximado desde "unos X años y Y meses".
export function birthFromAge(years,months,now=today()) {
 const y=Math.trunc(Number(years)||0),mo=Math.trunc(Number(months)||0);
 if(y<0||mo<0||mo>11||y>40||(y===0&&mo===0))return '';
 const [ny,nm,nd]=now.split('-').map(Number);
 const total=ny*12+(nm-1)-(y*12+mo);
 const by=Math.floor(total/12),bm=total%12+1;
 const day=Math.min(nd,new Date(Date.UTC(by,bm,0)).getUTCDate());
 return [by,String(bm).padStart(2,'0'),String(day).padStart(2,'0')].join('-');
}
// Tipos de registro de salud (además de las vacunas, que tienen su propia tabla).
export const HEALTH_KINDS={
 DEWORMING:{label:'Desparasitación',add:'Desparasitación',titleLabel:'¿Qué se le dio?',titleHint:'Por ejemplo: «Pipeta» o «Pastilla interna».',dateLabel:'¿Cuándo se la diste?',nextLabel:'¿Cuándo toca la siguiente? (opcional)',suggestions:['Pipeta','Pastilla interna','Collar antiparasitario']},
 VET_VISIT:{label:'Veterinario',add:'Visita al veterinario',titleLabel:'Motivo de la visita',titleHint:'Por ejemplo: «Revisión anual».',dateLabel:'¿Cuándo fue?',nextLabel:'Próxima revisión (opcional)',suggestions:['Revisión anual','Urgencia','Control']},
 MEDICATION:{label:'Medicación',add:'Medicación',titleLabel:'Medicamento y dosis',titleHint:'Por ejemplo: «Antibiótico, 1 pastilla cada 12 horas».',dateLabel:'¿Cuándo empezó?',nextLabel:'¿Hasta cuándo? (opcional)',suggestions:[]},
 WEIGHT:{label:'Peso',add:'Peso',titleLabel:'',titleHint:'',dateLabel:'¿Cuándo lo pesaste?',nextLabel:'',suggestions:[]},
 CARE:{label:'Cuidados',add:'Baño, peluquería o uñas',titleLabel:'¿Qué se le hizo?',titleHint:'Por ejemplo: «Baño» o «Corte de uñas».',dateLabel:'¿Cuándo fue?',nextLabel:'¿Cuándo toca otra vez? (opcional)',suggestions:['Baño','Peluquería','Corte de uñas']}
};
export function healthError(r,birthDate,now=today()) {
 if(!HEALTH_KINDS[r.kind])return 'Elige qué quieres anotar.';
 if(r.kind==='WEIGHT'){
  const w=Number(String(r.weight||'').replace(',','.'));
  if(!Number.isFinite(w)||w<0.1||w>120)return 'Escribe el peso en kilos, entre 0,1 y 120.';
 }else if(!r.title?.trim()||r.title.trim().length>100)return 'Completa el campo «'+HEALTH_KINDS[r.kind].titleLabel+'» (máximo 100 caracteres).';
 if(!dateValid(r.happenedOn)||r.happenedOn<birthDate||r.happenedOn>now)return 'La fecha debe estar entre su nacimiento y hoy.';
 if(r.nextDueOn&&(!dateValid(r.nextDueOn)||r.nextDueOn<r.happenedOn))return 'La próxima fecha no puede ser anterior a la del registro.';
 if((r.notes||'').length>1000)return 'Las notas no pueden superar 1.000 caracteres.';
 return '';
}
// Distancia legible: «a 350 m» o «a 1,2 km».
export function formatDistance(meters) {
 const m=Number(meters);
 if(!Number.isFinite(m)||m<0)return '';
 if(m<1000)return 'a '+Math.max(10,Math.round(m/10)*10)+' m';
 return 'a '+String(Math.round(m/100)/10).replace('.',',')+' km';
}
