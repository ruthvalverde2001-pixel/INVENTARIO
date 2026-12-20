-- Cuentas de la plataforma (la primera que se crea es la administradora)
create table if not exists cuentas (
  usuario text primary key,
  nombre text not null,
  cargo text default '',
  rol text not null check (rol in ('admin','asistente','validador')),
  salt text not null, clave_hash text not null,
  activo boolean not null default true,
  creado text
);
alter table cuentas enable row level security;
