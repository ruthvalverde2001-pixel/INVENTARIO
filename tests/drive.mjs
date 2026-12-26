// Prueba: lectura del Drive publicado (CSV simulado) + asignación entrega -> fase -> FO por lista de códigos.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const L400 = 'FECHA,FECHA DE CITA,HORA DE CITA,GESTIÓN,VIAJE,VIAJE REAL,DESTINO,CLIENTE,PESO KG,TRANSPORTISTA,PLACA,FASE,CANAL SISTEMA\n'
 + '2/01/2026,3/1/2026,9:00:00,CANAL MODERNO,1000070256-1,1000070256,T.ORIENTE,"TTUS - HUACHIPA, (SECOS)","9.495,080",TRANSPORTES SA,bdc918,4000005486,CNL-OUT-10\n'
 + '2/01/2026,3/1/2026,9:00:00,CANAL MODERNO,1000070256-2,1000070256,T.LIMPIEZA,TTUS,"1.000",TRANSPORTES SA,bdc918,4000005489,CNL-OUT-98\n'
 + '2/01/2026,-,-,RL AS,1000070300,1000070300,LIMA,SOLANA,"2.635",CODISO,f4h892,4000005507,CNL-OUT-11\n'
 + 'Suma total,,,,,,,,,,,,\n';
const DIN = 'GESTIÓN,FECHA,FECHA DE CITA,FASE,CLIENTE,TRANSPORTISTA,STATUS,ESTATUS DE M,CANAL SISTEMA,CANAL FÍSICO,CONO\n'
 + 'CANAL MODERNO,17/12,22/12,,CD MASS,TRANSPORTES,POR LANZAR,,,,\n'
 + ',18/12,19/12,4000005486,CD MASS,TRANSPORTES,EN PROCESO,PENDIENTE,CNL-OUT-10,P 19 FONDO,VERDE\n'
 + ',,,4000005489,CD MASS,TRANSPORTES,CERRADO,PENDIENTE,CNL-OUT-98,P2 ADELANTE,\n'
 + ',,,4000005507,TIENDAS,TRANSPORTES,CONFIRMADA,PENDIENTE,CNL-OUT-11,P3 FONDO,AZUL\n';
let hits = 0;
globalThis.fetch = async u => { hits++; return { ok: true, status: 200, text: async () => (String(u).includes('l400') ? L400 : DIN) }; };
const { API, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const t = (await API.authCrearPrimera('ruth', 'Ruth', 'secreto1')).token;
await API.platConfigSet(t, { DRIVE_CSV_L400: 'https://drive.test/l400.csv', DRIVE_CSV_DINAMICA: 'https://drive.test/dinamica.csv' });

// picking: A = {1,2}, B = {3,4}, C = {5,6,7}, D = {8}; una tarea anulada (A) de 4 en B
const P = [['4000005486', '1', 'C', 100], ['4000005486', '2', 'C', 50], ['4000005489', '3', 'C', 10], ['4000005489', '4', 'C', 10], ['4000005507', '5', 'C', 1], ['4000005507', '6', 'C', 1], ['4000005507', '7', 'C', 1], ['4000005507', '8', 'A', 1]];
for (const [fa, pr, st, q] of P) await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real) values ($1,$2,$3,$4,$4)", [fa, pr, st, q]);
const r = await API.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA'],
  ['E1', '1', 'a', 120], ['E1', '2', 'b', 50],                       // exacta (cantidad distinta: 120 vs 100 picking)
  ['E2', '3', 'c', 10], ['E3', '4', 'd', 12],                        // dos entregas -> una fase (unión)
  ['E4', '5', 'e', 1], ['E4', '6', 'f', 1],                          // le falta el 7 -> no coincide
  ['E5', '5', 'e', 1], ['E5', '6', 'f', 1], ['E5', '7', 'g', 1], ['E5', '9', 'h', 1]]); // código extra -> no coincide
console.log(r.msg);
const fo = async e => (await pg.query("select distinct fase, fo from stock_entregas where entrega=$1", [e])).rows[0];
assert.deepEqual(await fo('E1'), { fase: '4000005486', fo: '1000070256' });
assert.equal((await fo('E2')).fase, '4000005489'); assert.equal((await fo('E3')).fase, '4000005489');   // fase CERRADA en el Drive: se asigna igual por códigos (sin FO del Drive)
assert.equal((await fo('E4')).fase, ''); assert.equal((await fo('E5')).fase, '');
console.log('  ✔ asignación: exacta, unión de entregas, y rechazo de faltante/sobrante de códigos');
// Drive: FO por fase desde L400, canales y cono desde DINAMICA, viajes con comas entre comillas
const d = (await pg.query("select fo_real, fase, canal_sistema, canal_fisico, cono, status from dinamica_drive order by fase")).rows;
assert.equal(d.length, 2, 'solo CONFIRMADA y EN PROCESO'); assert.deepEqual(d[0], { fo_real: '1000070256', fase: '4000005486', canal_sistema: 'CNL-OUT-10', canal_fisico: 'P 19 FONDO', cono: 'VERDE', status: 'EN PROCESO' });
assert.equal((await pg.query("select cliente from drive_viajes where fo_real='1000070256' order by ord limit 1")).rows[0].cliente, 'TTUS - HUACHIPA, (SECOS)');
assert.equal((await pg.query("select count(distinct fo_real)::int n from drive_viajes")).rows[0].n, 2, 'viajes solo de los FO activos');
console.log('  ✔ Drive: fase→FO (L400), canal físico/cono (DINAMICA), CSV con comillas');
// refresco automático: no vuelve a bajar antes de 2 min
const h0 = hits; await API.getFOs(); assert.equal(hits, h0); console.log('  ✔ getFOs no re-descarga dentro de la ventana de 2 min');
// corregir el picking de E4 (llega la fase con 5,6) -> se reasigna sola
await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real) values ('4000005599','5','C',1,1),('4000005599','6','C',1,1)");
const a = await API.adminAsignarEntregas(t); assert.equal((await fo('E4')).fase, '4000005599'); console.log('  ✔ ' + a.msg.split('\n')[0]);
// L400 guarda los canales de TODAS las fases: una fase que ya no está en DINAMICA (CERRADO) conserva su canal
await API.adminSyncDrive(t);
assert.equal((await pg.query("select canal_sistema from drive_fases where fase='4000005489'")).rows[0].canal_sistema, 'CNL-OUT-98');
const card = (await API.getFOs()).find(c => c.fase === '4000005489'); assert.ok(card, 'la fase aparece por su picking'); assert.equal(card.sis, 'CNL-OUT-98');
console.log('  ✔ fase fuera de DINAMICA: el canal sale de L400');
// si el Drive falla no rompe y no borra
globalThis.fetch = async () => ({ ok: false, status: 500, text: async () => '' });
await assert.rejects(() => API.adminSyncDrive(t), /500/); assert.equal((await pg.query('select count(*)::int n from dinamica_drive')).rows[0].n, 2);
console.log('  ✔ Drive caído: error claro y no se borra lo guardado\n\nDRIVE OK');
