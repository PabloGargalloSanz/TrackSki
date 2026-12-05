# TrackSki - Guia del proyecto

## 1. Objetivo y estado actual

TrackSki centraliza informacion de estaciones de esqui:

- Ubicacion geografica.
- Estado de pistas, remontes y nieve.
- Meteorologia actual e historica.
- Carreteras de acceso y sus condiciones.

Actualmente existen:

- API REST con FastAPI.
- Base de datos PostgreSQL 16 con PostGIS.
- Frontend SSR con Next.js 15 y React 19.
- Listado y detalle de estaciones.
- Ingesta meteorologica manual desde Open-Meteo.
- Lectura de avisos oficiales AEMET.
- Modelo de carreteras, accesos por estacion, incidencias y alternativas.
- Estructura inicial para scrapers de partes de nieve.
- Despliegue automatico de `staging` y `main`.

Los datos de nieve, carreteras y parte de la meteorologia incluidos en el seed
son aproximados y solo sirven para desarrollo. Los datos reales se iran
incorporando mediante ingestas controladas antes de automatizar jobs.

## 2. Estructura

```text
backend/
  app/
    api/routes/          Endpoints FastAPI
    commands/            Comandos manuales
    core/                Configuracion
    db/                  Sesion SQLAlchemy
    repositories/        Consultas SQL
    schemas/             Modelos de respuesta
    services/            Logica de dominio
      services/weather/    Proveedores meteorologicos
      services/snow/       Modelos internos de partes de nieve
    scrapers/
      scrapers/snow/       Scrapers por fuente de partes de nieve
  db/init/               Esquema y seed inicial
  tests/                 Pruebas del backend
frontend/
  app/                   Rutas y estilos Next.js
  lib/api.ts             Cliente interno de la API
deploy/traefik/          Traefik temporal
.github/workflows/       Despliegue automatico
```

## 3. Variables de entorno

Los archivos reales `.env`, `.env.local`, `.env.staging` y `.env.main` estan
ignorados por Git. Los archivos `*.example` contienen valores de referencia.

Variables de base de datos:

```env
DB_HOST=
DB_PORT=
DB_NAME=
DB_USER=
DB_PASSWORD=
DATABASE_URL=
```

Variables de servicios:

```env
API_PORT=3001
FRONTEND_CONTAINER_PORT=3000
INTERNAL_API_URL=
NEXT_PUBLIC_API_URL=
```

Variables de despliegue:

```env
APP_ENV=
APP_HOST=
TRAEFIK_BACKEND_MIDDLEWARES=
TRAEFIK_FRONTEND_MIDDLEWARES=
```

En local, el backend se ejecuta en el host y usa `localhost:5433`. Dentro de
Docker, backend y frontend se comunican por nombre de servicio:

```env
DB_HOST=db
DB_PORT=5432
INTERNAL_API_URL=http://backend:3001
```

`DB_PASSWORD` y la contraseña incluida en `DATABASE_URL` deben coincidir. Si
la contraseña contiene caracteres reservados de URL, deben codificarse.

## 4. Desarrollo local

### 4.1 Preparar el entorno

Desde la raiz:

```powershell
Copy-Item .env.local.example .env.local
Copy-Item .env.local.example .env
```

`.env.local` configura Docker Compose y `.env` es leido por el backend cuando
se ejecuta desde el host.

### 4.2 Base de datos

El Compose local tiene el nombre fijo `trackski_local` y solo levanta la DB:

```bash
docker compose --env-file .env.local -f docker-compose.local.yml up -d
```

Recursos esperados:

```text
trackski_local-db-1
trackski_local_postgres_data_local
trackski_local_default
```

La DB queda accesible solo desde el equipo local:

```text
Host: 127.0.0.1
Port: 5433
```

Parar la DB:

```bash
docker compose --env-file .env.local -f docker-compose.local.yml down
```

### 4.3 Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 3001 --reload
```

URLs:

```text
http://localhost:3001
http://localhost:3001/health
http://localhost:3001/health/db
http://localhost:3001/docs
```

### 4.4 Frontend

```bash
cd frontend
pnpm install
pnpm dev
```

Abrir:

```text
http://localhost:3000
http://localhost:3000/resorts/1
```

El renderizado es SSR. En local, `INTERNAL_API_URL` debe apuntar a
`http://localhost:3001`.

## 5. Base de datos y datos iniciales

