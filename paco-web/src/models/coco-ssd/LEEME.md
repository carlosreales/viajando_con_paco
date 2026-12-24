# Modelo de detección de mascotas

Modelo COCO-SSD (SSDLite MobileNet v2) en formato TensorFlow.js, con licencia Apache-2.0.
Se usa solo en el navegador del usuario para sugerir qué fotos contienen un perro o un gato;
las fotos no se envían a ningún servidor para analizarlas.

- Origen: copia del modelo publicada en el paquete npm `node-red-contrib-tfjs-coco-ssd@1.0.6`
  (carpeta `models/coco-ssd`), que redistribuye el modelo de `@tensorflow-models/coco-ssd`.
- Cambio aplicado: los pesos `float32` se cuantizaron a `uint8` (18 MB → 4,6 MB) para que la
  descarga en el móvil sea ligera. TensorFlow.js los decodifica de forma nativa.
- Se descarga una sola vez, cuando el usuario pide analizar sus fotos, y queda en la caché.
