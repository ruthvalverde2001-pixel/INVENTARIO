-- Canales y cono de TODAS las fases de L400 (L400 es la base de la que nace DINAMICA): sirven cuando una fase ya no está en DINAMICA
create table if not exists drive_fases (
  fase text primary key, fo_real text, canal_sistema text, canal_fisico text, cono text
);
alter table drive_fases enable row level security;