`backend/db/init/01_schema.sql` crea las tablas, restricciones e indices.
`backend/db/init/02_seed_dev.sql` inserta datos de prueba.

PostgreSQL solo ejecuta `/docker-entrypoint-initdb.d` cuando el volumen esta
vacio. Cambiar el SQL o las credenciales del `.env` no modifica una DB ya
inicializada.

Para recrear la DB local:

```bash
docker compose --env-file .env.local -f docker-compose.local.yml down -v
docker compose --env-file .env.local -f docker-compose.local.yml up -d
```

Este comando elimina todos los datos locales.

Importante: el Compose de despliegue monta actualmente el mismo directorio
`backend/db/init`, por lo que una DB nueva de staging o main tambien recibe el
seed de desarrollo. Debe separarse antes de usar datos reales en produccion.

## 6. Endpoints

En local se usan directamente. Detras de Traefik se antepone `/api`.

```text
GET /health
GET /health/db
GET /resorts
GET /resorts/{id}
GET /resorts/{id}/summary
GET /resorts/{id}/map
GET /resorts/{id}/snow-reports
GET /resorts/{id}/snow-reports/latest
GET /resorts/{id}/weather
GET /resorts/{id}/weather/latest
GET /resorts/{id}/weather/forecast
GET /resorts/{id}/roads
GET /resorts/{id}/access-status
GET /roads
GET /roads/incidents/active
GET /roads/{id}/conditions/latest
GET /weather/alerts/active
```

Los historicos de nieve y meteorologia aceptan `limit`, entre 1 y 100:

```text
GET /resorts/1/weather?limit=20
```

El frontend utiliza:

```text
GET /resorts
GET /resorts/{id}/summary
```

`GET /resorts/{id}/summary` es la fuente principal de la ficha de estacion e
incluye nieve, meteorologia actual, prevision meteorologica, avisos AEMET
aplicables, carreteras y estado completo de accesos.

`GET /resorts/{id}/map` devuelve los datos necesarios para pintar el mapa de
accesos de una estacion: estacion, estado global, carreteras con geometria e
incidencias activas relevantes para esas carreteras y tramos.

## 7. Carreteras y accesos

El modelo separa carretera, acceso e incidencia para evitar duplicar la misma
carretera en varias estaciones:

- `roads`: carretera unica, por ejemplo `A-395` o `C-28`.
- `resort_access_roads`: relacion entre estacion y carretera, con tramo,
  prioridad y rol del acceso.
- `road_conditions`: estado resumido de una carretera.
- `road_incidents`: cortes, restricciones, obras o incidencias activas.
- `road_alternatives`: rutas alternativas configuradas manualmente.

El endpoint principal para una estacion es:

```text
GET /resorts/{id}/access-status
```

Devuelve:

- Estado global del acceso: `open`, `caution`, `affected`, `chains`, `closed`
  o `unknown`.
- Carreteras de acceso de la estacion.
- Incidencias activas que afectan a esas carreteras.
- Alternativas disponibles.

La relacion entre una incidencia y una estacion se calcula asi:

- Debe coincidir la carretera.
- Si hay kilometros informados en el acceso y en la incidencia, los tramos
  deben solaparse.
- Si faltan kilometros, se considera relevante por carretera y se deja visible
  para revisar.

La seed de desarrollo incluye accesos iniciales para estaciones de Aragon. No
solo se modelan carreteras finales a estacion: tambien se incluyen carreteras
de aproximacion como `A-23` y `N-260`, porque pueden condicionar la subida
desde origenes habituales como Zaragoza o Huesca.

No se inventan PK. Si no hay kilometros verificados, `from_km` y `to_km`
quedan vacios. Las geometria de carreteras en la seed son aproximadas y no
verificadas.

Importar incidencias DGT DATEX2:

```bash
cd backend
python -m app.jobs.import_dgt_datex2_incidents
```

El importador:

- Descarga DGT DATEX2 v3.7.
- Normaliza incidencias.
- Guarda en `road_incidents`.
- Enlaza con `roads` por `road_code`.
- Actualiza `road_conditions` con un resumen por carretera.
- No expone `raw_payload` en endpoints publicos.
- No fuerza una carretera como `open` si DGT no informa incidencias.

Consultar:

```text
GET /roads
GET /roads/incidents/active
GET /roads/incidents/active?road_code=A-23
GET /roads/incidents/active?severity=high
GET /resorts/{id}/access-status
GET /weather/alerts/active
GET /weather/alerts/active?level=naranja
GET /weather/alerts/active?area=Pirineo
```

DGT DATEX2 no cubre Cataluna ni Pais Vasco. Esas fuentes quedan para una fase
posterior junto con la ejecucion periodica del importador.

## 8. Ingesta con Open-Meteo

Open-Meteo se consulta usando las coordenadas de cada estacion. Se normalizan:

Condiciones actuales:

- Temperatura.
- Precipitacion.
- Velocidad y direccion del viento.
- Visibilidad.
- Codigo meteorologico WMO.

Prevision diaria:

- Fecha de prevision.
- Temperatura minima y maxima.
- Precipitacion acumulada.
- Nieve acumulada.
- Viento maximo.
- Codigo meteorologico WMO.

Los registros se guardan con:

```text
data_source = open-meteo
is_verified = false
```

Importar todas las estaciones desde el backend local:

```bash
cd backend
python -m app.commands.ingest_weather
```

Importar una estacion:

```bash
python -m app.commands.ingest_weather --resort-id 1
```

Importar prevision de todas las estaciones:

```bash
python -m app.commands.ingest_forecast
```

Importar prevision de una estacion:

```bash
python -m app.commands.ingest_forecast --resort-id 1
```

Importar un numero concreto de dias:

```bash
python -m app.commands.ingest_forecast --days 5
```

Dentro del backend de staging:

```bash
docker compose --env-file .env -p trackski_staging exec backend \
  python -m app.commands.ingest_weather
```

Consultar prevision por API:

```text
GET /resorts/1/weather/forecast
GET /resorts/1/summary
```

Consultar previsiones guardadas en PostgreSQL:

```sql
SELECT
    resort_id,
    forecast_date,
    weather,
    temperature_min_celsius,
    temperature_max_celsius,
    precipitation_mm,
    snowfall_cm,
    wind_speed_max_kmh,
    reported_at
FROM weather_forecasts
ORDER BY resort_id, forecast_date;
```

La insercion de meteorologia actual evita duplicados para la misma estacion,
fuente y fecha de observacion.

La prevision usa upsert por estacion, fuente y fecha de prevision:

```text
resort_id + data_source + forecast_date
```

Por tanto, si se ejecuta todos los dias, actualiza la prevision existente para
esa fecha y no crea varias previsiones duplicadas del mismo dia.

Ejecutar las pruebas del proveedor:

```bash
cd backend
python -m unittest discover -s tests -v
```

## 9. AEMET

AEMET se usa como fuente oficial espanola, especialmente para avisos de riesgo
por nieve, viento, lluvia o temperaturas. Requiere configurar:

```env
AEMET_API_KEY=
```

Actualmente se puede ingerir avisos por areas concretas:

```bash
cd backend
python -m app.commands.ingest_alerts --area 62
```

Tambien se puede omitir `--area` para que el comando derive las areas AEMET
unicas a partir de las estaciones configuradas:

```bash
python -m app.commands.ingest_alerts
```

Areas utiles como referencia:

```text
61 Andalucia
62 Aragon
69 Catalonia
```

No se debe marcar un dato como verificado solo porque AEMET y Open-Meteo
devuelvan valores parecidos. La validacion debera considerar:

- Distancia a la estacion AEMET.
- Diferencia de altitud.
- Diferencia temporal.
- Tolerancia por variable meteorologica.

Ambas fuentes deben conservarse por separado.

La ingesta automatica de AEMET tambien queda pendiente para una fase posterior,
junto con el resto de jobs.

## 10. Partes de nieve

Los partes de nieve se estan preparando mediante scrapers por fuente o empresa,
no por estacion aislada. La idea es reutilizar la misma logica cuando varias
estaciones comparten web, clases HTML o estructura de datos.

Estructura actual:

```text
app/services/snow/       Modelo interno comun
app/scrapers/snow/       Scrapers por fuente
```

Fuentes previstas:

- Aramon: Cerler, Formigal/Panticosa, Valdelinares/Javalambre.
- Astun/Candanchu: fuente conjunta.
- Baqueira.
- Grandvalira.

De momento existe un primer scraper para Aramon. El flujo actual permite:

