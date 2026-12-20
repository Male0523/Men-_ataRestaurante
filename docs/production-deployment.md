# Preparación de producción

## Arquitectura y alcance

Vercel sirve el build Vite y una función Node reenvía `/api/` a Django en Render. Django usa PostgreSQL administrado y almacena nuevas fotografías en un bucket S3 compatible. Los archivos estáticos de Django se sirven con WhiteNoise. Un cron de Render ejecutará el comando de menús. El navegador mantiene las cookies bajo el origen de Vercel.

El código prepara estos componentes. Las cuentas, dominios, políticas, respaldos y servicios requieren configuración manual. No se han creado servicios ni realizado despliegues.

## Render y PostgreSQL

Configurar un servicio Python con raíz `backend`, versión de Python 3.13 compatible con el entorno validado y estas instrucciones.

| Campo | Valor |
| --- | --- |
| Build | `pip install -r requirements.txt && python manage.py collectstatic --noinput` |
| Pre-deploy | `python manage.py migrate --noinput` |
| Start | `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` |
| Health check | `/health/` |

El endpoint devuelve `ok` cuando PostgreSQL responde a `SELECT 1` y 503 cuando falla. No publica detalles de conexión. El comando pre-deploy depende del tipo de servicio y plan de Render. Si no está disponible, ejecutar las migraciones como paso manual controlado antes de habilitar tráfico. No ejecutar migraciones desde cada worker.

Crear manualmente PostgreSQL administrado en la misma región. Usar sus datos de conexión internos y limitar el acceso externo. Configurar `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST` y `DB_PORT` en el gestor de secretos. Revisar TLS de la conexión y la política del proveedor antes de habilitar tráfico. La aplicación conserva `America/Bogota`.

## Variables

| Variable | Uso | Secreta |
| --- | --- | --- |
| `DJANGO_ENV=production`, `DEBUG=False` | Activa validaciones y almacenamiento remoto | No |
| `SECRET_KEY` | Clave aleatoria fuerte de Django | Sí |
| `ALLOWED_HOSTS` | Host exacto de Render, separado por comas si hay más | No |
| `CSRF_TRUSTED_ORIGINS` | Origen HTTPS exacto de Vercel, sin barra final | No |
| `CORS_ALLOWED_ORIGINS` | Vacío con proxy de mismo origen; lista HTTPS si se requiere | No |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` | Conexión PostgreSQL | Contraseña y datos de conexión restringidos |
| `DB_SSLMODE` | TLS PostgreSQL, por defecto `require`; evaluar `verify-full` con CA | No |
| `AWS_STORAGE_BUCKET_NAME`, `AWS_S3_REGION_NAME` | Bucket de imágenes y región | No |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Credenciales limitadas al bucket | Sí |
| `AWS_S3_ENDPOINT_URL`, `AWS_S3_CUSTOM_DOMAIN` | Endpoint HTTPS y dominio público opcionales | No |
| `TRUST_PROXY_SSL_HEADER=True` | Solo tras verificar la terminación TLS del proxy | No |
| `LOGIN_TRUSTED_PROXY_HOPS` | Saltos verificados desde la derecha de `X-Forwarded-For` | No |
| `SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS` | HTTPS y HSTS gradual | No |
| `SESSION_COOKIE_SECURE`, `SESSION_COOKIE_HTTPONLY`, `SESSION_COOKIE_SAMESITE` | Cookies de sesión | No |
| `CSRF_COOKIE_SECURE`, `CSRF_COOKIE_SAMESITE` | Protección CSRF | No |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD` | Mantener desactivados hasta evaluar alcance | No |

Producción rechaza configuraciones obligatorias incompletas. HSTS empieza en cero y las cookies usan `Lax`. Verificar la cadena real Vercel/Render antes de confiar en cabeceras de proxy. Sin saltos verificados, el límite por IP puede agrupar usuarios detrás del proxy. No registrar variables, cookies ni URLs privadas.

## Vercel

Configurar la raíz del repositorio, `npm run build` y salida `dist`. Definir `BACKEND_ORIGIN` en el entorno de la función Vercel con el origen HTTPS público de Render, sin ruta. La variable se lee del servidor y no se incorpora al bundle Vite. El proxy acepta rutas `/api/`, conserva método, consulta, cuerpo y encabezados de sesión y CSRF. Los `Set-Cookie` se reenvían por separado y las respuestas no se almacenan en caché. `vercel.json` también dirige referencias antiguas `/media/` al proxy. El desarrollo conserva el proxy de Vite.

Verificar en un entorno de prueba real el enrutamiento de la función, login, logout, cookies, CSRF, carga de fotografías y pedidos. Vercel limita el tamaño de solicitudes de funciones. Ajustar el tamaño de imágenes al límite del plan o diseñar una carga directa autorizada en una fase posterior. No activar caché compartida para la API.

## Imágenes S3 y conservación

Configurar un bucket exclusivo para fotografías públicas de platos. Permitir lectura pública únicamente del prefijo destinado a platos y escritura a la identidad del backend con permisos mínimos. Las URLs persistentes no llevan firmas temporales. No colocar documentos privados en ese bucket. Para un proveedor compatible, verificar endpoint HTTPS, región, estilo de direccionamiento y dominio público. La configuración usa `ImageField` existente y evita sobrescribir nombres de archivo.

