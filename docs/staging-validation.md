# Preparación y validación de staging

## Estado

**Staging no está operativo.** No se proporcionaron cuentas, permisos ni dominios de staging. No se crearon servicios externos, no se conectaron bases o buckets y no se desplegó ninguna aplicación. La rama local `feature/staging-environment` parte de `38f0db132dd569f35f15ffb32c16e9c2540324db`. No se modificaron las ramas anteriores.

La publicación de esta rama queda pendiente de confirmar que los proveedores no crearán despliegues automáticos sin protección y de autorizar los recursos y sus costos. Un push puede iniciar previews o despliegues según la integración Git configurada.

## Arquitectura prevista

| Componente | Estado y separación |
| --- | --- |
| Vercel | Preview protegido, limitado a la rama y al entorno de staging. Proxy de mismo origen hacia el backend. Sin dominio de producción. |
| Render Web Service | Django con Gunicorn, WhiteNoise y acceso de API mediante una puerta de staging. Servicio dedicado a la rama. |
| Render PostgreSQL | Instancia nueva y exclusiva, con usuario propio. Sin conexión a `ata_dev`, bases operativas o producción. |
| S3 compatible | Bucket privado exclusivo. Las imágenes pasan por el proxy protegido; no se migran imágenes existentes. |
| Render Cron | Trabajo separado, con las mismas variables de staging y sin acceso a datos locales o de producción. |

No hay dominios reales asignados. El responsable debe registrar los identificadores de recursos y sus propietarios en el gestor autorizado antes de configurar las conexiones.

## Preparación manual con autorización

1. Confirmar presupuesto, región, plan y acceso a las cuentas. Verificar qué despliegues dispara cada push. No conectar ramas a servicios de producción.
2. Crear PostgreSQL de staging en Render y verificar su identidad, host interno, TLS y permisos. No copiar datos operativos. Crear un bucket privado independiente con bloqueo de acceso público, cifrado y política de retención aprobada.
3. Crear el servicio web de Render vinculado exclusivamente a esta rama. Configurar raíz `backend`, versión de Python compatible con 3.13, build `pip install -r requirements.txt && python manage.py collectstatic --noinput`, pre-deploy `python manage.py migrate --noinput`, inicio `gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` y health check `/health/`. Verificar disponibilidad del paso pre-deploy en el plan. Si no existe, ejecutar las migraciones una sola vez en un trabajo controlado antes del tráfico. No ejecutar migraciones desde cada worker.
4. Configurar Vercel para un preview de esta rama, con protección de despliegue habilitada antes de publicar y acceso solo a revisores. Verificar las condiciones del plan. La primera publicación de un proyecto nuevo puede tratarse como Production en Vercel; no iniciar ese flujo sin revisar su configuración y protección. No promover previews ni usar variables de producción.
5. Registrar el origen HTTPS exacto autorizado en CSRF y el origen HTTPS de Render en el proxy. Usar un origen estable protegido o actualizar explícitamente la lista cuando cambie la URL. Evitar comodines. Comprobar que el acceso directo al backend devuelve 404 salvo `/health/`.
6. Crear una cuenta administrativa exclusiva con `python manage.py createsuperuser` mediante la consola autorizada del servicio. No reutilizar cuentas o contraseñas locales. Cargar únicamente datos ficticios identificables.
7. Configurar el cron después de verificar las conexiones y migraciones. Ejecutar las pruebas de aceptación antes de permitir acceso a revisores.

### Variables de entorno

Configurar valores reales únicamente en los gestores de secretos de cada proveedor. No escribirlos en el repositorio, terminal compartida ni navegador.

