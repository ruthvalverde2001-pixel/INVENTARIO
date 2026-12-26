// Prueba de cuentas, roles y sesiones.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const { API: A, setDB, verificar } = await import('../supabase/functions/api/core.js');
const pg = new PGlite();
for (const f of ['20260101000000_schema.sql', '20260102000000_config.sql', '20260103000000_cuentas.sql', '20260104000000_clave_cifrada.sql', '20260105000000_diferencias.sql', '20260106000000_incidentes.sql', '20260107000000_incidentes_columnas.sql', '20260108000000_drive_fases.sql', '20260109000000_cache_y_espacio.sql']) await pg.exec(readFileSync(new URL('../supabase/migrations/' + f, import.meta.url), 'utf8'));
const wrap = c => ({ q: async (t, p = []) => (await c.query(t, p)).rows, tx: fn => c.transaction(tx => fn(wrap(tx))) });
setDB(wrap(pg));
const ok = m => console.log('  ✔ ' + m);

assert.deepEqual(await A.authEstado(), { hayCuentas: false });
await assert.rejects(() => A.authCrearPrimera('ab', 'X', 'secreto1'), /usuario/);
await assert.rejects(() => A.authCrearPrimera('ruth', 'Ruth', '123'), /6 caracteres/);
const R = await A.authCrearPrimera('Ruth', 'Ruth Valverde', 'secreto1'); assert.ok(R.ok); assert.equal(R.yo.rol, 'admin'); assert.equal(R.yo.usuario, 'ruth');
assert.deepEqual(await A.authEstado(), { hayCuentas: true });
await assert.rejects(() => A.authCrearPrimera('otra', 'Otra', 'secreto1'), /Ya existe/); ok('la primera cuenta es la administradora y nadie más puede crearse sola');
assert.equal((await A.authLogin('ruth', 'mala')).ok, false); assert.equal((await A.authLogin('nadie', 'x')).ok, false); assert.ok((await A.authLogin('RUTH', 'secreto1')).ok); ok('login correcto / incorrecto (usuario sin distinguir mayúsculas)');
const hashes = (await pg.query('select clave_hash, salt from cuentas')).rows[0]; assert.ok(hashes.clave_hash.length === 64 && !JSON.stringify(hashes).includes('secreto1')); ok('la contraseña se guarda cifrada');

const t = R.token;
assert.equal((await A.cuentasGuardar(t, { usuario: '12345678', nombre: 'kiara lopez', rol: 'validador', clave: 'clave123' })).msg, 'Cuenta creada.');
assert.equal((await A.cuentasGuardar(t, { usuario: 'asis1', nombre: 'Marta', rol: 'asistente', clave: 'clave456', cargo: 'Asistente' })).msg, 'Cuenta creada.');
const lote = await A.cuentasLote(t, [{ usuario: '87654321', nombre: 'juan perez', clave: 'abc12345' }, { usuario: '1', nombre: 'x', clave: 'abc12345' }]); assert.equal(lote.ok, 1); assert.equal(lote.errores.length, 1); ok('crear cuenta, asistente y lista (con error reportado)');
assert.deepEqual(await A.getValidadores(), ['JUAN PEREZ', 'KIARA LOPEZ']); ok('getValidadores sale de las cuentas con rol validador');

const V = await A.authLogin('12345678', 'clave123'), S = await A.authLogin('asis1', 'clave456'); assert.ok(V.ok && S.ok);
await assert.rejects(() => A.cuentasListar(V.token), /permiso/); await assert.rejects(() => A.adminFases(V.token), /permiso/); ok('el validador no entra a funciones de administración');
await A.adminFases(S.token); await assert.rejects(() => A.cuentasListar(S.token), /administradora/); await assert.rejects(() => A.cuentasEliminar(S.token, 'ruth'), /administradora/); ok('el asistente administra pero no gestiona personas');
assert.equal((await A.adminLogin('12345678', 'clave123')).ok, false); assert.ok((await A.adminLogin('asis1', 'clave456')).ok); ok('acceso administrador de la app: asistente sí, validador no');
await assert.rejects(() => verificar('x.y'), /Sesión/); await assert.rejects(() => verificar(R.token.slice(0, -2) + 'aa'), /Sesión/); ok('token falso o alterado rechazado');

await assert.rejects(() => A.cuentasGuardar(t, { usuario: 'ruth', nombre: 'Ruth', rol: 'asistente' }), /administradora|rol/); await assert.rejects(() => A.cuentasEliminar(t, 'ruth'), /propia/);
await A.cuentasGuardar(t, { usuario: '12345678', nombre: 'Kiara', rol: 'validador', activo: false });
assert.equal((await A.authLogin('12345678', 'clave123')).ok, false); await assert.rejects(() => A.authYo(V.token), /no está activa/); ok('desactivar bloquea el ingreso y la sesión abierta');
await A.cuentasGuardar(t, { usuario: 'asis1', nombre: 'Marta', rol: 'asistente', clave: 'nueva9999' }); assert.ok((await A.authLogin('asis1', 'nueva9999')).ok); assert.equal((await A.authLogin('asis1', 'clave456')).ok, false); ok('la administradora cambia la contraseña de otra persona');
assert.equal((await A.cuentasListar(t)).find(c => c.usuario === 'asis1').clave, 'nueva9999'); assert.equal((await A.cuentasListar(t)).find(c => c.usuario === 'ruth').clave, 'secreto1'); ok('la administradora ve las contraseñas que asignó (guardadas cifradas)');
assert.ok(!(await pg.query('select clave_cifrada from cuentas')).rows.some(r => String(r.clave_cifrada).includes('secreto1'))); assert.equal(A.cambiarMiClave, undefined); ok('nadie puede cambiar su propia contraseña (la función ya no existe)');
await A.cuentasEliminar(t, '87654321'); assert.equal((await A.cuentasListar(t)).length, 3); ok('eliminar cuenta');
await A.platConfigSet(t, { DRIVE_CSV_L400: 'https://x.test/a.csv' }); assert.equal((await A.platConfigGet(t)).DRIVE_CSV_L400, 'https://x.test/a.csv'); await assert.rejects(() => A.platConfigSet(t, { DRIVE_CSV_L400: 'ftp://x' }), /https/); ok('enlaces del Drive guardados en la base');
console.log('\nAUTH OK');
