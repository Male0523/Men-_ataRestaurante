# Preparación y validación de staging

## Estado

Staging permanece pendiente de configuración y pruebas externas. Esta guía define la arquitectura seleccionada. No se han creado recursos, conectado bases o buckets ni realizado despliegues mediante esta actualización documental.

La rama de preparación de Netlify es `feature/netlify-deployment`. No habilitar despliegues automáticos hasta revisar las integraciones y la protección de los entornos.

## Arquitectura prevista

| Componente | Staging |
| --- | --- |
| Netlify | React/Vite en un proyecto protegido, con Netlify Functions para el proxy de mismo origen. |
| Render Web Service | Django, Gunicorn y WhiteNoise en un servicio dedicado a la rama. |
| Neon PostgreSQL Free | Proyecto independiente, rol propio y datos ficticios. No conectar a `ata_dev` ni a producción. |
| Cloudflare R2 Standard | Bucket privado exclusivo de staging, con credenciales limitadas al bucket. |
| Render Cron | Trabajo independiente para activar menús, con variables de staging. Requiere aprobación de costos. |

Producción deberá usar su propio proyecto Neon, bucket R2, servicio Render, configuración Netlify y secretos. No clonar datos de clientes a staging. El desarrollo local mantiene Vite, PostgreSQL y archivos locales como hasta ahora.

El código conserva el proxy de Vercel y añade un adaptador para Netlify Functions. La integración externa con Netlify aún requiere configuración y validación manual.

## Preparación manual autorizada

1. Confirmar cuentas, presupuesto y ramas que disparan despliegues. Crear un proyecto Neon exclusivo de staging y verificar su hostname, rol y TLS. Crear un bucket R2 privado exclusivo.
2. Configurar Render con raíz `backend`, Python 3.13 compatible, build `pip install -r requirements.txt && python manage.py collectstatic --noinput`, pre-deploy `python manage.py migrate --noinput`, inicio `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` y health check `/health/`. El pre-deploy depende del plan. Si no está disponible, ejecutar migraciones revisadas una sola vez desde un trabajo controlado antes del tráfico.
3. Conectar la rama a un sitio de staging autorizado en Netlify con build `npm run build` y salida `dist`. Mantener intacta la rama de producción del sitio existente. Revisar los disparadores de despliegue antes de conectar la rama. Proteger el sitio, sus alias y las rutas de Functions mediante controles de acceso verificados. La puerta del backend se inyecta para cualquier visitante del proxy, por lo que la protección del sitio es indispensable.
4. El proxy de Netlify Functions conserva métodos, consultas, JSON, multipart, cookies, `Set-Cookie`, Origin, Referer, CSRF, estados y `Retry-After`. Inyecta el token desde el servidor y descarta valores entrantes. Verificar acceso directo al backend denegado salvo `/health/`.
5. Configurar orígenes HTTPS exactos en Django y probar cookies y CSRF desde el dominio protegido. Crear un administrador exclusivo mediante `python manage.py createsuperuser` en la consola autorizada del servicio. Cargar solo datos ficticios identificables.
6. Configurar el cron una vez verificados el aislamiento y las migraciones. Ejecutar las pruebas pendientes antes de habilitar revisores.

### Variables de entorno

Configurar valores reales únicamente en los gestores de secretos de los proveedores.

