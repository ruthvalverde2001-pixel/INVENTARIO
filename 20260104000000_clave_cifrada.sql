-- Para que la administradora pueda consultar las contraseñas que asignó (cifradas con la clave del servidor)
alter table cuentas add column if not exists clave_cifrada text;
