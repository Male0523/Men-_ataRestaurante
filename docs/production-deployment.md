# Preparación de producción

## Arquitectura y alcance

Cloudflare Pages alojará el frontend React/Vite. Render Web Service ejecutará Django REST Framework con Gunicorn y WhiteNoise. Neon PostgreSQL Free almacenará los datos y Cloudflare R2 Standard alojará las imágenes. Un proxy de mismo origen en Pages Functions deberá comunicar el navegador con Render.

Esta es la arquitectura elegida. El código actual conserva la función de Vercel y todavía no incluye la adaptación a Pages Functions. La configuración de Cloudflare Access, Neon, R2 y Render requiere intervención y validación real. No se han creado recursos ni realizado despliegues en esta actualización documental.

Mantener proyectos Neon, buckets R2, credenciales y servicios separados para staging y producción. Usar una base independiente y vacía para staging, sin copiar datos personales de producción. El desarrollo local conserva su configuración actual de Vite, PostgreSQL y archivos locales.

## Render

Configurar un Web Service Python con raíz `backend` y una versión de Python 3.13 compatible con las dependencias.

| Campo | Valor previsto |
| --- | --- |
| Build | `pip install -r requirements.txt && python manage.py collectstatic --noinput` |
| Pre-deploy | `python manage.py migrate --noinput` |
| Start | `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` |
| Health check | `/health/` |

El health check ejecuta `SELECT 1` y devuelve 503 si la base no responde. El paso pre-deploy depende del plan de Render. Si no está disponible, ejecutar migraciones una sola vez desde un trabajo controlado antes de habilitar tráfico. Evitar migraciones en cada worker. Fijar `PYTHON_VERSION` a una versión completa verificada para el servicio.

El Web Service Free se suspende tras 15 minutos sin tráfico entrante y puede tardar cerca de un minuto en despertar. Las 750 horas gratuitas mensuales son compartidas por los servicios web Free del workspace. Al agotarlas se suspenden hasta el siguiente mes. Los servicios Free tienen límites de transferencia y compilación, y su sistema de archivos es efímero. No guardar imágenes ni respaldos allí. Para operación crítica evaluar un plan sin suspensión y revisar sus costos.

## Cloudflare Pages

Configurar el proyecto con raíz del repositorio, build `npm run build` y salida `dist`. Usar la versión de Node compatible con el proyecto. Separar las variables de preview y producción y controlar qué rama publica cada entorno.

El proxy pendiente de adaptación deberá atender `/api/*` desde Pages Functions y reenviar al origen HTTPS autorizado de Render. Debe conservar método, consulta, cuerpos JSON y multipart, cookies, encabezado CSRF y Origin. Reenviar cada `Set-Cookie` por separado, preservar estados y `Retry-After`, y evitar caché compartida de la API. Verificar rutas de imágenes y redirecciones. La función existente bajo `api/` usa la interfaz de Vercel y aún no implementa este contrato en Pages.

Configurar `BACKEND_ORIGIN` como binding de servidor de Pages. Para staging, configurar `STAGING_GATE_TOKEN` como secreto de Pages y Render. La función deberá inyectarlo al servidor y descartar cualquier valor entrante. Nunca usar el prefijo `VITE_` para secretos. Los bindings de Pages se leen desde `context.env`.

En Free, Pages permite 500 builds mensuales, uno simultáneo por cuenta, con 20 minutos por build y 25 MiB por archivo. Las Pages Functions consumen las cuotas de Workers. Workers Free documenta 100 000 solicitudes diarias y 10 ms de CPU por solicitud. El proxy puede alcanzar esas cuotas aunque los archivos estáticos sigan disponibles. Revisar límites y métricas antes de habilitar tráfico.

## Neon PostgreSQL

Crear proyectos Neon separados para staging y producción, con roles propios de privilegios mínimos. Usar el endpoint y las credenciales del proyecto correspondiente. Configurar TLS con `DB_SSLMODE=require` como mínimo y evaluar `verify-full` con la CA apropiada. Verificar el hostname antes de conectar. Para migraciones y `pg_dump`, preferir una conexión directa compatible con las herramientas. Si se elige el endpoint pooled para la aplicación, validar cursores y límites de conexión de Django.

| Variable | Uso |
| --- | --- |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Base, rol y contraseña de Neon del entorno. |
| `DB_HOST`, `DB_PORT` | Host y puerto de la conexión Neon. |
| `DB_SSLMODE` | Modo TLS de PostgreSQL. |
| `STAGING_DB_NAME`, `STAGING_DB_HOST` | Solo staging. Deben coincidir con los recursos aislados verificados. |

El código espera variables separadas. Si Neon entrega una cadena de conexión, extraer sus componentes de forma segura en el gestor de secretos, decodificando los caracteres escapados del usuario y contraseña. No imprimir la cadena ni incorporarla al frontend.

Neon Free documenta 100 CU-horas mensuales, 1 GB de almacenamiento y 5 GB de transferencia pública por proyecto. El cómputo escala a cero tras cinco minutos de inactividad y se reactiva en la siguiente conexión, con posible latencia inicial. Al agotar cómputo o transferencia, el servicio puede suspender el cómputo hasta el siguiente periodo o una ampliación. El exceso de almacenamiento impide operaciones que lo incrementen. La recuperación instantánea gratuita cubre hasta seis horas y 1 GB de cambios. No hay copias programadas incluidas en Free. Revisar el consumo y mantener respaldos independientes.

## Cloudflare R2

