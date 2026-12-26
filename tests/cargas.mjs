// Prueba: limpieza de fases históricas + vista "Cargas por fase" (admin y asistente) + permisos.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const L400 = 'GESTIÓN,VIAJE REAL,CLIENTE,FASE\nCM,1000070256,TTUS,4000005486\nCM,1000070256,TTUS,4000005489\nRL,1000070300,SOLANA,4000005507\nRL,1000070999,VIEJO,4000007777\n';
const DIN = 'FASE,STATUS,CANAL SISTEMA,CANAL FÍSICO,CONO\n4000005486,EN PROCESO,CNL-OUT-10,P1,VERDE\n4000005489,CONFIRMADA,CNL-OUT-98,P2,\n4000005507,CONFIRMADA,CNL-OUT-11,P3,AZUL\n4000007777,CERRADO,X,Y,\n';
globalThis.fetch = async u => ({ ok: true, status: 200, text: async () => (String(u).includes('l400') ? L400 : DIN) });
const { API: A, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'secreto1')).token;
await A.cuentasGuardar(t, { usuario: 'asis', nombre: 'Asis', rol: 'asistente', clave: 'clave123' });
await A.cuentasGuardar(t, { usuario: 'val', nombre: 'Val', rol: 'validador', clave: 'clave123' });
const ta = (await A.authLogin('asis', 'clave123')).token, tv = (await A.authLogin('val', 'clave123')).token;
const ok = m => console.log('  ✔ ' + m);
// basura histórica previa: 14k fases PENDIENTE sin nada; una con picking y una con validador deben quedarse
await pg.query("insert into estados (fase,fo,estado,validador) values ('4000000001','1','PENDIENTE',''),('4000000002','1','PENDIENTE',''),('4000000003','1','PENDIENTE',''),('4000000004','1','PENDIENTE','KIARA')");
await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real) values ('4000000002','9','C',1,1)");
await A.platConfigSet(t, { DRIVE_CSV_L400: 'https://d.test/l400.csv', DRIVE_CSV_DINAMICA: 'https://d.test/dinamica.csv' });
await A.adminSyncDrive(t);
const e = (await pg.query("select fase from estados order by fase")).rows.map(r => r.fase);
assert.ok(!e.includes('4000000001') && !e.includes('4000000003') && !e.includes('4000007777'), 'basura eliminada');
assert.ok(e.includes('4000000002') && e.includes('4000000004'), 'con picking o validador se conservan'); ok('limpieza: se van las fases históricas vacías; se quedan las que tienen trabajo');
const f = await A.getFOs(); assert.deepEqual(f.map(x => x.fase).filter(x => !x.startsWith('40000000')).sort(), ['4000005486', '4000005489', '4000005507']); ok('pendientes: solo CONFIRMADA / EN PROCESO');

// cargas: 5486 con entregas+picking que coinciden; 5489 solo entregas; 5507 sin cargar
await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real, descripcion) values ('4000005486','1','C',100,100,'a'),('4000005486','2','C',50,50,'b'),('4000005486','3','A',5,0,'c')");
await A.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA'], ['E1', '1', 'a', 120], ['E1', '2', 'b', 50], ['E2', '7', 'g', 3], ['E3', '8', 'h', 1], ['E3', '9', 'h', 2]]);
await pg.query("update stock_entregas set fase='4000005489', fo='1000070256' where entrega='E2'");
const C = await A.adminCargasFase(ta);                       // el asistente también puede
const g = x => C.fases.find(y => y.fase === x);
assert.equal(g('4000005486').match, 'COINCIDE'); assert.equal(g('4000005486').ent, 1); assert.equal(g('4000005486').tar, 3); assert.equal(g('4000005486').anul, 1); assert.equal(g('4000005486').fo, '1000070256');
assert.equal(g('4000005489').match, 'SOLO ENTREGAS'); assert.equal(g('4000005507').match, 'SIN CARGAR');
assert.equal(g('4000005486').drive, 'EN PROCESO'); assert.equal(C.fases[0].fase, '4000005486', 'EN PROCESO primero'); assert.equal(C.entregasSinFase, 1);
ok('cargas por fase: coincide / solo entregas / sin cargar, anuladas, entregas sin fase');
await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real) values ('4000005489','7','C',3,3),('4000005489','8','C',1,1)");
const d = await A.adminFaseDetalle(t, '4000005489'); const st = Object.fromEntries(d.codigos.map(c => [c.codigo, c.estado]));
assert.deepEqual(st, { '7': 'OK', '8': 'SOBRA EN PICKING' }); assert.equal((await A.adminCargasFase(t)).fases.find(x => x.fase === '4000005489').match, 'DIFIERE');
const d2 = await A.adminFaseDetalle(t, '4000005486'); assert.equal(d2.codigos.find(c => c.codigo === '1').estado, 'CANTIDAD DISTINTA'); assert.equal(d2.codigos.some(c => c.codigo === '3'), false, 'tarea anulada no cuenta');
ok('detalle por código: OK / sobra en picking / cantidad distinta; anuladas ignoradas');
await assert.rejects(() => A.adminCargasFase(tv), /permiso|administr/i); await assert.rejects(() => A.adminFaseDetalle(tv, '4000005486'), /permiso|administr/i); ok('el validador no accede');
console.log('\nCARGAS OK');