- Depurar que extrae el scraper sin guardar en DB.
- Guardar partes de nieve en `snow_reports`.
- Ejecutarlo desde `refresh_real_data --snow`.
- Ejecutarlo como job Docker one-shot.

Ver que extrae el scraper de Aramon sin guardar nada:

```bash
cd backend
python -m app.commands.debug_snow_scraper --provider aramon
```

Probar una URL concreta:

```bash
python -m app.commands.debug_snow_scraper \
  --provider aramon \
  --name Cerler \
  --url "https://www.cerler.com/partes/parteNieve?prevision=0"
```

Guardar el parte de nieve configurado:

```bash
python -m app.commands.ingest_snow_reports
```

Guardar una estacion concreta indicando nombre y URL:

```bash
python -m app.commands.ingest_snow_reports \
  --resort-name Cerler \
  --url "https://www.cerler.com/partes/parteNieve?prevision=0"
```

Consultar ultimos partes guardados:

```sql
SELECT
    resort_id,
    open_lifts,
    total_lifts,
    open_km,
    total_km,
    snow_depth_min_cm,
    snow_depth_max_cm,
    avalanche_risk,
    data_source,
    reported_at
FROM snow_reports
ORDER BY reported_at DESC
LIMIT 20;
```

Limitaciones actuales:

- El scraper de Aramon es inicial y debe validarse con HTML real de cada
  estacion.
- Formigal/Panticosa comparten pagina, por lo que antes de automatizarlo hay
  que confirmar como separa la web los datos de cada estacion.
- Todavia no se extraen todos los tipos de pistas por color desde Aramon.
- Los scrapers pueden romperse si la web origen cambia su HTML.

## 11. Jobs manuales de datos reales

TrackSki tiene un job agrupador para refrescar datos reales sin automatizarlos
todavia:

```bash
cd backend
python -m app.jobs.refresh_real_data --all
```

Tambien se puede ejecutar por partes:

```bash
python -m app.jobs.refresh_real_data --weather
python -m app.jobs.refresh_real_data --forecast
python -m app.jobs.refresh_real_data --snow
python -m app.jobs.refresh_real_data --alerts
python -m app.jobs.refresh_real_data --alerts --area 62 --area 61
python -m app.jobs.refresh_real_data --roads
```

Si no se pasa `--area` al ejecutar alertas, el job calcula las areas AEMET
unicas desde las estaciones configuradas y hace una peticion por area, no por
estacion:

```bash
python -m app.jobs.refresh_real_data --alerts
python -m app.jobs.refresh_real_data --all
```

Si no se pasa ningun flag, el job no ejecuta nada y muestra un error claro. Se
hace asi para evitar refrescos completos por accidente.

Importante: ejecutar varias lineas seguidas en PowerShell lanza varios jobs uno
detras de otro. Para una prueba normal, ejecutar solo un comando cada vez:

```bash
python -m app.jobs.refresh_real_data --weather
```

El agrupador no duplica la logica de ingesta: reutiliza los comandos y jobs ya
existentes:

- Open-Meteo actual: `app.commands.ingest_weather`
- Open-Meteo prevision: `app.commands.ingest_forecast`
- Partes de nieve: `app.commands.ingest_snow_reports`
- AEMET: `app.commands.ingest_alerts`
- DGT DATEX2: `app.jobs.import_dgt_datex2_incidents`

Cada fuente devuelve un resumen:

- `processed`: datos leidos desde la fuente.
- `inserted`: registros insertados solo cuando se puede saber con seguridad.
- `updated`: resumenes actualizados, por ejemplo `road_conditions`.
- `saved`: registros guardados mediante upsert; pueden ser nuevos o existentes.
- `skipped`: datos omitidos por no ser relevantes o estar repetidos.
- `status`: `success`, `partial` o `failed`.

Si una fuente falla, el agrupador marca esa fuente como `failed` y continua con
las demas siempre que sea posible.

Comandos existentes que siguen funcionando:

```bash
python -m app.commands.ingest_weather
python -m app.commands.ingest_weather --resort-id 1
python -m app.commands.ingest_forecast
python -m app.commands.ingest_forecast --resort-id 1
python -m app.commands.debug_snow_scraper --provider aramon
python -m app.commands.ingest_snow_reports
python -m app.commands.ingest_alerts --area 62
python -m app.jobs.import_dgt_datex2_incidents
```

Comportamiento por fuente:

