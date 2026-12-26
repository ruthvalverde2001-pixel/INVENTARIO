-- INVENTARIO CANALES · esquema (equivale a las hojas del libro VALIDACION CANALES OUT)
-- Todas las tablas tienen RLS activado SIN políticas: nadie entra por la API REST pública (anon).
-- La app solo accede desde la Edge Function `api`, que se conecta con el rol de base de datos.

-- ===== Tablas de referencia (antes: hojas que se pegaban/actualizaban a mano) =====
create table validadores (ord bigserial primary key, nombre text not null);

create table mara (                      -- hoja MARA
  ord bigserial primary key,
  codigo text not null, descripcion text, ean text, uma text,
  cama_x_pqt double precision, pal_pqt double precision      -- "CAMA x PQT" y "CONVERSION PAL / PQT"
);
create index on mara (codigo);
create index on mara (ean);

create table dinamica_drive (            -- hoja DINAMICA DRIVE (el FO real puede venir solo en la 1ra fila del grupo)
  ord bigserial primary key,
  fo_real text, fase text, canal_sistema text, canal_fisico text, status text, cono text, stock_cargado text
);

create table drive_viajes (              -- hoja DRIVE (cliente, transportista, placa, rampa, cita)
  ord bigserial primary key,
  gestion text, fo_real text, cliente text, transportista text, placa text, rampa text, fecha_cita text, hora_cita text
);
create index on drive_viajes (fo_real);

create table picadores (usuario text primary key, nombre text, supervisor text);          -- hoja PICADORES

create table usuarios (                  -- hoja USUARIOS (colaboradores)
  ord bigserial primary key,
  supervisor text, usuario_asignado text, apellido text, nombre text, cargo text, grupo text
);

create table stock_entregas (            -- hoja STOCK ENTREGAS
  ord bigserial primary key,
  entrega text, material text, denominacion text,
  cantidad_entrega double precision, peso_total text, un_medida_venta text,
  fo text, fase text,
  extra jsonb not null default '{}'::jsonb   -- cualquier otra columna del archivo
);
create index on stock_entregas (fo);

create table picking (                   -- hoja PICKING (orden estándar de 20 columnas)
  ord bigserial primary key,
  fase text, tarea text, orden text, status text, clase_proceso text, hu text, producto text, descripcion text,
  ctd_prev double precision, ctd_dif double precision, ctd_real double precision,
  fe_caducidad text, fe_prefer_consum text, lote text, confirmado_por text, fecha_confirmacion text, hora_confirmacion text,
  peso text, cola text, fo text
);
create index on picking (fase);
create index on picking (fo);

create table hojas_apoyo (               -- MONITOR, DOCUMENTO, CRUCE FASE ENTREGA (se guardan tal cual, por encabezado)
  ord bigserial primary key, hoja text not null, datos jsonb not null
);
create index on hojas_apoyo (hoja);

-- ===== Tablas que escribe la app =====
create table estados (                   -- hoja ESTADOS: una fila por FASE
  ord bigserial primary key,
  fase text not null unique, fo text, estado text, validador text, f_y_h_inicio text, f_y_h_fin text, comentario text,
  canal_sistema text, canal_fisico text, cono text, alta text,
  paletas integer, bultos integer, faltantes_fo integer, sobrantes_fo integer, no_pertenecen integer,
  fin_modulado text, modulado_por text, ajustado text, t_validacion_min integer, t_modulado_min integer
);
create index on estados (fo);

create table registros (                 -- hoja REGISTROS: una fila por código dentro de una paleta
  ord bigserial primary key,
  fo text, fase text, canal_sistema text, canal_fisico text, paleta integer, codigo text, descripcion text,
  cantidad double precision, comentario text, hu text, f_y_h_registro text
);
create index on registros (fo);
create index on registros (fase, paleta);

create table resultados (                -- hoja RESULTADOS: foto final de cada fase al cerrarla
  ord bigserial primary key,
  fecha_cierre text, validador text, fo text, fase text, canal_sistema text, canal_fisico text, codigo text, descripcion text,
  esperado double precision, registrado double precision, diferencia double precision, status text, cono text
);
create index on resultados (fo);

create table comentarios_codigo (        -- hoja COMENTARIOS CODIGO (incluye los ajustes por capacidad)
  ord bigserial primary key,
  fase text not null, fo text, codigo text not null, descripcion text, comentario text, usuario text, f_y_h text,
  unique (fase, codigo)
);
create index on comentarios_codigo (fo);

create table ajustes (                   -- hoja AJUSTES
  ord bigserial primary key,
  f_y_h text, fo text, fase text, paleta integer, codigo text, descripcion text,
  antes double precision, despues double precision, diferencia double precision, motivo text, usuario text, picking_usuarios text
);
create index on ajustes (fo);

