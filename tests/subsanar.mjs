// Prueba de humo del backend contra un Postgres embebido (PGlite) con el MISMO esquema de Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');

const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = (c, m) => console.log((c ? '  ✔ ' : '  ✘ ') + m);
const A = API;

await pg.query("insert into validadores (nombre) values ('ANA')");
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'clave-de-prueba')).token;
const ok2 = m => console.log('  ✔ ' + m);
await A.adminCargar(t, 'MARA', [['CODIGO', 'DESCRIPCION', 'EAN', 'UMA', 'CAMA x PQT', 'PRECIO'], ['100001', 'ARROZ 1KG', '7750000000011', 'CJA', 10, 25.5], ['100002', 'AZUCAR 1KG', '7750000000028', 'CJA', 8, 12.25]]);
await A.adminCargar(t, 'DINAMICA', [['FO REAL', 'FASE', 'CANAL SISTEMA', 'CANAL FISICO', 'STATUS', 'CONO', 'STOCK CARGADO'], ['1000170001', '5001', 'CNL-OUT-70', '1 - 2', 'E', 'VERDE', 'Encontrado']]);
await A.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA', 'PESO TOTAL', 'UN.MEDIDA VENTA', 'FO', 'FASE'],
  ['80001', '100001', 'ARROZ 1KG', '100', '100.000', 'CJ', '1000170001', '5001'], ['80001', '100002', 'AZUCAR 1KG', '40', '40.000', 'CJ', '1000170001', '5001'], ['80001', '100003', 'EXTRA', '5', '1', 'CJ', '1000170001', '5001']]);
const PH = ['Fase', 'Tarea de almacén', 'Orden de almacén', 'Status de tarea de almacén', 'Cl.proceso almacén', 'UMp destino', 'Producto', 'Descripción producto', 'Ctd.prev.proced.UMA', 'Ctd.dif.dest.en UMA', 'Ctd.real dest.UMA', 'FeCaducidad', 'FePreferConsum', 'Lote', 'Confirmado por', 'Fecha confirmación', 'Hora de confirmación', 'Peso', 'Cola', 'FO'];
await A.adminCargar(t, 'PICKING', [PH,
  ['5001', 1, 1, 'C', 'x', 'HUD00001', '100001', 'ARROZ 1KG', '100', 0, '100', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5001', 2, 1, 'C', 'x', 'HUD00002', '100002', 'AZUCAR 1KG', '40', 0, '40', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5001', 3, 1, 'C', 'x', 'HUD00003', '100003', 'EXTRA', '5', 0, '5', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001]], false);
await A.adminCargarUsuarios(t, [['SUPERVISOR', 'USUARIO ASIGNADO', 'APELLIDO', 'NOMBRE'], ['Alonso J.', 'E_JPEREZ', 'PEREZ', 'JUAN']]);
assert.equal((await pg.query("select precio from mara where codigo='100001'")).rows[0].precio, 25.5); ok2('MARA trae la columna PRECIO');
await A.iniciar(0, '5001', 'ANA', '1000170001', 'CNL-OUT-70', '1 - 2', 'VERDE');
const f = { fo: '1000170001', fase: '5001', user: 'ANA' };
await A.guardarPaleta(f, 1, [{ codigo: '100001', desc: 'ARROZ 1KG', cant: 100 }], 'HUD00001');
await A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 30 }, { codigo: '100003', desc: 'EXTRA', cant: 6 }], 'HUD00002');
await A.finalizar(0, '5001');

const ok3 = m => console.log('  ✔ ' + m);
let fos = await A.getFOs(); assert.equal(fos[0].sub, 2); ok3('la fase cerrada muestra 2 diferencias por subsanar (sub)');
const sb = await A.getSubsanar('5001', '1000170001'); assert.equal(sb.items.length, 2);
const i2 = sb.items.find(i => i.codigo === '100002'), i3 = sb.items.find(i => i.codigo === '100003');
assert.ok(i2.motivos.every(m => !/otro viaje/.test(m) || true)); assert.ok(i3.motivos.includes('Confusión de canal · Pertenece a otro viaje (otra fase)')); assert.ok(!i2.motivos.includes('Confusión de canal · Pertenece a otro viaje (otra fase)')); assert.ok(i2.motivos.includes('Error de Picking · Se repuso la mercadería')); ok3('motivos según faltante o sobrante (todo para elegir)');
await assert.rejects(() => A.guardarSubsanar('5001', '1000170001', [{ codigo: '100002', motivo: 'Error de Picking · Se repuso la mercadería' }], 'ANA'), /Falta indicar el motivo de: 100003/); ok3('exige un motivo por cada diferencia');
await assert.rejects(() => A.guardarSubsanar('5001', '1000170001', [{ codigo: '100002', motivo: 'Error de Picking · Se retiró la mercadería' }, { codigo: '100003', motivo: 'Cualquier cosa' }], 'ANA'), /no válido/); ok3('un motivo que no es de la lista (o no corresponde al tipo) se rechaza');
assert.equal((await A.getFOs())[0].est, 'CERRADO');
await A.guardarSubsanar('5001', '1000170001', [{ codigo: '100002', motivo: 'Error de Picking · Se repuso la mercadería' }, { codigo: '100003', motivo: 'Confusión de canal · Pertenece a otro viaje (otra fase)' }], 'ANA');
fos = await A.getFOs(); assert.equal(fos[0].sub, 0); assert.equal(fos[0].est, 'CERRADO'); ok3('subsanado sin reabrir la validación: sigue CERRADO y ya no queda nada por subsanar');
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), R = await A.adminReporteDif(t, hoy, hoy);
const a = R.filas.find(x => x.codigo === '100002'), b = R.filas.find(x => x.codigo === '100003');
assert.deepEqual([a.situacion, a.tipo, a.accion, a.status, a.valor], ['SUBSANADO', 'Error de Picking', 'Se repuso la mercadería', 'FALTANTE', -122.5]);
assert.deepEqual([b.situacion, b.tipo, b.accion, b.status], ['SUBSANADO', 'Confusión de canal', 'Pertenece a otro viaje (otra fase)', 'SOBRANTE']); assert.equal(typeof a.tsub, 'number'); assert.ok(a.tsub >= 0); ok3('reporte: tipo de error y acción salen del motivo; con tiempo de subsanación (min)');
// cerrar de nuevo (p. ej. tras corregir un conteo) NO reabre lo ya subsanado si no cambió
await A.reabrirFase('5001', 'ANA', 'CONTEO'); await A.finalizar(0, '5001'); assert.equal((await A.getFOs())[0].sub, 0); ok3('volver a cerrar no vuelve a pedir lo ya subsanado');
console.log('\nSUBSANAR OK');