- Open-Meteo actual y prevision hacen una peticion por estacion porque necesitan
  coordenadas.
- Partes de nieve hace una peticion por estacion configurada en el scraper.
- AEMET hace una peticion por area AEMET unica, no por estacion.
- DGT hace una peticion global al XML DATEX2 y filtra localmente por carreteras
  configuradas en `roads`.

Datos actualizados:

- `weather_reports` con Open-Meteo actual.
- `weather_forecasts` con Open-Meteo prevision.
- `snow_reports` con los scrapers de partes de nieve.
- `weather_alerts` con AEMET.
- `road_incidents` y `road_conditions` con DGT DATEX2.

Variables necesarias:

```env
AEMET_API_KEY=
DGT_DATEX2_URL=
DGT_DATEX2_TIMEOUT_SECONDS=
```

## 12. Jobs automaticos

El despliegue con `docker-compose.yml` incluye servicios one-shot para lanzar
ingestas desde cron o systemd timer. No hay un proceso Python permanente mirando
la hora, no se usan hilos y los jobs no forman parte del proceso del backend.

Servicios disponibles:

```text
data_job_roads
data_job_weather
data_job_forecast
data_job_snow
data_job_alerts
```

Ejecutar manualmente:

```bash
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_roads
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_weather
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_forecast
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_snow
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_alerts
```

Los servicios estan bajo el profile `jobs`, por lo que no arrancan con el
`up -d` normal de la aplicacion. Solo se ejecutan cuando el despliegue,
cron o systemd llaman a `docker compose --profile jobs run --rm`.

Orden recomendado:

```text
1. DGT DATEX2 nada mas desplegar o al arrancar el servidor.
2. Open-Meteo nada mas desplegar o al arrancar el servidor.
3. Prevision Open-Meteo nada mas desplegar o al arrancar el servidor.
4. Partes de nieve nada mas desplegar o al arrancar el servidor.
5. AEMET nada mas desplegar o al arrancar el servidor.
6. DGT DATEX2 cada 15 min.
7. Open-Meteo actual cada 30 min.
8. AEMET cada 30 min.
9. Prevision Open-Meteo cada 6 h.
10. Partes de nieve cada 1-3 h cuando haya temporada.
```

Ejemplo de cron en staging:

```bash
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin

@reboot cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_roads ; docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_weather ; docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_forecast ; docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_snow ; docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_alerts
*/15 * * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_roads
*/30 * * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_weather
*/30 * * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_alerts
0 */6 * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_forecast
0 */2 * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_snow
```

Probar una ejecucion y ver el resultado en consola:

```bash
docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_roads
```

Ver historico de ejecuciones si se redirige salida desde cron:

```bash
*/15 * * * * cd /home/pablo/proyectos/trackski/staging && docker compose --env-file .env -p trackski_staging --profile jobs run --rm data_job_roads >> /var/log/trackski_jobs.log 2>&1
```

Cada ejecucion es un proceso independiente. Si una fuente falla, el comando
termina con error y cron volvera a intentarlo en la siguiente ejecucion. La app
web sigue levantada en `backend` y `frontend`.

Limitaciones actuales:

- No hay Celery, Redis ni cola de trabajos.
- Si un job tarda mas que su intervalo, cron podria lanzar otra ejecucion. En
  ese caso conviene envolver los comandos con `flock` en el servidor.
- AEMET resuelve areas desde regiones conocidas de estaciones.
- Mas adelante habra que mejorar esa relacion estacion-area AEMET con datos
  reales y no solo por region.
- DGT solo guarda incidencias de carreteras configuradas en `roads`.

## 13. Geometrias OSM de carreteras

Las geometrias reales de carreteras se pueden importar manualmente desde
OpenStreetMap mediante Overpass API. Este job no se ejecuta en cron y no se
lanza al recibir incidencias DGT. Sirve para completar `roads.route` de forma
ocasional.

Comando:

```bash
cd backend
python -m app.jobs.import_osm_road_geometries
```

Reintentar solo una o varias carreteras:

```bash
python -m app.jobs.import_osm_road_geometries --code A-228
python -m app.jobs.import_osm_road_geometries --code N-260 --code C-14
```

De momento importa las carreteras base configuradas para los accesos iniciales:

```text
A-23
A-136
A-139
A-228
A-2606
A-2617
C-14
C-28
CG-1
CG-2
N-123
N-123a
N-145
N-230
N-260
N-260a
N-330
N-330a
SC-22130-09
VF-TE-01
```

