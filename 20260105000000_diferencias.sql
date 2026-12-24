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