| Entorno | Variables |
| --- | --- |
| Render web y cron | `DJANGO_ENV=staging`, `DEBUG=False`, `PYTHON_DOTENV_DISABLED=1`, `SECRET_KEY`, `STAGING_GATE_TOKEN` |
| Render web y cron | `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE`, `STAGING_DB_NAME`, `STAGING_DB_HOST` |
| Render web y cron | `AWS_STORAGE_BUCKET_NAME`, `STAGING_S3_BUCKET_NAME`, `AWS_S3_REGION_NAME=auto`, `AWS_S3_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| Render web y cron | `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` vacío con proxy de mismo origen |
| Render web y cron | `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`, `SESSION_COOKIE_HTTPONLY=True`, `SESSION_COOKIE_SAMESITE=Lax`, `CSRF_COOKIE_SAMESITE=Lax` |
| Render web y cron | `TRUST_PROXY_SSL_HEADER`, `SECURE_SSL_REDIRECT`, `LOGIN_TRUSTED_PROXY_HOPS=0`, `SECURE_HSTS_SECONDS=0`, `SECURE_HSTS_INCLUDE_SUBDOMAINS=False`, `SECURE_HSTS_PRELOAD=False` |
| Netlify Functions, contexto de staging | `BACKEND_ORIGIN` con el origen HTTPS de Render sin ruta y `STAGING_GATE_TOKEN` como secreto de servidor |

Usar el endpoint S3 HTTPS de la cuenta R2, sin ruta de bucket. Limitar el token R2 a lectura y escritura del bucket de staging. Los marcadores `STAGING_DB_NAME`, `STAGING_DB_HOST` y `STAGING_S3_BUCKET_NAME` deben coincidir con los recursos verificados por el operador. El arranque rechaza discrepancias, `ata_dev` y hosts locales comunes. Los marcadores no demuestran por sí solos el aislamiento remoto.

Las Functions leen variables de entorno del servidor. Configurar los valores en el gestor de variables de Netlify con alcance de Functions y contexto de staging, sin reutilizarlos para producción. Nunca colocar secretos en variables `VITE_` ni en el bundle. Generar claves independientes de alta entropía para Django y la puerta de acceso.

## Validación desde Netlify

En el sitio de staging protegido, seleccionar la rama `feature/netlify-deployment` y verificar que Netlify detecta `netlify.toml`. Confirmar que `BACKEND_ORIGIN` apunta al servicio Render de staging y que el secreto de la puerta coincide en ambos proveedores. No copiar valores a registros o capturas.

1. Abrir una ruta interna de la SPA y recargarla. Comprobar que los recursos estáticos cargan y que una ruta de API devuelve JSON o su error HTTP, nunca el HTML de la SPA.
2. En las herramientas de red, consultar `/api/auth/csrf/` y `/api/auth/session/`. Verificar que las cookies pertenecen al dominio de Netlify y que la sesión usa Secure, HttpOnly y SameSite Lax. Iniciar sesión, recargar y cerrar sesión. Comprobar que los POST incluyen CSRF y que Django rechaza un origen ajeno.
3. Verificar que una ruta administrativa rechaza una sesión sin permisos. Probar el acceso directo a Render sin la puerta y el acceso al sitio Netlify sin autorización. Verificar también los alias del sitio.
4. Subir y consultar una imagen sintética, comprobar su lectura desde la ruta protegida y revisar los límites de tamaño de Functions. Simular una caída del backend y confirmar una respuesta controlada sin datos sensibles.
5. Revisar menús, pedidos, inventario y reportes con datos ficticios de staging. Confirmar que no se ha habilitado tráfico de producción durante las pruebas.

### TLS, cookies y cabeceras

La advertencia W004 proviene de HSTS en cero. Mantenerlo así mientras se verifica HTTPS. Después se puede aumentar gradualmente la duración con aprobación. Mantener `includeSubDomains` y `preload` desactivados hasta revisar todos los dominios.

Configurar `CSRF_TRUSTED_ORIGINS` con el origen HTTPS exacto de Netlify y `ALLOWED_HOSTS` con el host de Render. Mantener cookies seguras sin dominio explícito. Verificar cómo Netlify y Render manejan `X-Forwarded-Proto` y `X-Forwarded-For`, incluidos intentos de suplantación desde el origen directo. Solo entonces habilitar confianza TLS y redirección HTTPS. Mantener `LOGIN_TRUSTED_PROXY_HOPS=0` hasta verificar la cadena. El proxy actual no reenvía la IP del cliente y el límite puede agrupar usuarios. Resolver esa identificación antes de pruebas con varios clientes.

## Imágenes y R2

En staging las imágenes deben pasar por el proxy protegido. Django genera rutas estables bajo `/api/__staging_media/` y lee objetos privados bajo `dishes/`. No habilitar acceso público al bucket.

Subir una imagen sintética, leerla desde el dominio protegido y comparar su SHA-256. Eliminar únicamente el objeto de prueba con una identidad autorizada. No subir ni eliminar las dos imágenes locales existentes. Sus hashes y referencias están en [la auditoría](preproduction-audit.md).

## Cuotas y disponibilidad

- Netlify aplica cuotas de uso según el plan y la modalidad de cuenta. Revisar créditos, límites de Functions, tráfico y compilaciones en la cuenta antes de habilitar el sitio. Los límites de tamaño y duración de Functions pueden afectar las imágenes y solicitudes multipart.
- Neon Free incluye 100 CU-horas y 5 GB de transferencia pública al mes por proyecto, además de 1 GB de almacenamiento por proyecto. El cómputo escala a cero tras cinco minutos de inactividad. Al agotar cómputo o transferencia puede suspenderse hasta el siguiente periodo o una ampliación. El exceso de almacenamiento impide operaciones que lo incrementen.
- R2 Standard incluye 10 GB-mes, un millón de operaciones A y diez millones B al mes. El egreso directo de R2 es gratuito. El exceso puede facturarse. Vigilar las cuotas y los costos de otros servicios intermediarios.
- Render Web Service Free se suspende tras 15 minutos sin tráfico entrante y puede tardar cerca de un minuto en despertar. Las 750 horas Free mensuales se comparten en el workspace. Los cron tienen un cargo mínimo mensual y consumo adicional. Los arranques en frío de Render y Neon pueden acumularse.

Revisar límites y alertas antes de habilitar tráfico. Los planes gratuitos no garantizan disponibilidad continua. Consultar las fuentes oficiales enlazadas en [la guía de producción](production-deployment.md).

## Cron y recuperación

Configurar `python manage.py activate_scheduled_menus` con raíz `backend` y build `pip install -r requirements.txt`. Render usa UTC. La expresión `* * * * *` permite que Django evalúe la hora de Bogotá cada minuto. Las 09:00 de Bogotá corresponden a las 14:00 UTC. Confirmar costos y frecuencia antes de crear el trabajo. Verificar activación a tiempo e idempotencia.

Neon Free ofrece recuperación instantánea de hasta seis horas, limitada a 1 GB de cambios, y una instantánea manual. No incluye respaldos programados. Complementar con `pg_dump --format=custom` cifrado en un destino independiente y respaldo separado de R2. Restaurar en una base nueva y aislada con `pg_restore --no-owner --no-privileges --exit-on-error`. Comparar migraciones, registros, relaciones, movimientos y hashes. No restaurar sobre la base activa.

## Observabilidad

Consultar Logs del Web Service y Runs del cron en Render. En Netlify revisar los registros de Functions y las métricas disponibles en el plan. Correlacionar errores por hora, ruta y estado. Evitar registrar contraseñas, cookies, tokens, cuerpos y datos personales. Configurar alertas por fallos de salud, cuotas y cron.

## Evidencia y validación pendiente

Las pruebas locales de la fase anterior aprobaron 107 casos Django con PostgreSQL aislado y 106 casos frontend. El build terminó con advertencias de tamaño. Las pruebas no validan Netlify, Neon o R2 en internet.

- [ ] Confirmar recursos, permisos, costos y separación de entornos.
- [ ] Verificar el proxy de Netlify y la protección de todos los dominios y alias.
- [ ] Ejecutar migraciones en Neon de staging y comprobar `/health/`.
- [ ] Probar GET, POST, PUT, PATCH, DELETE, JSON, multipart, cookies, CSRF y respuestas de error.
- [ ] Verificar login, logout, sesión, cambio de contraseña y permisos.
- [ ] Crear platos y menús, autorizar, publicar y comprobar programación.
- [ ] Crear pedidos públicos y manuales, validar existencias e idempotencia, entregar y cancelar. Abrir WhatsApp y comprobar que no cambia el estado.
- [ ] Conciliar inventario, reservas, ventas, merma y movimientos.
- [ ] Verificar reportes por periodo y exportaciones PDF, Excel y JSON con ingresos de entregas.
- [ ] Probar una imagen sintética en R2, su lectura y eliminación controlada.
- [ ] Verificar cron, restauración aislada, registros, alertas, TLS y cabeceras.
