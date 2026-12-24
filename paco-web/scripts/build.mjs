import {build} from 'esbuild';
import {mkdir,copyFile,readFile,access,stat} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const EXTENSIONS=['','.mjs','.js','.cjs','.json'];
async function resolveFile(candidate){
 for(const suffix of EXTENSIONS){
  const target=candidate+suffix;
  try{const info=await stat(target);if(info.isFile())return target;}catch{}
 }
 for(const suffix of EXTENSIONS.slice(1)){
  const target=path.join(candidate,'index'+suffix);
  try{const info=await stat(target);if(info.isFile())return target;}catch{}
 }
 throw Error('Cannot resolve '+candidate);
}
const workspaceFiles={name:'workspace-files',setup(builder){
 builder.onResolve({filter:/.*/},async args=>{
  if(/^https:\/\//.test(args.path))return {path:args.path,external:true};
  let resolved;
  if(args.path.startsWith('.')||path.isAbsolute(args.path)){
   resolved=await resolveFile(path.resolve(args.importer?path.dirname(args.importer):root,args.path));
  }else{
   const require=createRequire(args.importer||path.join(root,'package.json'));
   resolved=require.resolve(args.path);
   if(resolved.endsWith('.cjs')){
    const esm=resolved.slice(0,-4)+'.mjs';
    try{await access(esm);resolved=esm;}catch{}
   }
   resolved=await resolveFile(resolved);
  }
  return {path:resolved,namespace:'workspace'};
 });
 builder.onLoad({filter:/.*/,namespace:'workspace'},async args=>({contents:await readFile(args.path,'utf8'),loader:args.path.endsWith('.json')?'json':'js'}));
}};
await mkdir(path.join(root,'dist'),{recursive:true});
await mkdir(path.join(root,'dist','fonts'),{recursive:true});
await build({entryPoints:[path.join(root,'src','app.js')],plugins:[workspaceFiles],bundle:true,format:'esm',outfile:path.join(root,'dist','app.js'),platform:'browser',target:['es2022'],minify:true});
// Detector de mascotas: paquete aparte que solo se descarga si el usuario pide analizar sus fotos.
// Si no se pudiera construir, la app sigue funcionando y deja elegir las fotos a mano.
try{
 await build({entryPoints:[path.join(root,'src','detector.js')],bundle:true,format:'esm',outfile:path.join(root,'dist','detector.js'),platform:'browser',mainFields:['browser','module','main'],target:['es2022'],minify:true,logLevel:'silent'});
 await mkdir(path.join(root,'dist','models','coco-ssd'),{recursive:true});
 for(const file of ['model.json','weights.bin'])await copyFile(path.join(root,'src','models','coco-ssd',file),path.join(root,'dist','models','coco-ssd',file));
}catch(error){console.warn('AVISO: no se pudo construir el detector de mascotas. La carga de varias fotos funcionará sin análisis automático.',error?.message?.split('\n')[0]||'');}
for(const file of ['index.html','privacidad.html','terminos.html','eliminar-cuenta.html','ayuda.html','style.css','dog.svg','paco-mark.svg','manifest.webmanifest','register-sw.js','sw.js'])await copyFile(path.join(root,'src',file),path.join(root,'dist',file));
for(const weight of ['400','500','600','700'])await copyFile(path.join(root,'src','fonts','bricolage-grotesque-'+weight+'.ttf'),path.join(root,'dist','fonts','bricolage-grotesque-'+weight+'.ttf'));
// Iconos PNG a partir de la marca: los exigen la instalación en Android, iOS y las tiendas.
const sharp=(await import('sharp')).default;
const mark=await readFile(path.join(root,'src','paco-mark.svg'));
await mkdir(path.join(root,'dist','icons'),{recursive:true});
async function iconFile(name,size,ratio){
 const inner=Math.round(size*ratio);
 const logo=await sharp(mark,{density:600}).resize(inner,inner,{fit:'contain',background:{r:0,g:0,b:0,alpha:0}}).png().toBuffer();
 await sharp({create:{width:size,height:size,channels:4,background:'#F6F4F2'}}).composite([{input:logo,gravity:'center'}]).png().toFile(path.join(root,'dist','icons',name));
}
await iconFile('icon-192.png',192,.78);await iconFile('icon-512.png',512,.78);
await iconFile('icon-maskable-512.png',512,.56);await iconFile('apple-touch-icon.png',180,.72);await iconFile('favicon.png',64,.9);
console.log('Pawco build OK');
