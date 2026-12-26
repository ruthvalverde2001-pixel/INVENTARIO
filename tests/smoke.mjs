// Prueba de humo del backend contra un Postgres embebido (PGlite) con el MISMO esquema de Supabase.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');

const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = (c, m) => console.log((c ? '  ✔ ' : '  ✘ ') + m);
const A = API;

// ---- datos de referencia (cargados por la propia app) ----
await pg.query("insert into validadores (nombre) values ('ANA'),('LUIS')");
const T = await A.authCrearPrimera('ruthval', 'Ruth', 'clave-de-prueba'); assert.ok(T.ok, 'primera cuenta'); const t = T.token;
assert.equal((await A.adminLogin('RUTHVAL', 'mala')).ok, false); assert.ok((await A.adminLogin('RUTHVAL', 'clave-de-prueba')).ok);
await assert.rejects(() => A.adminFases('token.falso'), /Sesión/);
console.log(await A.adminCargar(t, 'MARA', [['CODIGO', 'DESCRIPCION', 'EAN', 'UMA', 'CAMA x PQT', 'CONVERSION PAL / PQT'], ['100001', 'ARROZ 1KG', '7750000000011', 'CJ', 10, 50], ['100002', 'AZUCAR 1KG', '7750000000028', 'CJ', 8, 40]]));
console.log(await A.adminCargar(t, 'DINAMICA', [['FO REAL', 'FASE', 'CANAL SISTEMA', 'CANAL FISICO', 'STATUS', 'CONO', 'STOCK CARGADO'], ['1000170001', '5001', 'CNL-OUT-70', '1 - 2', 'E', 'VERDE', 'Encontrado']]));
console.log(await A.adminCargar(t, 'STOCK', [['ENTREGA', 'MATERIAL', 'DENOMINACION', 'CANTIDAD ENTREGA', 'PESO TOTAL', 'UN.MEDIDA VENTA', 'FO', 'FASE', 'OTRA COL'],
  ['80001', '100001', 'ARROZ 1KG', '100', '100.000', 'CJ', '1000170001', '5001', 'x'], ['80001', '100002', 'AZUCAR 1KG', '40', '40.000', 'CJ', '1000170001', '5001', 'y']]));
const PH = ['Fase', 'Tarea de almacén', 'Orden de almacén', 'Status de tarea de almacén', 'Cl.proceso almacén', 'UMp destino', 'Producto', 'Descripción producto', 'Ctd.prev.proced.UMA', 'Ctd.dif.dest.en UMA', 'Ctd.real dest.UMA', 'FeCaducidad', 'FePreferConsum', 'Lote', 'Confirmado por', 'Fecha confirmación', 'Hora de confirmación', 'Peso de carga', 'Cola', 'FO'];
console.log(await A.adminCargar(t, 'PICKING', [PH,
  ['5001', 1, 1, 'C', 'x', 'HUD00001', '100001', 'ARROZ 1KG', '100', 0, '100', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001],
  ['5001', 2, 1, 'C', 'x', 'HUD00002', '100002', 'AZUCAR 1KG', '40', 0, '40', '', '', '', 'E_JPEREZ', 45000, 0.5, 0, '', 1000170001]], false));

