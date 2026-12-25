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
