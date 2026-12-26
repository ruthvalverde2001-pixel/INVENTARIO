-- Cruce de HU guardado (solo FO cerradas) + índices que aceleran los reportes
create table if not exists cruce_cache (fo text primary key, huella text, calculado text, datos text);
alter table cruce_cache enable row level security;
create index if not exists resultados_fase_idx on resultados (fase);
create index if not exists ajustes_fase_idx on ajustes (fase);
create index if not exists registros_codigo_idx on registros (codigo);
create index if not exists stock_entregas_fase_idx on stock_entregas (fase);
