# Preparación de producción

## Arquitectura y alcance

Netlify alojará el frontend React/Vite. Render Web Service ejecutará Django REST Framework con Gunicorn y WhiteNoise. Neon PostgreSQL Free almacenará los datos. Staging utiliza Cloudinary para imágenes y producción conserva la configuración S3/R2. Un proxy de mismo origen en Netlify Functions comunica el navegador con Render.

El código conserva la función de Vercel e incluye un adaptador para Netlify Functions. La protección del sitio, Neon, R2 y Render requieren configuración y validación real. Esta preparación no crea recursos ni realiza despliegues.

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

## Netlify

El archivo `netlify.toml` configura la raíz del repositorio, build `npm run build`, salida `dist`, Functions y Node 22. El proyecto requiere Node 22.12 o posterior. Conectar manualmente `feature/netlify-deployment` a un sitio de staging autorizado, o habilitar un contexto de rama protegido. Mantener la rama de producción del sitio actual sin cambios. Revisar los disparadores automáticos antes de conectar la rama.

El adaptador de Netlify atiende `/api/*`, `/api-auth/*` y las rutas multimedia permitidas mediante el proxy compartido. Conserva método, consulta, cuerpos JSON y multipart, cookies, CSRF, Origin y Referer. Reenvía cada `Set-Cookie` por separado, preserva estados y `Retry-After`, y evita caché compartida de la API. Las rutas restantes de la SPA se resuelven mediante la regla final de `netlify.toml`. La función de Vercel se conserva independiente.

Configurar `BACKEND_ORIGIN` como origen HTTPS de Render sin ruta y `STAGING_GATE_TOKEN` como secreto compartido exclusivamente por Netlify Functions y Render de staging. Usar el gestor de variables de Netlify con alcance de Functions y contexto de staging. La función inyecta el token y descarta cualquier valor entrante. Nunca usar el prefijo `VITE_` para secretos. El adaptador de staging falla de forma cerrada si falta la configuración.

Proteger el sitio de staging y todos sus alias antes de habilitar tráfico. La función inyecta la puerta de staging para cada visitante, de modo que la protección del backend por sí sola no restringe el acceso al sitio. Verificar las opciones de protección disponibles en el plan de Netlify. Revisar créditos, límites de solicitudes, duración y tamaño de cargas de Functions en la cuenta. Las cuotas pueden interrumpir la API aunque los archivos estáticos sigan disponibles.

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

Esta sección corresponde a producción. Para staging configurar en Render `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` y `STAGING_CLOUDINARY_CLOUD_NAME` con el nombre del entorno aislado verificado. Las claves permanecen en el servidor. Django carga imágenes como `authenticated` y autoriza su lectura según el menú público o la sesión administrativa. Las URL de descarga firmadas caducan en 60 segundos y permanecen en el servidor. Consultar [la guía de staging](staging-validation.md). No se transfieren imágenes automáticamente.

Crear un bucket de producción y un token de API S3 limitado a ese bucket. Utilizar permisos mínimos de lectura y escritura. Limitar las eliminaciones a una identidad autorizada. La configuración actual de producción genera URLs sin firma, por lo que un bucket privado de producción necesita una ruta autenticada adicional antes de poder servir imágenes. Si las fotografías son públicas, configurar explícitamente un dominio público autorizado y revisar su exposición.

| Variable | Uso |
| --- | --- |
| `AWS_STORAGE_BUCKET_NAME` | Nombre del bucket R2 del entorno. |
| `AWS_S3_REGION_NAME` | `auto` para R2. |
| `AWS_S3_ENDPOINT_URL` | Endpoint S3 HTTPS de la cuenta R2, sin ruta de bucket. |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credenciales S3 del token R2. Solo servidor. |
| `AWS_S3_CUSTOM_DOMAIN` | Opcional para un dominio público autorizado de producción. |

El formato de endpoint R2 es `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`. Usar el endpoint que indique Cloudflare para la cuenta y jurisdicción elegidas. Los identificadores entre ángulos son marcadores de configuración.

R2 Standard incluye 10 GB-mes, un millón de operaciones clase A y diez millones clase B al mes. El egreso directo de R2 es gratuito. El exceso y otras clases de almacenamiento pueden facturarse. Los servicios intermediarios tienen sus propias cuotas. Configurar alertas de uso y respaldos independientes de objetos. No asumir disponibilidad garantizada por el plan gratuito.

