// Subsanar un faltante de paleta que otro validador registró como sobrante en su viaje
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
await A.iniciar(0, '5002', 'ANA', '1000170002', 'CNL-OUT-71', '3 - 4', 'VERDE');
const fA = { fo: '1000170001', fase: '5001', user: 'ANA', sis: 'CNL-OUT-70', fis: '1 - 2' }, fB = { fo: '1000170002', fase: '5002', user: 'ANA', sis: 'CNL-OUT-71', fis: '3 - 4' };
await A.guardarPaleta(fB, 1, [{ codigo: '100003', desc: 'FIDEOS', cant: 20 }], 'HUB00001');
await A.guardarPaleta(fB, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 40 }], 'HUD00002');      // la paleta de la FO A quedó en el canal de la FO B
await A.guardarPaleta(fA, 1, [{ codigo: '100001', desc: 'ARROZ', cant: 100 }], 'HUD00001');
await A.finalizar(0, '5001');
let sb = await A.getSubsanar('5001', '1000170001'); const it = sb.items.find(i => i.codigo === '100002');
assert.equal(it.status, 'FALTANTE'); assert.equal(it.hallados.length, 1); const h = it.hallados[0];
assert.deepEqual([h.fo, h.fase, h.cant, h.hu], ['1000170002', '5002', 40, 'HUD00002']); assert.ok(h.completa); assert.ok(sb.canales.length >= 0);
ok('el faltante de paleta se cruza con lo que otro validador registró en su viaje (por HU y contenido)');
await A.guardarPaleta({ ...fA, motivo: 'Subsanación (corrección de paletas)' }, 2, [{ codigo: '100002', desc: 'AZUCAR', cant: 40 }], 'HUD00002');
sb = await A.getSubsanar('5001', '1000170001'); assert.equal(sb.items[0].ahora, 0); ok('agregar la paleta encontrada cuadra el código');
await A.guardarFichaSub('5001', '1000170001', '100002', { area: 'Picking', tipo: 'Error de Extracción', reportado: 'Supervisor', accion: 'Se repuso la mercadería', donde: 'CNL-OUT-71 (fase 5002)' }, 'ANA');
await A.guardarSubsanar('5001', '1000170001', [], 'ANA');
assert.equal((await A.getSubsanado('5001', '1000170001')).items[0].donde, 'CNL-OUT-71 (fase 5002)');
const hoy = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), R = await A.adminReporteDif(t, hoy, hoy), x = R.filas.find(r => r.codigo === '100002');
assert.match(x.hecho, /Paleta 2: 0 → 40 \(agregada\)/); assert.match(x.hecho, /Encontrada en: CNL-OUT-71/); ok('el reporte dice qué paleta se agregó y dónde se encontró');
console.log('\nHALLADOS OK');
