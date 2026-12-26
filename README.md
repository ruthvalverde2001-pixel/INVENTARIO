# Plataforma de inventarios (CEVA · LATAM 400)

Frontend estático (Vercel/GitHub) + una Edge Function y base de datos en Supabase.

- `index.html` · plataforma: login, menú por rol, módulo **Inventario**, **Personas** y **Ajustes**.
- `canales.html` · app Inventario Canales (el HTML original, sin cambios de diseño ni de lógica).
- `supabase/functions/api` · backend (port de Code.gs). `supabase/migrations` · tablas.

## Cuentas
La **primera cuenta** que se crea al abrir la plataforma es la administradora. Desde *Personas* ella crea validadores y asistentes
(usuario + contraseña que ella decide; contraseñas guardadas cifradas). No hay usuarios ni claves en el código ni en secretos.
Roles: **administradora** (todo) · **asistente** (administra viajes/cargas, sin gestionar personas) · **validador** (solo captura).

## Puesta en marcha
1. En GitHub → Settings → Secrets → Actions, crear solo tres: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD`.
2. Actions → *Desplegar Supabase* → Run workflow (crea tablas y publica la función `api`).
   (Alternativa manual: pegar `supabase/setup.sql` en el SQL Editor y desplegar la función con la CLI.)
3. En `config.js` poner `https://<ref>.supabase.co/functions/v1/api`. Vercel republica solo.
4. Abrir la plataforma → crear la cuenta de la administradora → *Personas* → crear validadores.
5. En *Ajustes* pegar los enlaces CSV del Drive (L400, DINAMICA y MARA) y pulsar *Sincronizar ahora*.

## Drive de Despacho y asignación de FO
El backend lee las hojas publicadas (Archivo → Compartir → Publicar en la web → pestaña → CSV) cada vez que se abre la lista de viajes.
Solo se suben **PICKING y STOCK ENTREGAS**: cada entrega se asigna a la fase del picking con exactamente sus códigos (las cantidades pueden
variar); el FO sale de la fase vía Drive.

## Pruebas
`npm install && npm test` (smoke + drive + cuentas, con Postgres embebido).


## Novedades
- **Pendientes**: solo entran del Drive las fases con STATUS *CONFIRMADA* o *EN PROCESO* (el FO sale de L400). Las fases históricas vacías se limpian solas en la siguiente sincronización.
- **Cargas por fase** (administradora y asistente): qué se cargó de cada fase (entregas, picking, coincidencia de códigos) con detalle por código.
- **Seguridad**: la sesión vive solo en memoria; al recargar la página se pide ingresar de nuevo.

## Reporte de diferencias
- Menú **Reporte de diferencias** (administradora y asistente): faltantes/sobrantes de los viajes cerrados en un rango de fechas, atribuidos al colaborador por HU, con supervisor, auditor, valor (precio de MARA) y descarga a **Excel**.
- El validador marca el **tipo de error** de cada diferencia al comentar el viaje cerrado; la asistente completa **área, reportado y acción**.
- Agrega a la hoja MARA una columna **PRECIO** (precio por la misma unidad de la columna UMA). Las listas de opciones se editan en Ajustes.
- Requiere la migración `20260105000000_diferencias.sql` (se aplica con «Desplegar Supabase»).
- Ajustes → **Medir velocidad** muestra cuánto tarda el servidor y cuánto la red.

- **Importante**: el reporte guarda cada diferencia *en el momento en que se cierra el viaje con ella* (tabla `incidentes`). Si luego se busca la mercadería, se repone o se retira y el viaje queda cuadrado, el error sigue en el reporte con situación **SUBSANADO**. Requiere la migración `20260106000000_incidentes.sql`.

- **Qué cuenta como diferencia**: solo lo que queda al *cerrar* el viaje. Corregir paletas mientras validas, o los ajustes por capacidad, no cuentan. Si reabres un viaje cerrado, la app pregunta el motivo: "me equivoqué al contar" (la diferencia se descarta sola) o "corrijo una diferencia real" (queda SUBSANADA).

- **Subsanar diferencias**: al cerrar con diferencias, el validador debe elegir de una lista el motivo de cada una (tipo de error + acción) sin reabrir la validación. Se mide el tiempo desde el cierre hasta terminar. Los motivos se editan en Ajustes (formato `SOBRANTE|Tipo de error|Acción`).

## Trazabilidad de picking

Menú **Trazabilidad de picking** (administradora y asistente): elige un rango de fechas de cierre y se cruzan los HU de cada viaje cerrado contra el picking de SAP.

