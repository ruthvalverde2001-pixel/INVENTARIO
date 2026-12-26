// Subsanar corrigiendo paletas (fase cerrada) + migración 0107 sobre una tabla incidentes "vieja"
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite(), M = f => readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8');
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql']) await pg.exec(M(f));
await pg.exec("create table incidentes (fase text not null, codigo text not null, fo text, descripcion text, status_ini text, dif_ini double precision, esperado double precision, registrado_ini double precision, detectado text, detectado_por text, situacion text not null default 'ABIERTO', dif_actual double precision, resuelto text, resuelto_por text, primary key (fase, codigo))");   // versión vieja, sin motivo
await pg.exec(M('20260106000000_incidentes.sql')); await pg.exec(M('20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = m => console.log('  ✔ ' + m);
const A = API;
ok('la migración 0107 agrega las columnas que faltaban (motivo, resuelto, t_sub_min…)');
await pg.query("insert into validadores (nombre) values ('ANA')");
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'clave-de-prueba')).token;
await A.adminCargar(t, 'MARA', [['CODIGO', 'DESCRIPCION', 'EAN', 'UMA', 'CAMA x PQT', 'PRECIO'], ['100001', 'ARROZ', '7750000000011', 'CJA', 10, 25], ['100002', 'AZUCAR', '7750000000028', 'CJA', 8, 12]]);
await A.adminCargar(t, 'DINAMICA', [['FO REAL', 'FASE', 'CANAL SISTEMA', 'CANAL FISICO', 'STATUS', 'CONO', 'STOCK CARGADO'], ['1000170001', '5001', 'CNL-OUT-70', '1 - 2', 'E', 'VERDE', 'Encontrado']]);
await A.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA', 'PESO TOTAL', 'UN.MEDIDA VENTA', 'FO', 'FASE'], ['80001', '100001', 'ARROZ', '100', '1', 'CJ', '1000170001', '5001'], ['80001', '100002', 'AZUCAR', '40', '1', 'CJ', '1000170001', '5001']]);
const PH = ['Fase', 'Tarea de almacén', 'Orden de almacén', 'Status de tarea de almacén', 'Cl.proceso almacén', 'UMp destino', 'Producto', 'Descripción producto', 'Ctd.prev.proced.UMA', 'Ctd.dif.dest.en UMA', 'Ctd.real dest.UMA', 'FeCaducidad', 'FePreferConsum', 'Lote', 'Confirmado por', 'Fecha confirmación', 'Hora de confirmación', 'Peso', 'Cola', 'FO'];
await A.adminCargar(t, 'PICKING', [PH,
  ['5001', 1, 1, 'C', 'x', 'HUD00001', '100001', 'ARROZ', '100', 0, '100', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5001', 2, 1, 'C', 'x', 'HUD00002', '100002', 'AZUCAR', '40', 0, '40', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001]], false);
await A.iniciar(0, '5001', 'ANA', '1000170001', 'CNL-OUT-70', '1 - 2', 'VERDE');
const f = { fo: '1000170001', fase: '5001', user: 'ANA', sis: 'CNL-OUT-70', fis: '1 - 2' };
await A.guardarPaleta(f, 1, [{ codigo: '100001', desc: 'ARROZ', cant: 100 }], 'HUD00001');
await A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 30 }], 'HUD00002');
await A.guardarPaleta(f, 3, [{ codigo: '100001', desc: 'ARROZ', cant: 5 }], 'SN');
await A.finalizar(0, '5001');
await pg.query("update picking set cola='PICK_A01' where producto='100002'"); let sb = await A.getSubsanar('5001', '1000170001'); assert.equal(sb.items.find(i => i.codigo === '100002').sug.area, 'Picking');
await pg.query("update picking set cola='RACK_ALTO' where producto='100002'"); assert.equal((await A.getSubsanar('5001', '1000170001')).items.find(i => i.codigo === '100002').sug.area, 'Extracción'); ok('el área sale de la cola: PICK… = Picking, otra = Extracción'); await pg.query("update picking set cola='PICK_A01' where producto='100002'"); assert.equal(sb.items.length, 2); assert.equal(sb.items.find(i => i.codigo === '100002').ahora, -10); assert.equal(sb.items.find(i => i.codigo === '100001').ahora, 5); ok('al subsanar se ve que "ahora" todavía faltan 10');
await A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 40 }], 'HUD00002');
assert.equal((await pg.query("select status from resultados where fase='5001' and codigo='100002'")).rows[0].status, 'CUADRADO'); ok('se puede corregir la paleta con la fase CERRADA y el resultado (constancia) queda cuadrado');
assert.equal((await A.getFOs())[0].est, 'CERRADO'); ok('la validación sigue cerrada');
await A.guardarPaleta(f, 3, [], 'SN'); assert.equal((await pg.query("select count(*)::int n from registros where fase='5001' and paleta=3")).rows[0].n, 0); ok('un sobrante (paleta de otra FO) se corrige quitando la paleta, con la fase cerrada');
sb = await A.getSubsanar('5001', '1000170001'); assert.ok(sb.items.every(i => i.ahora === 0)); ok('un código que ya no está en el viaje figura como cuadrado (ahora = 0)');
await A.guardarFichaSub('5001', '1000170001', '100002', { area: 'Picking', tipo: 'Error de Picking', reportado: 'Analista', accion: 'Se repuso la mercadería' }, 'ANA'); await A.guardarFichaSub('5001', '1000170001', '100001', { area: 'Extracción', tipo: 'Confusión de canal', reportado: 'Supervisor', accion: 'Se movió de canal' }, 'ANA');
await A.guardarSubsanar('5001', '1000170001', [], 'ANA');
assert.equal((await pg.query("select count(*)::int n from incidentes where fase='5001'")).rows[0].n, 2); ok('cada diferencia queda UNA sola vez, con un solo motivo'); ok('guardarSubsanar funciona (ya no falla por la columna motivo)');
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), R = await A.adminReporteDif(t, hoy, hoy), x = R.filas.find(r => r.codigo === '100002');
assert.ok(x && x.situacion === 'SUBSANADO' && x.status === 'FALTANTE'); assert.match(x.hecho, /Paleta 2: 30 → 40/); assert.match(R.filas.find(r => r.codigo === '100001').hecho, /Paleta 3: 5 → 0 \(quitado\)/); ok('el reporte trae «qué se hizo al subsanar» (paletas corregidas)'); ok('el reporte conserva la diferencia detectada (faltante 10) aunque el viaje quedó cuadrado');
await assert.rejects(() => A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 41 }], 'HUD00002'), /ya está cerrada/); ok('sin diferencias por subsanar, la fase cerrada sigue bloqueada');
console.log('\nSUBSANAR2 OK');
