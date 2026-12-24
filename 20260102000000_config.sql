create table if not exists config (clave text primary key, valor text);   -- estado interno (última sincronización del Drive)
alter table config enable row level security;
