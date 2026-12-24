// Detección de mascotas en el propio dispositivo. Este archivo se carga solo cuando el usuario
// pide analizar sus fotos: las imágenes no salen del teléfono para ser analizadas.
import '@tensorflow/tfjs-backend-webgl';
import '@tensorflow/tfjs-backend-cpu';
import * as tf from '@tensorflow/tfjs-core';
import {load} from '@tensorflow-models/coco-ssd';

const KINDS={dog:'DOG',cat:'CAT',bird:'OTHER',horse:'OTHER',sheep:'OTHER',cow:'OTHER'};
export async function createDetector(modelUrl='/models/coco-ssd/model.json'){
 await tf.ready();
 const model=await load({modelUrl});
 return {
  backend:tf.getBackend(),
  // Devuelve el animal más claro de la foto ({kind:'DOG'|'CAT'|'OTHER',score}) o null si no hay ninguno.
  // La especie es orientativa (un perro muy peludo puede salir como gato): sirve para saber si hay mascota.
  async detect(source){
   const animals=(await model.detect(source,12,0.4)).filter(item=>KINDS[item.class]).sort((x,y)=>y.score-x.score);
   // Si hay un perro o un gato, tiene prioridad sobre otros animales de la misma foto.
   const found=animals.find(item=>KINDS[item.class]!=='OTHER')||animals[0];
   return found?{kind:KINDS[found.class],score:Math.round(found.score*100)/100}:null;
  }
 };
}