El job:

- Busca ways de OSM por `ref` de carretera dentro de una bbox concreta.
- Hace una pausa y reintentos si Overpass responde con limite temporal o timeout.
- Guarda `roads.route` como `MultiLineString` SRID 4326.
- Actualiza `roads.updated_at`.
- No cambia `data_source`.
- No cambia `is_verified`.
- Si una carretera falla, muestra aviso y continua con la siguiente.

Verificar geometria guardada:

```sql
SELECT
    code,
    ST_GeometryType(route),
    ST_NumGeometries(route),
    ST_Length(route::geography) / 1000 AS length_km
FROM roads
WHERE route IS NOT NULL;
```

Las geometrias proceden de OpenStreetMap y deben atribuirse como:
`© OpenStreetMap contributors`.

## 14. Mapa basico de accesos

La ficha de estacion incluye un primer mapa basico de accesos. De momento es un
mapa esquematico SVG pensado para validar datos antes de incorporar un mapa real.

El mapa actual:

- Dibuja la estacion.
- Dibuja carreteras de acceso con `roads.route`.
- Colorea carreteras segun incidencias activas:
  - Verde: abierto.
  - Amarillo: precaucion.
  - Naranja: peligro.
  - Rojo: cerrado.
- Muestra etiquetas de carretera, por ejemplo `A-23` o `N-330`.
- Muestra puntos intermedios usando `segment_description`.
- Muestra incidencias con coordenadas cuando DGT las proporciona.
- Incluye una leyenda de estados e incidencias agrupadas.

El mapa no duplica el listado completo de incidencias. El detalle de cada
incidencia se muestra en el bloque `Incidencias de carretera` de la ficha de
estacion.

Endpoint usado por el frontend:

```text
GET /resorts/{id}/map
```

Limitaciones actuales:

- No hay fondo cartografico real.
- No hay zoom ni interaccion.
- No calcula rutas desde un origen.
- Algunas geometrias pueden representar una carretera mas larga que el tramo
  exacto usado por la estacion.
- Si una carretera no tiene `roads.route`, no se puede dibujar.

Siguientes mejoras posibles:

- Sustituir el SVG por Leaflet/OpenStreetMap.
- Recortar tramos segun `from_km` y `to_km`.
- Mejorar marcadores de incidencias con tooltips o popups.
- Mostrar pueblos o puntos de paso importantes.
- Calcular rutas desde origenes habituales.

## 15. Arquitectura de despliegue

Nginx mantiene los puertos `80/443` para otras aplicaciones del SERVER.
TrackSki usa temporalmente Traefik en `8088`.

```text
LAN
  |
  | :8088
  v
Traefik
  +-- Host de TrackSki ----------> frontend SSR :3000
  +-- Host + PathPrefix(/api) ---> backend :3001
                                      |
                                      v
                                  PostgreSQL
```

Seguridad de red:

- Traefik publica `8088:80`.
- Frontend y backend usan `expose`, no `ports`.
- DB no publica puertos.
- DB solo pertenece a la red interna.
- Frontend y backend pertenecen a `internal` y `proxy`.
- `exposedByDefault=false`.
- Staging y el dashboard usan `IPAllowList` de la LAN.

## 16. Traefik temporal

Crear la red externa una vez:

```bash
docker network inspect proxy >/dev/null 2>&1 || docker network create proxy
```

Revisar en `deploy/traefik/docker-compose.traefik.yml` que el rango de
`lan-only` coincida con la LAN del servidor.

Levantar Traefik:

```bash
docker compose -f deploy/traefik/docker-compose.traefik.yml up -d
```

URLs:

```text
http://traefik.local:8088
http://staging.miapp.local:8088
http://staging.miapp.local:8088/api/health
```

En el archivo `hosts` del equipo cliente:

```text
IP_DEL_SERVER traefik.local
IP_DEL_SERVER staging.miapp.local
```

## 17. Staging y main

Rutas utilizadas por GitHub Actions:

```text
/home/pablo/proyectos/trackski/staging
/home/pablo/proyectos/trackski/main
```

Preparar staging:

```bash
mkdir -p /home/pablo/proyectos/trackski/staging
cd /home/pablo/proyectos/trackski/staging
git clone <repo-url> .
git checkout staging
cp .env.staging.example .env
```

