// Prueba de humo del backend contra un Postgres embebido (PGlite) con el MISMO esquema de Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');

const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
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
const dv = await A.getDifViaje('5001', '1000170001'); const por = Object.fromEntries(dv.items.map(i => [i.codigo, i.status + ':' + i.dif]));
assert.deepEqual(por, { '100002': 'FALTANTE:-10', '100003': 'SOBRANTE:1' }); assert.ok(dv.listas.tipoError.includes('Error de Picking')); ok2('getDifViaje: faltante y sobrante del viaje cerrado + listas');
await A.guardarDifViaje('5001', '1000170001', [{ codigo: '100002', tipo: 'Error de Validación', detalle: 'se contó mal' }], 'ANA');
assert.equal((await A.getDifViaje('5001', '1000170001')).items.find(i => i.codigo === '100002').tipo, 'Error de Validación'); ok2('el validador guarda el tipo de error');
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const R = await A.adminReporteDif(t, hoy, hoy);
const rf = R.filas.find(x => x.codigo === '100002'), rs = R.filas.find(x => x.codigo === '100003');
assert.ok(rf && rs, JSON.stringify(R.filas)); assert.equal(rf.status, 'FALTANTE'); assert.equal(rf.cant, 10); assert.equal(rf.valor, -122.5); assert.equal(rf.abs, 122.5); assert.equal(rf.uma, 'CJA');
assert.equal(rf.tipo, 'Error de Validación'); assert.equal(rf.auditor, 'ANA'); assert.equal(rf.supervisor, 'Alonso J.'); assert.match(rf.colaborador, /JUAN PEREZ/); assert.match(rf.semana, /^SEMANA \d+$/); assert.ok(MES(rf.mes));
assert.equal(rs.valor, 0); assert.equal(rs.tipo, 'Error de Picking'); ok2('reporte: valorizado (-10 × 12.25), supervisor, colaborador, mes/semana, tipo');
await A.adminDifGuardar(t, '5001', '1000170001', '100002', { reportado: 'Analista', accion: 'Se repuso la mercadería', area: 'Modulado', tipo_error: 'Error de Picking' });
const R2 = await A.adminReporteDif(t, hoy, hoy), r2 = R2.filas.find(x => x.codigo === '100002'); assert.deepEqual([r2.reportado, r2.accion, r2.area, r2.tipo], ['Analista', 'Se repuso la mercadería', 'Modulado', 'Error de Picking']); ok2('asistente completa reportado / acción / área');
await A.difListasSet(t, { LISTA_ACCION: 'Una\nDos' }); assert.deepEqual((await A.getListasDif()).accion, ['Una', 'Dos']); ok2('listas editables');
// --- el viaje se SUBSANA (se encuentra la mercadería) y queda cuadrado: el error debe seguir en el reporte ---
await A.reabrirFase('5001', 'ANA', 'REAL');
await A.guardarPaleta(f, 3, [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 10 }], 'HUD00004');
await A.finalizar(0, '5001');
const R3 = await A.adminReporteDif(t, hoy, hoy), s2 = R3.filas.find(x => x.codigo === '100002'), s3 = R3.filas.find(x => x.codigo === '100003');
assert.ok(s2, 'el faltante subsanado sigue en el reporte'); assert.equal(s2.situacion, 'SUBSANADO'); assert.equal(s2.status, 'FALTANTE'); assert.equal(s2.cant, 10); assert.equal(s2.valor, -122.5);
assert.match(s2.colaborador, /JUAN PEREZ/, 'atribuido por el picking del código'); assert.equal(s2.accion, 'Se repuso la mercadería'); assert.equal(s3.situacion, 'PENDIENTE');
assert.equal((await A.getDifViaje('5001', '1000170001')).items.find(i => i.codigo === '100002').situacion, 'SUBSANADO'); ok2('subsanado: el viaje queda cuadrado pero el incidente se conserva (SUBSANADO) con su valor y responsable');
// --- ME EQUIVOQUÉ AL CONTAR: reabro por error de conteo, corrijo y cierro: esa diferencia NO es un error real ---
await A.reabrirFase('5001', 'ANA', 'CONTEO');
await A.guardarPaleta({ ...f, user: 'ANA', motivo: 'Me equivoqué al contar' }, 2, [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 30 }, { codigo: '100003', desc: 'EXTRA', cant: 5 }], 'HUD00002');
await A.finalizar(0, '5001');
const R4 = await A.adminReporteDif(t, hoy, hoy); assert.equal(R4.filas.some(x => x.codigo === '100003'), false, 'error de conteo no figura'); assert.ok(R4.filas.some(x => x.codigo === '100002'), 'la diferencia real sigue');
assert.equal((await pg.query("select situacion from incidentes where codigo='100003'")).rows[0].situacion, 'DESCARTADO'); ok2('reapertura por error de conteo: la diferencia se descarta sola (no es error)');
await A.adminIncidenteDescartar(t, '5001', '100002'); assert.equal((await A.adminReporteDif(t, hoy, hoy)).filas.length, 0); ok2('descartar a mano un incidente que no era error');
await A.authLogin('x', 'y').catch(() => 0);
await A.cuentasGuardar(t, { usuario: 'val', nombre: 'Val', rol: 'validador', clave: 'clave123' }); const tv = (await A.authLogin('val', 'clave123')).token;
await assert.rejects(() => A.adminReporteDif(tv, hoy, hoy), /permiso/i); await assert.rejects(() => A.adminDifGuardar(tv, '5001', 'x', '1', {}), /permiso/i); await assert.rejects(() => A.difListasSet(tv, {}), /administr/i); ok2('el validador no accede al reporte');
const e0 = await A.adminReporteDif(t, '2020-01-01', '2020-01-02'); assert.equal(e0.filas.length, 0); ok2('rango sin viajes: vacío con aviso');
console.log('\nDIF OK');
function MES(m) { return ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'].includes(m); }