create table limites_paletas (fo text primary key, limite integer, usuario text, f_y_h text);   -- hoja LIMITES PALETAS
create table viajes (fo text primary key, despachador text, usuario text, f_y_h text);          -- hoja VIAJES

-- ===== Seguridad: RLS activo y sin políticas =====
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
create table if not exists config (clave text primary key, valor text);   -- estado interno (última sincronización del Drive)
alter table config enable row level security;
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
-- Para que la administradora pueda consultar las contraseñas que asignó (cifradas con la clave del servidor)
alter table cuentas add column if not exists clave_cifrada text;
-- Reporte de diferencias: tipo de error / reportado / acción por fase y código, y precio en MARA
create table if not exists diferencias_info (
  fase text not null, codigo text not null, fo text,
  area text, tipo_error text, detalle text, reportado text, accion text,
  val_usuario text, val_fecha text, adm_usuario text, adm_fecha text,
  primary key (fase, codigo)
);
create index if not exists diferencias_info_fo on diferencias_info (fo);
alter table diferencias_info enable row level security;
alter table mara add column if not exists precio double precision;
-- Incidentes: cada faltante/sobrante DETECTADO al cerrar la validación. Se conserva aunque luego se subsane
-- (se busca la mercadería, se repone o se retira), para poder reportar el error aunque el viaje salga cuadrado.
create table if not exists incidentes (
  fase text not null, codigo text not null, fo text, descripcion text,
  status_ini text, dif_ini double precision, esperado double precision, registrado_ini double precision,
  detectado text, detectado_por text,
  situacion text not null default 'ABIERTO',      -- ABIERTO | SUBSANADO | DESCARTADO (no era error)
  dif_actual double precision, resuelto text, resuelto_por text,
  motivo text,                                    -- motivo elegido al subsanar (tipo de error · acción)
  t_sub_min double precision,                     -- minutos desde el cierre hasta terminar de subsanar
  motivo_reapertura text,                         -- CONTEO (me equivoqué al contar/digitar) | REAL (se corrige una diferencia real)
  primary key (fase, codigo)
);
create index if not exists incidentes_fo on incidentes (fo);
alter table incidentes enable row level security;
-- lo ya cerrado antes de esta versión
insert into incidentes (fase, codigo, fo, descripcion, status_ini, dif_ini, esperado, registrado_ini, detectado, detectado_por, situacion, dif_actual)
select distinct on (fase, codigo) fase, codigo, fo, descripcion, status, diferencia, esperado, registrado, fecha_cierre, validador, 'ABIERTO', diferencia
from resultados where status in ('FALTANTE', 'PENDIENTE', 'SOBRANTE', 'NO PERTENECE') and coalesce(fase,'')<>'' and coalesce(codigo,'')<>''
order by fase, codigo, ord desc
on conflict do nothing;
-- Asegura las columnas de incidentes aunque la tabla se haya creado con una versión anterior de la migración 20260106
alter table incidentes add column if not exists descripcion text;
alter table incidentes add column if not exists fo text;
alter table incidentes add column if not exists status_ini text;
alter table incidentes add column if not exists dif_ini double precision;
alter table incidentes add column if not exists esperado double precision;
alter table incidentes add column if not exists registrado_ini double precision;
alter table incidentes add column if not exists detectado text;
alter table incidentes add column if not exists detectado_por text;
alter table incidentes add column if not exists situacion text not null default 'ABIERTO';
alter table incidentes add column if not exists dif_actual double precision;
alter table incidentes add column if not exists resuelto text;
alter table incidentes add column if not exists resuelto_por text;
alter table incidentes add column if not exists motivo text;
alter table incidentes add column if not exists t_sub_min double precision;
alter table incidentes add column if not exists motivo_reapertura text;
-- Canales y cono de TODAS las fases de L400 (L400 es la base de la que nace DINAMICA): sirven cuando una fase ya no está en DINAMICA
create table if not exists drive_fases (
  fase text primary key, fo_real text, canal_sistema text, canal_fisico text, cono text
);
alter table drive_fases enable row level security;
-- Cruce de HU guardado (solo FO cerradas) + índices que aceleran los reportes
create table if not exists cruce_cache (fo text primary key, huella text, calculado text, datos text);
alter table cruce_cache enable row level security;
create index if not exists resultados_fase_idx on resultados (fase);
create index if not exists ajustes_fase_idx on ajustes (fase);
create index if not exists registros_codigo_idx on registros (codigo);
create index if not exists stock_entregas_fase_idx on stock_entregas (fase);
