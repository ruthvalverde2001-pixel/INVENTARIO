// Prueba: la lista de fases sale del Drive aunque no haya picking ni entregas; MARA desde el Drive; actualización en segundo plano; errores visibles.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const L400 = 'FECHA,GESTIÓN,VIAJE REAL,CLIENTE,TRANSPORTISTA,PLACA,FASE,CANAL SISTEMA\n2/01,CANAL MODERNO,1000070256,TTUS,TRANSP,bdc918,4000005486,CNL-OUT-10\n2/01,RL AS,1000070300,SOLANA,CODISO,f4h892,4000005507,CNL-OUT-11\n';
let DIN = 'GESTIÓN,FASE,CLIENTE,STATUS,CANAL SISTEMA,CANAL FÍSICO,CONO\nCANAL MODERNO,4000005486,TTUS,EN PROCESO,CNL-OUT-10,P 19 FONDO,VERDE\nRL AS,4000005507,SOLANA,CONFIRMADA,CNL-OUT-11,P3 FONDO,AZUL\nX,4000007001,VIEJO,CERRADO,CNL-OUT-90,P1,ROJO\nX,4000007002,FUTURO,POR LANZAR,CNL-OUT-91,P1,ROJO\n';
const MARA = 'CÓDIGO,DESCRIPCIÓN,EAN UMA,UMA,CONVERSIÓN CAMA / PQT,CONVERSION PAL / CAMA,CONVERSION PAL / PQT\n5905005,JABON SPA 90GR,17750672000784,CJA,11,6,66\n5905006,JABON SPA 4UND,17750672000777,CJA,19,7,133\n';
let hits = 0, caido = false, estado = { l: L400 };
globalThis.fetch = async u => { hits++; await new Promise(r => setTimeout(r, 30)); if (caido) return { ok: false, status: 503, text: async () => '' };
  u = String(u); return { ok: true, status: 200, text: async () => (u.includes('l400') ? estado.l : u.includes('dinamica') ? DIN : u.includes('mara') ? MARA : 'x') }; };
const { API: A, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'secreto1')).token;
await A.platConfigSet(t, { DRIVE_CSV_L400: 'https://d.test/l400.csv', DRIVE_CSV_DINAMICA: 'https://d.test/dinamica.csv', DRIVE_CSV_MARA: 'https://d.test/mara.csv' });
const ok = m => console.log('  ✔ ' + m);

let f = await A.getFOs();      // primera vez: sin datos guardados -> espera al Drive
assert.equal(f.length, 2); const a = f.find(x => x.fase === '4000005486');
assert.equal(a.fo, '1000070256'); assert.equal(a.sis, 'CNL-OUT-10'); assert.equal(a.fis, 'P 19 FONDO'); assert.equal(a.cono, 'VERDE'); assert.equal(a.pk, 'SIN PICKING');
assert.ok(!f.some(x => ['4000007001', '4000007002', '4000007003'].includes(x.fase)), 'CERRADO / POR LANZAR / solo-L400 no aparecen'); ok('solo CONFIRMADA y EN PROCESO (CERRADO, POR LANZAR y viajes históricos de L400 quedan fuera)'); ok('lista de fases/FO desde el Drive sin picking ni entregas (' + f.length + ' fases, canal físico y cono incluidos)');
assert.equal((await pg.query('select count(*)::int n from mara')).rows[0].n, 2); assert.equal((await A.buscarCodigo('5905005')).desc, 'JABON SPA 90GR'); assert.equal((await A.buscarCodigo('17750672000777')).codigo, '5905006'); ok('MARA traída del Drive y consultable');
const h1 = hits; await A.getFOs(); assert.equal(hits, h1); ok('dentro de la ventana no vuelve a descargar');

// con datos guardados y vencido: responde YA y actualiza detrás
estado.l += '2/01,RL AS,1000070400,NUEVO,T,x1,4000005600,CNL-OUT-12\n2/01,RL AS,1000070401,HISTORICO,T,x2,4000007003,CNL-OUT-13\n'; DIN += 'RL AS,4000005600,NUEVO,EN PROCESO,CNL-OUT-12,P4,\n';
await pg.query("update config set valor='1' where clave='drive_sync'"); await pg.query("delete from config where clave='drive_sync_ini'");
const t0 = Date.now(); f = await A.getFOs(); const ms = Date.now() - t0;
assert.ok(f.length >= 2, 'responde con lo guardado'); 
await new Promise(r => setTimeout(r, 200)); f = await A.getFOs(); assert.equal(f.length, 3); ok('con datos guardados responde con lo guardado y se actualiza en segundo plano');

// Drive caído: se conserva lo guardado y el error se ve en Ajustes
caido = true; await pg.query("update config set valor='1' where clave='drive_sync'"); await pg.query("delete from config where clave='drive_sync_ini'");
await A.getFOs(); await new Promise(r => setTimeout(r, 200));
assert.equal((await A.getFOs()).length, 3); assert.match((await A.platConfigGet(t)).error, /503/); ok('Drive caído: no se pierde nada y el error aparece en Ajustes');
caido = false; const r = await A.adminSyncDrive(t); assert.match(r.msg, /MARA: 2 códigos/); assert.equal((await A.platConfigGet(t)).error, ''); ok('«Sincronizar ahora» trae Drive + MARA y limpia el error');
estado.l = 'a,b\n1,2\n'; await assert.rejects(() => A.adminSyncDrive(t), /FASE|VIAJE REAL/); assert.equal((await A.getFOs()).length >= 3, true); ok('hoja equivocada: error claro y no borra datos');
console.log('\nDRIVE2 OK');
