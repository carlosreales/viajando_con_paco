// Lee la fecha en que se tomó una foto JPEG (EXIF DateTimeOriginal) sin dependencias.
// Devuelve 'AAAA-MM-DD' o '' si la foto no la trae o no es un JPEG.
export function exifDate(buffer){
 try{
  const view=new DataView(buffer instanceof ArrayBuffer?buffer:buffer.buffer,buffer.byteOffset||0,buffer.byteLength);
  if(view.byteLength<12||view.getUint16(0)!==0xFFD8)return '';
  let offset=2;
  while(offset+4<=view.byteLength){
   const marker=view.getUint16(offset),size=view.getUint16(offset+2);
   if((marker&0xFF00)!==0xFF00||size<2)return '';
   if(marker===0xFFE1&&view.getUint32(offset+4)===0x45786966)return fromTiff(view,offset+10,offset+2+size);
   if(marker===0xFFDA)return '';
   offset+=2+size;
  }
 }catch{/* archivo dañado o truncado */}
 return '';
}
function fromTiff(view,start,end){
 const little=view.getUint16(start)===0x4949;
 const u16=o=>view.getUint16(o,little),u32=o=>view.getUint32(o,little);
 if(u16(start+2)!==42)return '';
 const text=(offset,count)=>{let out='';for(let i=0;i<count&&offset+i<end;i++){const c=view.getUint8(offset+i);if(!c)break;out+=String.fromCharCode(c);}return out;};
 const entries=ifd=>{
  const found={};if(ifd+2>end)return found;
  const count=u16(ifd);
  for(let i=0;i<count;i++){
   const entry=ifd+2+i*12;if(entry+12>end)break;
   found[u16(entry)]={type:u16(entry+2),count:u32(entry+4),value:u32(entry+8)};
  }
  return found;
 };
 const main=entries(start+u32(start+4));
 const detail=main[0x8769]?entries(start+main[0x8769].value):{};
 for(const tag of [detail[0x9003],detail[0x9004],main[0x0132]]){
  if(!tag||tag.type!==2||tag.count<10)continue;
  const match=/^(\d{4})[:\-](\d{2})[:\-](\d{2})/.exec(text(start+tag.value,tag.count));
  if(!match)continue;
  const [,y,m,d]=match,date=new Date(Date.UTC(+y,+m-1,+d));
  if(+y>=1990&&date.getUTCFullYear()===+y&&date.getUTCMonth()===+m-1&&date.getUTCDate()===+d)return y+'-'+m+'-'+d;
 }
 return '';
}
// Fecha que se propondrá para el recuerdo: la de la foto si existe; si no, la del archivo. Nunca futura.
export function photoDate(exif,lastModified,now){
 let date=exif;
 if(!date&&Number.isFinite(lastModified)&&lastModified>0){
  const d=new Date(lastModified);
  date=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 }
 if(!date||date>now)return now;
 return date;
}
