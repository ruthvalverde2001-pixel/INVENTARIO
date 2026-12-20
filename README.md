# Inventario Canales (GitHub + Supabase)

Migración de la app de Apps Script. **`index.html` es el mismo del libro original** (solo se agregó 1 línea con `<title>`, `config.js` y `supabase-shim.js`).
El shim reemplaza `google.script.run`, así que el HTML sigue llamando a las mismas funciones; ahora las atiende la Edge Function `api`.

```
index.html · config.js · supabase-shim.js     frontend (GitHub Pages)
supabase/migrations/…_schema.sql              tablas (equivalen a las hojas), RLS activo sin políticas
supabase/functions/api/core.js                Code.gs + AUDITORIA.gs portados (misma lógica)
supabase/functions/api/index.ts               endpoint HTTP { fn, args } -> { ok, result }
tests/smoke.mjs                               prueba de humo con Postgres embebido (npm install && npm test)
```

## Puesta en marcha
1. Crear el proyecto en Supabase y, con la CLI: `supabase link --project-ref <ref>` y `supabase db push` (o pegar el SQL en el SQL Editor).
2. Secretos (la contraseña ya no está en el código):
   `supabase secrets set ADMIN_USER=RUTHVAL ADMIN_PASS=<nueva-clave> ADMIN_TOKEN_SECRET=<texto-largo-aleatorio>`
3. `supabase functions deploy api --no-verify-jwt`
4. En `config.js` poner `https://<ref>.supabase.co/functions/v1/api`, subir a GitHub y activar **Settings → Pages → Source: GitHub Actions**.

## Cargar datos
- Desde el administrador (**Cargar documento**): PICKING, STOCK ENTREGAS, MONITOR, DOCUMENTO, igual que antes.
- Tablas de referencia que antes eran hojas: `validadores`, `mara`, `dinamica_drive`, `drive_viajes`, `picadores`, `usuarios`.
  Se pueden importar en CSV desde *Table Editor*. El backend también acepta los tipos `MARA`, `VALIDADORES`, `PICADORES`, `DINAMICA` y `DRIVE` en `adminCargar`
  (no aparecen en el desplegable porque el HTML no se modificó; agregar la `<option>` correspondiente los habilita).
- `STOCK ENTREGAS` necesita las columnas **FO** y **FASE** en el archivo: en la hoja original eran fórmulas.

## Qué cambió por dentro
| Apps Script | Supabase |
|---|---|
| Hojas | Tablas Postgres con las mismas columnas |
| `LockService` | `pg_advisory_xact_lock` dentro de transacciones |
| `CacheService` (esperado 10 min, token admin) | Sin caché (se calcula siempre fresco); token admin firmado con HMAC, vence a las 6 h |
| `ADMIN_USER/ADMIN_PASS` en el código | Secretos de Supabase |


## Drive de Despacho en vivo y asignación de FO

El backend lee las hojas publicadas del Drive (L400 y DINAMICA) cada vez que se abre la lista de viajes (máx. cada 2 min).
- En Google Sheets: Archivo → Compartir → Publicar en la web → elige **una pestaña** → formato **CSV** → copia el enlace (uno por pestaña).
- `supabase secrets set DRIVE_CSV_L400="<enlace L400>" DRIVE_CSV_DINAMICA="<enlace DINAMICA>"`
- L400 aporta fase → FO (VIAJE REAL), cliente, transportista, placa, cita. DINAMICA aporta canal sistema/físico, cono y status.

Solo subes **PICKING y STOCK ENTREGAS** (sin columnas FO/FASE). Cada entrega se asigna a la fase del picking cuyo
conjunto de códigos coincide exactamente (las cantidades pueden diferir); si una fase agrupa varias entregas se compara
con la unión. El FO sale de la fase vía Drive. Si algo queda sin asignar, el mensaje de la carga lo lista.
Funciones extra de la API: `adminSyncDrive`, `adminAsignarEntregas`. Tests: `npm test`.
