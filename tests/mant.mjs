// Cruce guardado para FO cerradas + limpieza de datos viejos + medidor de espacio
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API, setDB } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of readdirSync(new URL('../supabase/migrations/', import.meta.url)).sort()) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = m => console.log('  ✔ ' + m), A = API;
const t = (await A.authCrearPrimera('ruth', 'Ruth', 'clave-de-prueba')).token;
await pg.query("insert into estados (fase, fo, estado, f_y_h_fin) values ('5001','1000170001','CERRADO','01/01/2026 10:00:00'), ('5002','1000170002','CERRADO','24/12/2026 10:00:00'), ('5003','1000170003','EN PROCESO','')");
for (const [fa, fo] of [['5001', '1000170001'], ['5002', '1000170002'], ['5003', '1000170003']]) {
  await pg.query("insert into picking (fase, producto, status, ctd_prev, ctd_real, fo, hu) values ($1,'100001','C',10,10,$2,'HU'||$1)", [fa, fo]);
  await pg.query("insert into stock_entregas (entrega, material, fase, fo) values ('E'||$1,'100001',$1,$2)", [fa, fo]);
  await pg.query("insert into registros (fo, fase, paleta, codigo, cantidad, hu) values ($1,$2,1,'100001',10,'HU'||$2)", [fo, fa]);
}
const a = await A.adminAlmacenamiento(t); assert.ok(a.mb > 0 && a.limiteMB === 500 && a.tablas.length); assert.equal(a.pendiente.fasesSap, 1); assert.equal(a.pendiente.picking, 1); ok('medidor de espacio y lo que se limpiaría (solo la fase cerrada hace más de 90 días)');
const n1 = await pg.query("select count(*)::int n from cruce_cache"); assert.equal(n1.rows[0].n, 0);
const c1 = await A.adminCruceHU(t, '1000170002'); assert.equal((await pg.query("select count(*)::int n from cruce_cache where fo='1000170002'")).rows[0].n, 1); ok('el cruce de una FO cerrada se guarda');
await pg.query("update cruce_cache set datos = replace(datos, '\"sinPicking\":false', '\"sinPicking\":false,\"marca\":1') where fo='1000170002'");
assert.equal((await A.adminCruceHU(t, '1000170002')).marca, 1); ok('la segunda vez sale del caché (no se recalcula)');
await pg.query("insert into registros (fo, fase, paleta, codigo, cantidad, hu) values ('1000170002','5002',2,'100001',1,'SN')");
assert.equal((await A.adminCruceHU(t, '1000170002')).marca, undefined); ok('si cambian los registros se recalcula');
await A.adminCruceHU(t, '1000170003'); assert.equal((await pg.query("select count(*)::int n from cruce_cache where fo='1000170003'")).rows[0].n, 0); ok('una FO abierta no se guarda en caché');
const L = await A.adminLimpiar(t); assert.equal(L.picking, 1);
assert.equal((await pg.query("select count(*)::int n from picking where fase='5001'")).rows[0].n, 0); assert.equal((await pg.query("select count(*)::int n from picking")).rows[0].n, 2);
assert.equal((await pg.query("select count(*)::int n from registros where fase='5001'")).rows[0].n, 1); ok('la limpieza borra solo el picking/entregas viejos de fases cerradas y conserva los registros');
await A.almacenamientoSet(t, { RETENCION_SAP_DIAS: 1000, DB_LIMITE_MB: 1000 }); assert.equal((await A.adminAlmacenamiento(t)).limiteMB, 1000);
await assert.rejects(() => A.almacenamientoSet(t, { DB_LIMITE_MB: 0 }), /mayor que 0/); ok('los límites se editan y se validan');
console.log('\nMANT OK');