Inventario local observado en esta revisión, relativo a `backend/media/`. Las imágenes permanecen en su ubicación y no se subieron.

| Clave | Bytes | SHA-256 |
| --- | ---: | --- |
| `dishes/2026/12/ATA-Menu-2026-12-18-v2-square.png` | 654772 | `1DDC90E6BDC7BC565568C797ADCDC5875CF01FDDA4504B57FB294F8747344ED3` |
| `dishes/2026/12/lomito_en_julianas.jpg` | 39322 | `64B498B136FF9BF7E217967488E2C07B4B4B43E765076EBE50EBC9A1E85F755B` |

Antes de migrar, hacer una copia independiente de los originales y generar un manifiesto SHA-256 de todos los archivos actuales. Revisar las referencias de `Dish.image`, snapshots de menú y pedidos en una copia aislada de PostgreSQL. Copiar manualmente los objetos conservando exactamente las claves relativas. Descargar una copia de verificación y comparar tamaño y SHA-256 con el manifiesto. Los ETag de S3 no siempre son hashes del contenido. Validar las URLs nuevas y las referencias `/media/dishes/` mediante redirección. Las URLs absolutas antiguas que apunten a localhost u otro dominio requieren un plan de compatibilidad específico y revisión de snapshots. Mantener los originales hasta verificar todo y aprobar el cambio. Esta fase no modifica referencias ni copia archivos.

## Menús programados

Crear manualmente un Render Cron Job con raíz `backend`, las mismas variables necesarias del backend y build `pip install -r requirements.txt`. Ejecutar `python manage.py activate_scheduled_menus` con horario sugerido `* * * * *`. Render interpreta el cron en UTC. El comando usa la fecha y hora de Bogotá, activa únicamente menús autorizados ya vencidos en la jornada y registra el historial. Las ejecuciones repetidas no duplican la activación. Supervisar fallos y retrasos. La consulta web conserva la activación de respaldo.

## Backups y recuperación

Elegir un plan de PostgreSQL con recuperación a un punto en el tiempo y confirmar su ventana en Render. Configurar adicionalmente un `pg_dump --format=custom` periódico con una versión compatible de PostgreSQL. Usar variables de conexión seguras del entorno y evitar imprimir cadenas de conexión. Guardar los archivos cifrados en un destino externo independiente, con acceso restringido y alertas por fallos. Verificar cada archivo con `pg_restore --list` y checksum SHA-256. Propuesta de retención para aprobar según necesidades legales y costes: 7 diarios, 4 semanales y 12 mensuales. Habilitar versionado y replicación o copia independiente del bucket de imágenes, con retención equivalente y pruebas de lectura.

Para un simulacro, provisionar una base vacía aislada y restaurar allí con `pg_restore --no-owner --no-privileges` usando credenciales específicas del entorno de recuperación. Verificar migraciones, conteos, relaciones, pedidos, balances, snapshots e integridad de imágenes. Nunca restaurar sobre la base operativa. Ante pérdida, detener escrituras si procede, determinar el punto de recuperación, restaurar en una instancia nueva y validar con el responsable. Cambiar la conexión únicamente después de aprobar la recuperación. Conservar la instancia anterior para investigación y definir cómo reconciliar escrituras posteriores.

## Migraciones, publicación futura y rollback

1. Revisar el commit, pruebas, esquema y respaldo verificado. Ensayar en un entorno aislado con copia autorizada.
2. Configurar dominios, secretos, bucket y permisos. Copiar y verificar imágenes antes de habilitar el tráfico.
3. Ejecutar migraciones en el paso pre-deploy y comprobar `/health/`. Publicar backend y luego frontend con `BACKEND_ORIGIN` configurado.
4. Validar sesión, CSRF, menú público, pedidos, inventario, reportes y cron. Elevar HSTS gradualmente tras verificar HTTPS.
5. Para rollback, detener la publicación y volver a una versión de aplicación compatible con el esquema actual. Evaluar cualquier migración inversa en una copia aislada. Si se necesita recuperación de datos, seguir el procedimiento anterior. No revertir el esquema automáticamente.

## Lista de intervención manual

- Crear servicios, definir región, dominios y secretos mediante los paneles autorizados.
- Verificar cabeceras TLS y cadena de IP de extremo a extremo, y configurar confianza solo después.
- Copiar imágenes, comparar hashes y comprobar referencias históricas.
- Configurar cron, backups externos, retención, alertas y simulacros.
- Probar cookies y CSRF reales, cargas multipart, límites de Vercel y conectividad de PostgreSQL/S3.
- Revisar `manage.py check --deploy` con la configuración real, controles de acceso y logs antes de publicar.

Referencias oficiales: [Render cron](https://render.com/docs/cronjobs), [Render backups](https://render.com/docs/postgresql-backups), [Render exportación a S3](https://render.com/docs/backup-postgresql-to-s3), [Vercel Functions](https://vercel.com/docs/functions/runtimes/node-js), [límites de Vercel](https://vercel.com/docs/functions/limitations).
