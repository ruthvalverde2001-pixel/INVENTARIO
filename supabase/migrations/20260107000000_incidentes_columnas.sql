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