Las dos imágenes locales documentadas en [la auditoría](preproduction-audit.md) deben conservarse. Antes de una transferencia autorizada, generar un manifiesto de claves, tamaños y SHA-256, revisar referencias de catálogo y snapshots, y comparar hashes de las copias descargadas. No usar ETag como sustituto de SHA-256.

## Seguridad y variables comunes

Configurar `DJANGO_ENV=production`, `DEBUG=False`, `PYTHON_DOTENV_DISABLED=1` y una `SECRET_KEY` independiente en el gestor de secretos. Definir `ALLOWED_HOSTS` con el host de Render y `CSRF_TRUSTED_ORIGINS` con el origen HTTPS exacto de Netlify. Mantener `CORS_ALLOWED_ORIGINS` vacío cuando se use el proxy de mismo origen. El adaptador actual exige la puerta de staging; para producción se requiere una configuración y revisión de seguridad separadas.

Mantener cookies seguras, sesión HttpOnly y SameSite Lax, sin dominio explícito. Verificar la cadena de terminación TLS antes de habilitar `TRUST_PROXY_SSL_HEADER` y `SECURE_SSL_REDIRECT`. Conservar `LOGIN_TRUSTED_PROXY_HOPS=0` hasta verificar cómo Netlify y Render tratan las cabeceras y el acceso directo. El límite puede agrupar usuarios detrás del proxy. Comprobarlo antes de habilitar tráfico.

HSTS empieza en cero y produce la advertencia W004 de Django. Activarlo gradualmente solo después de validar HTTPS y los dominios. Mantener `SECURE_HSTS_INCLUDE_SUBDOMAINS=False` y `SECURE_HSTS_PRELOAD=False` hasta una revisión específica.

## Menús programados

Render Cron ejecutará `python manage.py activate_scheduled_menus` con raíz `backend` y las variables del entorno correspondiente. El horario de Render es UTC. La expresión `* * * * *` permite que Django evalúe cada minuto la hora de Bogotá. Para una hora fija, 09:00 de Bogotá corresponde a 14:00 UTC. Los cron de Render tienen un cargo mínimo de USD 1 mensual por servicio y consumo según ejecución. Aprobar su costo antes de crearlos. Vigilar fallos y retrasos.

## Backups y recuperación

Confirmar la ventana de restauración disponible en Neon. Complementarla con `pg_dump --format=custom` periódico, cifrado y almacenado en un destino independiente. Definir retención y alertas según las necesidades y el presupuesto. Respaldar R2 por separado y verificar tamaños y hashes. No guardar secretos en archivos de respaldo o registros.

Restaurar con `pg_restore --no-owner --no-privileges --exit-on-error` en una base nueva y aislada. Verificar migraciones, conteos, relaciones, movimientos y snapshots. No restaurar sobre la base activa. Para rollback de aplicación, seleccionar una versión compatible con el esquema y ensayar cambios de migración en una copia antes de autorizarlos.

## Lista de intervención

- [ ] Aprobar costos, región, cuentas y separación de recursos.
- [ ] Probar el proxy de Netlify, protección del sitio, sesión, CSRF y cargas de imágenes antes de conectar tráfico.
- [ ] Verificar Neon, R2, TLS, cookies, CSRF, permisos y límites en staging.
- [ ] Ejecutar migraciones controladas y comprobar salud, imágenes, pedidos, inventario, reportes y cron.
- [ ] Probar restauración aislada y revisar alertas antes de autorizar producción.

## Fuentes

Límites consultados el 21 de diciembre de 2026. Revalidarlos antes de contratar recursos.

[Netlify Functions](https://docs.netlify.com/build/functions/configuration/) · [Variables Netlify](https://docs.netlify.com/build/environment-variables/overview/) · [Configuración Netlify](https://docs.netlify.com/build/configure-builds/file-based-configuration/) · [R2 precios](https://developers.cloudflare.com/r2/pricing/) · [R2 API S3](https://developers.cloudflare.com/r2/get-started/s3/) · [Neon planes](https://neon.com/docs/introduction/plans) · [Render Free](https://render.com/docs/free) · [Render cron](https://render.com/docs/cronjobs).
