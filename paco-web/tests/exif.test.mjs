import test from 'node:test';import assert from 'node:assert/strict';import sharp from 'sharp';
import {exifDate,photoDate} from '../src/exif.js';
const jpeg=exif=>sharp({create:{width:8,height:8,channels:3,background:'#3366aa'}}).withExif(exif).jpeg().toBuffer();
test('reads the capture date from a JPEG and ignores files without one',async()=>{
 assert.equal(exifDate(await jpeg({IFD2:{DateTimeOriginal:'2024:05:17 10:30:00'}})),'2024-05-17');
 assert.equal(exifDate(await jpeg({IFD0:{DateTime:'2023:12:31 23:59:59'}})),'2023-12-31');
 assert.equal(exifDate(await jpeg({IFD0:{DateTime:'2023:12:31 23:59:59'},IFD2:{DateTimeOriginal:'2021:01:02 03:04:05'}})),'2021-01-02');
 assert.equal(exifDate(await jpeg({IFD2:{DateTimeOriginal:'0000:00:00 00:00:00'}})),'');
 assert.equal(exifDate(await jpeg({IFD2:{DateTimeOriginal:'2024:02:31 10:00:00'}})),'');
 assert.equal(exifDate(await sharp({create:{width:8,height:8,channels:3,background:'#fff'}}).jpeg().toBuffer()),'');
 assert.equal(exifDate(await sharp({create:{width:8,height:8,channels:3,background:'#fff'}}).png().toBuffer()),'');
 assert.equal(exifDate(new Uint8Array([0xFF,0xD8,0xFF,0xE1,0xFF,0xFF,1,2,3]).buffer),'');
 assert.equal(exifDate(new ArrayBuffer(0)),'');
 const whole=await jpeg({IFD2:{DateTimeOriginal:'2024:05:17 10:30:00'}});
 assert.equal(exifDate(whole.buffer.slice(whole.byteOffset,whole.byteOffset+whole.byteLength)),'2024-05-17');
});
test('proposes the photo date, falls back to the file date and never a future date',()=>{
 assert.equal(photoDate('2024-05-17',0,'2026-12-24'),'2024-05-17');
 assert.equal(photoDate('',new Date(2025,2,9,12).getTime(),'2026-12-24'),'2025-03-09');
 assert.equal(photoDate('',NaN,'2026-12-24'),'2026-12-24');
 assert.equal(photoDate('2030-01-01',0,'2026-12-24'),'2026-12-24');
});