Crear un bucket independiente por entorno y un token de API S3 limitado a ese bucket. Utilizar permisos mínimos de lectura y escritura. Limitar las eliminaciones a una identidad autorizada. Mantener privado el bucket de staging. La configuración actual de producción genera URLs sin firma, por lo que un bucket privado de producción necesita una ruta autenticada adicional antes de poder servir imágenes. Si las fotografías son públicas, configurar explícitamente un dominio público autorizado y revisar su exposición.

| Variable | Uso |
| --- | --- |
| `AWS_STORAGE_BUCKET_NAME` | Nombre del bucket R2 del entorno. |
| `AWS_S3_REGION_NAME` | `auto` para R2. |
| `AWS_S3_ENDPOINT_URL` | Endpoint S3 HTTPS de la cuenta R2, sin ruta de bucket. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credenciales S3 del token R2. Solo servidor. |
| `AWS_S3_CUSTOM_DOMAIN` | Opcional para un dominio público autorizado. No configurar en el bucket privado de staging. |
| `STAGING_S3_BUCKET_NAME` | Solo staging. Debe coincidir con el bucket aislado verificado. |

El formato de endpoint R2 es `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. Usar el endpoint que indique Cloudflare para la cuenta y jurisdicción elegidas. Los identificadores entre ángulos son marcadores de configuración.

R2 Standard incluye 10 GB-mes, un millón de operaciones clase A y diez millones clase B al mes. El egreso directo de R2 es gratuito. El exceso y otras clases de almacenamiento pueden facturarse. Los servicios intermediarios tienen sus propias cuotas. Configurar alertas de uso y respaldos independientes de objetos. No asumir disponibilidad garantizada por el plan gratuito.

Las dos imágenes locales documentadas en [la auditoría](preproduction-audit.md) deben conservarse. Antes de una transferencia autorizada, generar un manifiesto de claves, tamaños y SHA-256, revisar referencias de catálogo y snapshots, y comparar hashes de las copias descargadas. No usar ETag como sustituto de SHA-256.

## Seguridad y variables comunes

Configurar `DJANGO_ENV=production`, `DEBUG=False`, `PYTHON_DOTENV_DISABLED=1` y una `SECRET_KEY` independiente en el gestor de secretos. Definir `ALLOWED_HOSTS` con el host de Render y `CSRF_TRUSTED_ORIGINS` con el origen HTTPS exacto de Pages. Mantener `CORS_ALLOWED_ORIGINS` vacío cuando se use el proxy de mismo origen.

Mantener cookies seguras, sesión HttpOnly y SameSite Lax. Verificar la cadena de terminación TLS antes de habilitar `TRUST_PROXY_SSL_HEADER` y `SECURE_SSL_REDIRECT`. Conservar `LOGIN_TRUSTED_PROXY_HOPS=0` hasta verificar cómo Pages y Render tratan las cabeceras y el acceso directo. El límite puede agrupar usuarios detrás del proxy. Comprobarlo antes de habilitar tráfico.

HSTS empieza en cero y produce la advertencia W004 de Django. Activarlo gradualmente solo después de validar HTTPS y los dominios. Mantener `SECURE_HSTS_INCLUDE_SUBDOMAINS=False` y `SECURE_HSTS_PRELOAD=False` hasta una revisión específica.

## Menús programados

Render Cron ejecutará `python manage.py activate_scheduled_menus` con raíz `backend` y las variables del entorno correspondiente. El horario de Render es UTC. La expresión `* * * * *` permite que Django evalúe cada minuto la hora de Bogotá. Para una hora fija, 09:00 de Bogotá corresponde a 14:00 UTC. Los cron de Render tienen un cargo mínimo de USD 1 mensual por servicio y consumo según ejecución. Aprobar su costo antes de crearlos. Vigilar fallos y retrasos.

## Backups y recuperación

Confirmar la ventana de restauración disponible en Neon. Complementarla con `pg_dump --format=custom` periódico, cifrado y almacenado en un destino independiente. Definir retención y alertas según las necesidades y el presupuesto. Respaldar R2 por separado y verificar tamaños y hashes. No guardar secretos en archivos de respaldo o registros.

Restaurar con `pg_restore --no-owner --no-privileges --exit-on-error` en una base nueva y aislada. Verificar migraciones, conteos, relaciones, movimientos y snapshots. No restaurar sobre la base activa. Para rollback de aplicación, seleccionar una versión compatible con el esquema y ensayar cambios de migración en una copia antes de autorizarlos.

## Lista de intervención

- [ ] Aprobar costos, región, cuentas y separación de recursos.
- [ ] Implementar y probar el proxy de Pages Functions antes de conectar tráfico.
- [ ] Verificar Neon, R2, TLS, cookies, CSRF, permisos y límites en staging.
- [ ] Ejecutar migraciones controladas y comprobar salud, imágenes, pedidos, inventario, reportes y cron.
- [ ] Probar restauración aislada y revisar alertas antes de autorizar producción.

## Fuentes

Límites consultados el 21 de diciembre de 2026. Revalidarlos antes de contratar recursos.

[Pages](https://developers.cloudflare.com/pages/platform/limits/) · [Workers](https://developers.cloudflare.com/workers/platform/limits/) · [R2 precios](https://developers.cloudflare.com/r2/pricing/) · [R2 API S3](https://developers.cloudflare.com/r2/get-started/s3/) · [Neon planes](https://neon.com/docs/introduction/plans) · [Render Free](https://render.com/docs/free) · [Render cron](https://render.com/docs/cronjobs).
