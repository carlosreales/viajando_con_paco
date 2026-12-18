import test from 'node:test';
import assert from 'node:assert/strict';
import {formatDate,formatWeight,birthFromAge,vaccineError,vaccineReminder} from '../src/domain.js';

test('validates vaccination dates against the pet profile',()=>{
 assert.equal(vaccineError({vaccineName:'Rabia',administeredOn:'2025-05-01',nextDueOn:'2026-05-01',notes:''},'2024-01-01','2025-12-31'),'');
 assert.match(vaccineError({vaccineName:'',administeredOn:'2025-05-01',nextDueOn:'',notes:''},'2024-01-01','2025-12-31'),/nombre/i);
 assert.match(vaccineError({vaccineName:'Rabia',administeredOn:'2023-12-31',nextDueOn:'',notes:''},'2024-01-01','2025-12-31'),/nacimiento/i);
 assert.match(vaccineError({vaccineName:'Rabia',administeredOn:'2025-05-01',nextDueOn:'2025-04-30',notes:''},'2024-01-01','2025-12-31'),/próxima dosis/i);
});

test('classifies due dates for the health reminders',()=>{
 assert.deepEqual(vaccineReminder(null,'2025-06-01'),{kind:'NONE',label:''});
 assert.deepEqual(vaccineReminder('2025-05-31','2025-06-01'),{kind:'OVERDUE',label:'Vencida'});
 assert.deepEqual(vaccineReminder('2025-06-01','2025-06-01'),{kind:'DUE',label:'Vence hoy'});
 assert.deepEqual(vaccineReminder('2025-06-15','2025-06-01'),{kind:'DUE',label:'Vence en 14 días'});
 assert.deepEqual(vaccineReminder('2025-07-15','2025-06-01'),{kind:'UPCOMING',label:'Próxima: 15 jul 2025'});
});
test('formats dates and weight the way people read them, and estimates a birth date from an age',()=>{
 assert.equal(formatDate('2026-12-05'),'5 de diciembre de 2026');assert.equal(formatDate('2026-12-05','short'),'5 dic 2026');
 assert.equal(formatDate('2026-12-05','month'),'diciembre de 2026');assert.equal(formatDate('no'),'');
 assert.equal(formatWeight(28.5),'28,5 kg');assert.equal(formatWeight(4),'4 kg');assert.equal(formatWeight(null),'');
 assert.equal(birthFromAge(3,2,'2026-12-18'),'2023-10-18');assert.equal(birthFromAge(0,11,'2026-01-31'),'2025-02-28');
 assert.equal(birthFromAge(0,0,'2026-12-18'),'');assert.equal(birthFromAge(41,0,'2026-12-18'),'');
});