- **Paleta sin HU**: se identifica el HU por contenido y se castiga al picador (peso alto, cuesta más rastrear).
- **No cortó tarea**: 1 HU armado en 2 o más paletas; suma puntos por cada paleta extra.
- **HU de otro viaje**: la etiqueta (o el contenido de una paleta sin HU) pertenece al picking de otra FO. Se cruza entre todas las FO cargadas, así que conviene subir varias fases a la vez. En el viaje es sobrante; al subsanar, la app sugiere «Confusión de canal · Pertenece a otro viaje» y muestra a qué FO/fase pertenece.
- Los puntos se configuran en **Ajustes** (por defecto 3 / 2 / 2). El Excel trae un resumen por picador y el detalle.
- Máximo 60 FO por consulta (el cruce lee todo el picking de cada FO).

## Validador

- En el detalle de un código, «Corregir cantidades en PALETAS» abre solo las paletas que contienen ese código (con enlace «Ver todas las paletas»).
- En REGISTROS hay un botón **SEGUIR VALIDANDO** mientras la fase no esté cerrada.

## Subsanar corrigiendo las paletas

En «Subsanar diferencias» cada código muestra si **ahora** cuadra y tiene el botón «Corregir paletas de este código»: abre solo las paletas de ese código, editables aunque la fase esté cerrada (la validación no se reabre), y el botón «Volver a subsanar» regresa a elegir los motivos. Al terminar, la constancia queda cuadrada pero la diferencia detectada se sigue reportando. La migración `20260107` agrega columnas de `incidentes` que podían faltar.

Al corregir paletas dentro de «Subsanar» no se pide un segundo motivo: el único motivo que queda en el Reporte de diferencias es el que se elige en «Subsanar» (una vez por diferencia). Poner cantidad **0** quita el código de la paleta (y la paleta se elimina si queda vacía), útil para sobrantes que son de otra FO. Cualquier acción que demore muestra una pantalla azul translúcida con «Procesando…».

El Reporte de diferencias trae la columna **Qué se hizo al subsanar** (qué paletas se corrigieron, p. ej. «Paleta 1: 5 → 0 (quitado)») y un botón **🔄 Actualizar** (también en Cargas por fase y Trazabilidad).

## Subsanar: datos del reporte al corregir la paleta

Al subsanar, en la pantalla donde se edita la paleta del código aparece la ficha **Datos para el reporte**: Área (se sugiere por la cola del HU: cola que empieza con PICK = Picking, otra = Extracción), Tipo de error (Código x otro (Planta), Paletizado (planta), Etiqueta errada (planta), Error de Picking, Error de Extracción, Confusión de canal), Reportado a (Supervisor, Analista, Asistente de despacho, Monitor) y Acción (Se repuso / Se retiró la mercadería, Se movió de canal). Se guarda con la paleta; sin esos datos no se puede terminar la subsanación. Al terminar se vuelve al menú «¿Qué desea hacer?», que tiene **👁 Ver lo subsanado**. Las listas se editan en Ajustes («Restablecer lo recomendado» las devuelve a estas).

## Canales de fases que ya no están en DINAMICA

Al sincronizar el Drive se guarda el canal de sistema, el canal físico y el cono de **todas** las fases de L400 (tabla `drive_fases`, migración `20260108`). Si una fase deja de estar en DINAMICA (o se borran sus registros), sus canales se completan desde L400. En la captura de paletas hay un botón **📋 VER REGISTROS**.

## Faltan paletas completas (dejadas en otro lugar)

Al subsanar un faltante, la ficha del código permite **agregar la paleta encontrada** (HU + bultos) y pregunta **dónde se encontró** (lista de canales o texto). Si otro validador ya registró esa paleta en su viaje (se reconoce por HU y por contenido), aparece como sugerencia con un botón «Agregar a este viaje». Esto aplica a paletas completas; los bultos sueltos se corrigen editando cantidades (pueden venir de picking de más o de menos). El reporte indica «Paleta N: 0 → X (agregada)» y «Encontrada en: …».

## Rendimiento, espacio y respaldo

- **Cruce guardado:** el cruce por HU de una FO cerrada se guarda (`cruce_cache`) y solo se recalcula si cambian sus registros o se carga un archivo nuevo de SAP. La Trazabilidad y «Ver lo subsanado» ya no releen todo el picking.
- **Limpieza automática (1 vez al día):** se borran el picking y las entregas de SAP de fases **cerradas** con más de 90 días y los registros de validación con más de 365 (configurable en Ajustes → «Espacio y respaldo»). Se conservan incidentes, reporte, estados y el cruce ya calculado. Ajustes muestra el espacio usado y avisa desde 70 %.
- **Respaldo:** el workflow «Respaldo diario de la base de datos» (GitHub Actions, 3 a.m. Lima) guarda estructura + datos por 30 días con los mismos secretos del despliegue. Úsalo en un repositorio **privado** (el respaldo incluye datos de personas).
