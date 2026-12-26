// Trazabilidad: HU de otro viaje, paletas sin HU, HU que no cortaron tarea
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = m => console.log('  ✔ ' + m);
const A = API;
await pg.query("insert into validadores (nombre) values ('ANA')");
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'clave-de-prueba')).token;
await A.adminCargar(t, 'MARA', [['CODIGO', 'DESCRIPCION', 'EAN', 'UMA', 'CAMA x PQT', 'PRECIO'], ['100001', 'ARROZ', '7750000000011', 'CJA', 10, 25], ['100002', 'AZUCAR', '7750000000028', 'CJA', 8, 12], ['100003', 'FIDEOS', '7750000000035', 'CJA', 8, 10]]);
await A.adminCargar(t, 'DINAMICA', [['FO REAL', 'FASE', 'CANAL SISTEMA', 'CANAL FISICO', 'STATUS', 'CONO', 'STOCK CARGADO'], ['1000170001', '5001', 'CNL-OUT-70', '1 - 2', 'E', 'VERDE', 'Encontrado'], ['1000170002', '5002', 'CNL-OUT-71', '3 - 4', 'E', 'VERDE', 'Encontrado']]);
await A.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA', 'PESO TOTAL', 'UN.MEDIDA VENTA', 'FO', 'FASE'],
  ['80001', '100001', 'ARROZ', '100', '1', 'CJ', '1000170001', '5001'], ['80001', '100002', 'AZUCAR', '40', '1', 'CJ', '1000170001', '5001'],
  ['80002', '100003', 'FIDEOS', '20', '1', 'CJ', '1000170002', '5002']]);
const PH = ['Fase', 'Tarea de almacén', 'Orden de almacén', 'Status de tarea de almacén', 'Cl.proceso almacén', 'UMp destino', 'Producto', 'Descripción producto', 'Ctd.prev.proced.UMA', 'Ctd.dif.dest.en UMA', 'Ctd.real dest.UMA', 'FeCaducidad', 'FePreferConsum', 'Lote', 'Confirmado por', 'Fecha confirmación', 'Hora de confirmación', 'Peso', 'Cola', 'FO'];
await A.adminCargar(t, 'PICKING', [PH,
  ['5001', 1, 1, 'C', 'x', 'HUD00001', '100001', 'ARROZ', '100', 0, '100', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5001', 2, 1, 'C', 'x', 'HUD00002', '100002', 'AZUCAR', '40', 0, '40', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5002', 3, 1, 'C', 'x', 'HUB00001', '100003', 'FIDEOS', '20', 0, '20', '', '', '', 'E_MLOPEZ', 45000, 0.5, 0, '', 1000170002]], false);
await A.adminCargarUsuarios(t, [['SUPERVISOR', 'USUARIO ASIGNADO', 'APELLIDO', 'NOMBRE'], ['Alonso J.', 'E_JPEREZ', 'PEREZ', 'JUAN'], ['Beto R.', 'E_MLOPEZ', 'LOPEZ', 'MARIA']]);
await A.iniciar(0, '5001', 'ANA', '1000170001', 'CNL-OUT-70', '1 - 2', 'VERDE');
const f = { fo: '1000170001', fase: '5001', user: 'ANA' };
await A.guardarPaleta(f, 1, [{ codigo: '100001', desc: 'ARROZ', cant: 100 }], 'HUD00001');
await A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 20 }], 'SN');
await A.guardarPaleta(f, 3, [{ codigo: '100002', desc: 'AZUCAR', cant: 20 }], 'SN');
await A.guardarPaleta(f, 4, [{ codigo: '100003', desc: 'FIDEOS', cant: 20 }], 'HUB00001');
const cr = await A.adminCruceHU(t, '1000170001');
const p4 = cr.paletas.find(p => p.pal === 4);
assert.ok(p4.otro && p4.otro.fo === '1000170002' && /OTRO VIAJE/.test(p4.caso)); assert.ok(!/FANTASMA/.test(p4.caso)); assert.equal(p4.otro.user, 'E_MLOPEZ'); ok('el HU que no es de la FO pero sí de otra FO se reconoce como HU DE OTRO VIAJE');
await A.finalizar(0, '5001');
const sb = await A.getSubsanar('5001', '1000170001'), s3 = sb.items.find(i => i.codigo === '100003');
assert.ok(s3 && /pertenece a la FO 1000170002/.test(s3.pista)); assert.deepEqual([s3.sug.tipo, s3.sug.accion], ['Confusión de canal', 'Se movió de canal']); ok('subsanar sugiere "Confusión de canal · Se movió de canal" con la pista del HU');
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10);
const R = await A.adminTrazabilidad(t, hoy, hoy);
const juan = R.resumen.find(r => r.picador === 'JUAN PEREZ'), maria = R.resumen.find(r => r.picador === 'MARIA LOPEZ');
assert.ok(juan, JSON.stringify(R.resumen)); assert.equal(juan.sinHu, 2); assert.equal(juan.noCorto, 1); assert.equal(juan.puntos, 3 * 2 + 2 * 1); ok('JUAN: 2 paletas sin HU (3 pts c/u) + 1 HU en 2 paletas (2 pts) = 8 puntos');
assert.equal(maria.otroViaje, 1); assert.equal(maria.puntos, 2); ok('MARIA: 1 paleta de su HU quedó en otro viaje = 2 puntos');
assert.equal(R.resumen[0].picador, 'JUAN PEREZ'); ok('el resumen va ordenado de mayor a menor castigo');
await A.difListasSet(t, { PESOS: { PESO_SIN_HU: 5 } }); const R2 = await A.adminTrazabilidad(t, hoy, hoy); assert.equal(R2.resumen.find(r => r.picador === 'JUAN PEREZ').puntos, 5 * 2 + 2); assert.equal((await A.difListasGet(t)).PESOS.PESO_SIN_HU, 5); ok('los pesos se editan en Ajustes');
await assert.rejects(() => A.difListasSet(t, { PESOS: { PESO_SIN_HU: -1 } }), /mayor o igual a 0/);
await assert.rejects(() => A.adminTrazabilidad(t, '', ''), /fechas/); ok('valida las fechas');
console.log('\nTRAZA OK');