// ---- operario ----
assert.deepEqual(await A.getValidadores(), ['ANA', 'LUIS']); ok(1, 'getValidadores');
assert.equal((await A.getMara()).length, 2); assert.equal((await A.buscarCodigo('s7750000000028')).codigo, '100002'); ok(1, 'MARA / buscarCodigo por EAN');
let fos = await A.getFOs(); assert.equal(fos.length, 1);
assert.equal(fos[0].fase, '5001'); assert.equal(fos[0].fo, '1000170001'); assert.equal(fos[0].est, 'PENDIENTE'); assert.equal(fos[0].pk, 'CONFIRMADA'); assert.equal(fos[0].cono, 'VERDE'); ok(1, 'getFOs: fase 5001 PENDIENTE, picking CONFIRMADA');
const ini = await A.iniciar(0, '5001', 'ANA', '1000170001', 'CNL-OUT-70', '1 - 2', 'VERDE'); assert.deepEqual(ini, { ok: true, pal: 1 });
assert.equal((await A.iniciar(0, '5001', 'LUIS', '1000170001', '', '', '')).ok, false); ok(1, 'iniciar + bloqueo de otro validador');
const f = { fase: '5001', fo: '1000170001', sis: 'CNL-OUT-70', fis: '1 - 2' };
let d = await A.guardarPaleta(f, 1, [{ codigo: '100001', desc: 'ARROZ 1KG', cant: 100 }], 'HUD00001');
assert.equal(d.vf.find(x => x.codigo === '100001').status, 'CUADRADO'); assert.equal(d.vf.find(x => x.codigo === '100002').status, 'PENDIENTE'); ok(1, 'guardarPaleta 1: 100001 CUADRADO, 100002 PENDIENTE');
d = await A.guardarPaleta(f, 2, [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 30 }], 'SN');
assert.equal(d.vf.find(x => x.codigo === '100002').status, 'FALTANTE'); ok(1, 'guardarPaleta 2: FALTANTE (30 de 40)');
d = await A.guardarPaleta({ ...f, user: 'ANA', motivo: 'Faltó registrar un código' }, 2, [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 40 }], 'SN');
assert.equal(d.vf.find(x => x.codigo === '100002').status, 'CUADRADO');
const aj = await A.adminAjustes(t, '1000170001'); assert.equal(aj.length, 1); assert.equal(aj[0].antes, 30); assert.equal(aj[0].desp, 40); assert.match(aj[0].pick, /E_JPEREZ/); ok(1, 'corrección de paleta deja registro en AJUSTES con usuario de picking');
await A.guardarComCod('5001', '1000170001', '100002', 'AZUCAR 1KG', 'comentario', 'ANA');
const cr = await A.getCruceHU('1000170001'); assert.equal(cr.resumen.hus, 2); assert.equal(cr.resumen.sn, 1); assert.equal(cr.paletas.find(p => p.pal === 2).huReal, 'HUD00002'); ok(1, 'getCruceHU: la paleta SN se identifica por contenido (HUD00002)');
assert.equal(await A.finalizar(0, '5001'), true);
await assert.rejects(() => A.guardarPaleta(f, 3, [{ codigo: '100001', desc: 'x', cant: 1 }], 'SN'), /cerrada/); ok(1, 'fase cerrada no admite paletas');
const fm = await A.finModulado('5001', 'ANA'); assert.ok(fm.ok);
fos = await A.getFOs(); assert.equal(fos[0].est, 'CERRADO'); assert.ok(fos[0].finMod); assert.ok(fos[0].tVal !== undefined); assert.equal(fos[0].pal, 2); assert.equal(fos[0].bul, 140); ok(1, 'finalizar + finModulado: CERRADO, 2 paletas, 140 bultos, tiempos');
assert.equal((await pg.query("select count(*)::int n from resultados where fase='5001'")).rows[0].n, 2); ok(1, 'RESULTADOS guardó la foto de la fase');

// ---- administrador ----
assert.equal((await A.adminFases(t)).length, 1);
assert.equal((await A.adminSetLimite(t, '1000170001', 3)).ok, true); assert.equal((await A.getFOs())[0].lim, 3);
assert.equal((await A.adminSetDespachador(t, '1000170001', 'PEDRO')).ok, true);
const T2 = await A.adminTeorico(t, '1000170001'); assert.equal(T2.tot, 3); ok(1, 'adminTeorico: 100/50 + 40/40 = 3 paletas');
const v = await A.adminViaje(t, '1000170001'); assert.equal(v.rows.length, 2); assert.equal(v.rows[0].estado, 'OK'); assert.equal(v.lim, 3);
const c = await A.adminConstancia(t, '1000170001'); assert.equal(c.info.despachador, 'PEDRO'); assert.equal(c.info.cerrada, true); assert.equal(c.info.val[0], 'ANA'); ok(1, 'adminViaje / adminConstancia');
const cc = await A.adminCruce(t, '1000170001', ''); assert.equal(cc.vf.length, 1);
const au = await A.adminAuditoria(t, ['1000170001']); assert.equal(au.hu.length, 1); assert.match(au.hu[0].obs, /SIN HU/); ok(1, 'adminAuditoria: marca la paleta SN en STATUS HU');
await A.adminCargar(t, 'MONITOR', [['A', 'B'], ['1', '2']]);
console.log(JSON.stringify(await A.adminCargarUsuarios(t, [['SUPERVISOR', 'USUARIO ASIGNADO', 'APELLIDO', 'NOMBRE'], ['Alonso J.', 'E_JPEREZ', 'PEREZ', 'JUAN']])));
const au2 = await A.adminAuditoria(t, ['1000170001']); assert.match(au2.hu[0].resp || '', /JUAN PEREZ/); ok(1, 'USUARIOS -> responsable JUAN PEREZ');
const E = await A.adminReabrir(t, '5001'); assert.ok(E.ok); assert.equal((await A.getFOs())[0].est, 'EN PROCESO');
const reg = await A.adminRegistros(t, '1000170001', '5001'); assert.equal(reg.lines.length, 2);
await A.adminGuardarPaleta(t, '1000170001', '5001', 2, 'HUD00002', [{ codigo: '100002', desc: 'AZUCAR 1KG', cant: 40 }]);
assert.ok((await A.adminCerrar(t, '5001')).ok); ok(1, 'adminReabrir / adminRegistros / adminGuardarPaleta / adminCerrar');
const bf = await A.adminBorrarFO(t, '1000170001'); assert.ok(bf.filas > 0); assert.equal((await pg.query('select count(*)::int n from registros')).rows[0].n, 0); ok(1, 'adminBorrarFO');
console.log('\nTODO OK');