Preparar main:

```bash
mkdir -p /home/pablo/proyectos/trackski/main
cd /home/pablo/proyectos/trackski/main
git clone <repo-url> .
git checkout main
cp .env.main.example .env
```

Editar cada `.env` con credenciales reales. Levantar manualmente:

```bash
docker compose --env-file .env -p trackski_staging up -d --build
docker compose --env-file .env -p trackski_main up -d --build
```

No ejecutar ambos comandos desde la misma carpeta.

## 18. Despliegue automatico

`.github/workflows/deploy.yml` se ejecuta al hacer push:

- `staging` despliega `trackski_staging`.
- `main` despliega `trackski_main`.

Secretos requeridos en GitHub:

```text
SERVER_HOST
SERVER_USER
SERVER_PORT
SERVER_SSH_KEY
```

El workflow:

1. Accede al SERVER mediante SSH.
2. Actualiza la rama correspondiente.
3. Crea la red `proxy` si no existe.
4. reconstruye y levanta los servicios.
5. Elimina imagenes Docker sin uso.

No modifica ni reinicia Nginx.

## 19. Comprobaciones

Estado:

```bash
docker compose --env-file .env -p trackski_staging ps
```

Logs:

```bash
docker compose --env-file .env -p trackski_staging logs --tail=100
docker compose --env-file .env -p trackski_staging logs --tail=100 backend
docker compose --env-file .env -p trackski_staging logs --tail=100 frontend
```

Comunicación frontend-backend:

```bash
docker compose --env-file .env -p trackski_staging exec frontend \
  node -e "fetch('http://backend:3001/resorts').then(async r => console.log(r.status, await r.text())).catch(console.error)"
```

Datos de estaciones:

```bash
docker compose --env-file .env -p trackski_staging exec db \
  sh -lc 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT id, name FROM ski_resorts;"'
```

Puertos expuestos:

```bash
sudo ss -tulpn | grep -E '3000|3001|5432|8088'
```

Debe aparecer `8088`. No deben publicarse `3000`, `3001` ni `5432`.

## 20. Problemas habituales

### Error de autenticacion PostgreSQL

Las variables `POSTGRES_*` solo crean el usuario y contraseña cuando se
inicializa un volumen vacio. Si se cambia `DB_PASSWORD`, la DB conserva la
contraseña anterior.

En un entorno con datos descartables:

```bash
docker compose --env-file .env -p trackski_staging down
docker volume rm trackski_staging_postgres_data
docker compose --env-file .env -p trackski_staging up -d --build
```

No ejecutar este procedimiento si existen datos que deban conservarse.

### El frontend carga, pero no muestra estaciones

Comprobar:

1. `http://staging.miapp.local:8088/api/resorts`.
2. Logs del backend.
3. Peticion interna desde el frontend.
4. Contenido de `ski_resorts`.

### Los cambios SQL no aparecen

Los scripts de inicializacion no son migraciones. Solo se ejecutan al crear el
volumen. Mientras no se incorpore Alembic, los cambios deben aplicarse
manualmente o recreando una DB descartable.

La migracion `backend/db/migrations/001_nullable_total_km.sql` permite guardar
kilometros abiertos cuando la fuente no publica el total. Conserva los CHECK
de valores negativos y abiertos mayores que un total conocido. El workflow de
despliegue la aplica antes de las ingestas; puede repetirse sin perder datos.
Para un despliegue manual, con el codigo actualizado, aplicarla antes de ejecutar
el job de nieve (ejemplo staging):

```bash
docker compose --env-file .env -p trackski_staging exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < backend/db/migrations/001_nullable_total_km.sql
docker compose --env-file .env -p trackski_staging --profile jobs run --build --rm data_job_snow
```

Actualizar tambien backend y frontend para admitir y mostrar el total desconocido.
Astun y Candanchu combinan pistas, remontes y parte completo: los kilometros,
espesores y riesgo de aludes se leen por estacion, sin usar el agregado conjunto.

## 21. Migracion futura a 80/443

No realizarla todavia.

Cuando TrackSki este validado:

1. Migrar las aplicaciones existentes de Nginx.
2. Liberar `80/443`.
3. Configurar entrypoints HTTP y HTTPS en Traefik.
4. Configurar certificados.
5. Validar todos los routers.
6. Retirar Nginx cuando no queden dependencias.