| Entorno | Variables |
| --- | --- |
| Render web y cron | `DJANGO_ENV=staging`, `DEBUG=False`, `PYTHON_DOTENV_DISABLED=1`, `SECRET_KEY`, `STAGING_GATE_TOKEN` |
| Render web y cron | `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT`, `DB_SSLMODE`, `STAGING_DB_NAME`, `STAGING_DB_HOST` |
| Render web y cron | `AWS_STORAGE_BUCKET_NAME`, `STAGING_S3_BUCKET_NAME`, `AWS_S3_REGION_NAME`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_S3_ENDPOINT_URL` si corresponde |
| Render web y cron | `ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS`, `CORS_ALLOWED_ORIGINS` vacío con el proxy de mismo origen |
| Render web y cron | `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`, `SESSION_COOKIE_HTTPONLY=True`, `SESSION_COOKIE_SAMESITE=Lax`, `CSRF_COOKIE_SAMESITE=Lax` |
| Render web y cron | `TRUST_PROXY_SSL_HEADER`, `SECURE_SSL_REDIRECT`, `LOGIN_TRUSTED_PROXY_HOPS=0`, `SECURE_HSTS_SECONDS=0`, `SECURE_HSTS_INCLUDE_SUBDOMAINS=False`, `SECURE_HSTS_PRELOAD=False` |
| Vercel, solo servidor de staging | `BACKEND_ORIGIN` con origen HTTPS de Render sin ruta, `STAGING_GATE_TOKEN` idéntico al del backend |

Los marcadores `STAGING_DB_NAME`, `STAGING_DB_HOST` y `STAGING_S3_BUCKET_NAME` deben coincidir con los recursos de staging comprobados por el operador. El arranque rechaza discrepancias, `ata_dev` y hosts locales comunes. Estos controles no prueban por sí solos que una instancia remota pertenezca a staging. Verificar los identificadores y permisos en los paneles. Generar claves independientes de alta entropía para Django y la puerta de acceso.

El proxy añade el token de acceso en el servidor y descarta cualquier valor entrante. Django rechaza peticiones directas sin ese token, salvo el health check. La protección de Vercel debe cubrir también las funciones y el HTML. Sin ella, cualquier visitante del preview podría usar el proxy. No usar variables con prefijo `VITE_` para secretos.

### TLS, cabeceras y HSTS

La advertencia W004 se debe a `SECURE_HSTS_SECONDS=0`. Es intencional mientras se verifica HTTPS. Después de comprobar el origen, las redirecciones y la persistencia del dominio, comenzar con una duración corta y aumentar solo con aprobación. Mantener `includeSubDomains` y `preload` desactivados.

La documentación de Vercel describe cabeceras de cliente para rewrites externos. La función actual realiza un fetch y no reenvía la IP del cliente. Render puede presentar la IP de su balanceador. Por eso no se presupone un número de saltos ni se confía en `X-Forwarded-For` por defecto. Conservar `LOGIN_TRUSTED_PROXY_HOPS=0` hasta comprobar la cadena, la sanitización y el bloqueo del acceso directo. El límite puede agrupar usuarios detrás de un proxy. Resolver la identificación confiable antes de pruebas con múltiples usuarios.

Verificar por separado el comportamiento de `X-Forwarded-Proto` en Render y Vercel, incluidos intentos de suplantación desde el origen directo. Solo después habilitar `TRUST_PROXY_SSL_HEADER=True` y la redirección HTTPS. La configuración segura rechaza la redirección si no se confirma esa confianza. No habilitar tráfico si no puede verificarse la cadena.

## Imágenes privadas

En staging `StagingPrivateS3Storage` devuelve rutas estables de la API. Django lee los objetos privados y el proxy protegido entrega las imágenes. El acceso se limita a claves bajo `dishes/` con formatos de imagen admitidos. La escritura utiliza el almacenamiento S3 configurado y los errores de lectura devuelven 503 sin detalles internos.

Dar al rol de la aplicación permisos mínimos de lectura y escritura sobre el prefijo de staging. Para la prueba de eliminación usar un permiso limitado a objetos de prueba o una identidad de prueba separada. Subir una imagen sintética, leerla desde el preview protegido y comparar el hash. Eliminar únicamente ese objeto de prueba tras verificar su clave. No subir ni eliminar fotografías existentes.

Los hashes y referencias de las dos imágenes locales se conservan en `docs/preproduction-audit.md`. No se verificaron permisos ni URLs reales de S3.

## Cron y recuperación

Configurar `python manage.py activate_scheduled_menus` como comando del cron con raíz `backend` y build `pip install -r requirements.txt`. Render interpreta el horario en UTC. `* * * * *` ejecuta cada minuto y la aplicación decide según `America/Bogota`. Para una hora fija, 09:00 de Bogotá corresponde a 14:00 UTC. Confirmar el costo y frecuencia antes de crear el trabajo. Comprobar una publicación futura antes y después de su hora y repetir el comando para verificar idempotencia.

Confirmar la ventana de recuperación del plan PostgreSQL. Configurar exportaciones cifradas a un destino independiente, alertas y una retención aprobada. Restaurar en una base nueva aislada con `pg_restore --no-owner --no-privileges --exit-on-error`. Comparar migraciones, conteos, relaciones, movimientos y hashes de imágenes respaldadas por separado. No restaurar sobre la base activa. La recuperación externa sigue pendiente.

## Observabilidad

Los errores HTTP registran método, nombre de ruta y estado sin cuerpos, consultas ni cookies. Los fallos de autenticación y almacenamiento usan eventos de texto fijos. El filtro de Django evita registrar mensajes de excepción y conserva el tipo para diagnóstico. El proxy registra eventos de configuración y fallos 5xx sin URLs ni credenciales. Estos registros no sustituyen las políticas de retención y acceso del proveedor.

Consultar Logs del servicio y Runs del cron en Render. En Vercel abrir Logs del deployment y las funciones del proxy. Correlacionar por hora UTC, ruta y estado. No copiar cookies, tokens, parámetros o datos de clientes a tickets. Revisar también los registros automáticos de los proveedores y limitar su acceso.

## Evidencia local

| Prueba | Resultado |
| --- | --- |
| Django con PostgreSQL 18 temporal | 107 aprobadas, 0 fallidas. Incluye seguridad, pedidos, inventario, menús y pruebas de configuración, puerta y lectura de imágenes simulada. |
| `manage.py check` y `makemigrations --check --dry-run` | Correctos. Migraciones aplicadas en la base aislada de pruebas. |
| `check --deploy` con configuración sintética de staging | Sin errores, una advertencia W004 por HSTS en cero. |
| `npm.cmd test` | 106 aprobadas, 0 fallidas. Incluye proxy y exportaciones. |
| `npm.cmd run build` | Correcto, con advertencias de tamaño de paquetes. |

El servidor temporal se detuvo. Las pruebas de proxy y almacenamiento son locales o simuladas. No se verificaron Vercel, Render, S3, cookies de internet, cron real ni backups externos.

## Validación pendiente en staging

- [ ] Confirmar aislamiento de base, bucket, credenciales y ramas. Verificar que ningún despliegue apunta a producción.
- [ ] Aplicar migraciones revisadas en la base nueva y comprobar `/health/` y archivos estáticos.
- [ ] Comprobar acceso denegado sin protección de Vercel y acceso directo denegado a Render y S3.
- [ ] Probar GET, POST, PUT, PATCH y DELETE, JSON, multipart, cookies y CSRF desde el navegador protegido. Verificar respuestas 401, 403, 404, 409 y 500 mediante casos controlados sin interrumpir servicios.
- [ ] Verificar login, logout, cambio de contraseña, sesión, permisos y bloqueo progresivo.
- [ ] Crear y editar platos y menús, autorizar y publicar, programar y verificar activación automática.
- [ ] Crear pedidos públicos y manuales, comprobar disponibilidad e idempotencia, entregar y cancelar. Abrir WhatsApp y comprobar que no cambia el estado.
- [ ] Conciliar preparados, disponibles, reservas, ventas y merma con los movimientos.
- [ ] Comprobar reportes por día, semana, mes y rango, exportaciones PDF, Excel y JSON, e ingresos solo de entregas.
- [ ] Probar subida, lectura y eliminación de una imagen sintética de staging. Verificar recuperación ante error.
- [ ] Validar cron, logs, exportación y restauración aislada de backup. Revisar integridad de registros e imágenes.
- [ ] Verificar TLS y cabeceras reales antes de cambiar confianza o HSTS. Revisar costos y alertas.

## Documentación de proveedores consultada

- [Render, despliegues](https://render.com/docs/deploys), [health checks](https://render.com/docs/health-checks), [cron](https://render.com/docs/cronjobs), [backups](https://render.com/docs/postgresql-backups), [logs](https://render.com/docs/logging).
- [Vercel, entornos](https://vercel.com/docs/deployments/environments), [variables](https://vercel.com/docs/environment-variables), [protección](https://vercel.com/docs/deployment-protection), [cabeceras](https://vercel.com/docs/headers/request-headers), [límites](https://vercel.com/docs/functions/limitations), [logs](https://vercel.com/docs/logs).
- [Amazon S3, buenas prácticas](https://docs.aws.amazon.com/AmazonS3/latest/userguide/security-best-practices.html) y [bloqueo de acceso público](https://docs.aws.amazon.com/AmazonS3/latest/userguide/access-control-block-public-access.html). Para otro proveedor compatible, verificar sus controles equivalentes.
