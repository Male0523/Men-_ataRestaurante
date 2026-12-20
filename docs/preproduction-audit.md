# Auditoría de preproducción de ATA Cocina Oculta

## Alcance y conclusión

Base `479b7386b717abd3b312ce9e385752e552137d69`, rama `feature/production-infrastructure`. La auditoría se realizó en `feature/preproduction-audit`, creada directamente desde esa base. No se desplegó ni se accedió a servicios de producción. No se leyeron archivos `.env` ni se modificaron credenciales, datos operativos o imágenes.

Las pruebas locales pasan. Se corrigieron vías de acceso y límites de solicitudes, una incompatibilidad de edición de menús y el manejo de fallos de almacenamiento. La preparación para staging queda condicionada a verificar la cadena de proxies y configurar el límite de confianza antes de habilitar tráfico. La aptitud para producción requiere las verificaciones externas de la lista final.

## Arquitectura y componentes

React y Vite consumen la API Django REST Framework. Django mantiene sesiones y datos operativos en PostgreSQL. La función Node de Vercel reenvía la API a Render, con cookies y CSRF. WhiteNoise sirve los estáticos de Django y S3 compatible almacena las imágenes en producción. Un comando activa menús programados. No se provisionaron recursos.

| Área | Evidencia y alcance |
| --- | --- |
| Autenticación y usuarios | `accounts/views.py`, `login_guard.py`, `middleware.py` y `services.py` controlan sesiones, intentos por cuenta/IP, cambio obligatorio, permisos de superadministración, revocación y auditoría. Pruebas de seguridad, gestión de usuarios y acceso al administrador en PostgreSQL. |
| Catálogo e imágenes | `catalog/serializers.py` usa `ImageField`; `catalog/views.py` valida permisos administrativos y devuelve 503 ante fallos de almacenamiento. Las pruebas usan almacenamiento simulado/local. |
| Menús | `menus/services.py`, `public.py` y `views.py` conservan versiones, autorizaciones y snapshots. La consulta pública filtra fecha, autorización y estado publicado. PUT y PATCH siguen la ruta de versionado. |
| Pedidos e inventario | `orders/services.py` y `inventory/services.py` usan transacciones y bloqueos de filas para existencias, reservas, entregas y correcciones. El pedido público exige CSRF, valida precios y existencias en el servidor y usa clave de idempotencia. WhatsApp se construye en `src/orders-api.js` después de recibir el comprobante y no confirma el pedido. |
| Reportes | `reports/views.py` consulta entregas vigentes por fecha de entrega en Bogotá. Incluye pedidos manuales y conserva valores financieros desconocidos como nulos. `src/reports-api.js` consume esa respuesta; `src/reporting.js` genera PDF y Excel y prepara el JSON del mismo reporte. |
| Proxy y despliegue | `server/backend-proxy.js`, `vercel.json`, `config/settings.py` y `config/infrastructure_views.py` definen reenvío, configuración segura y salud con consulta SQL. `docs/production-deployment.md` contiene los pasos de Render, cron, migración y rollback. |

## Hallazgos y correcciones

No se identificaron hallazgos críticos en el alcance local. Las comprobaciones no sustituyen una prueba de penetración ni verifican servicios externos.

| Gravedad | Componente y evidencia | Estado |
| --- | --- | --- |
| Alta | `config/urls.py` exponía el login de DRF fuera del límite compartido; el formulario de Django Admin tampoco usaba ese límite. | Corregido. Se retiró la ruta DRF sin uso y Admin usa `accounts/admin_auth.py`. Pruebas verifican límite compartido y CSRF. |
| Alta | Los límites públicos dependían de caché por proceso y de la identificación de IP de DRF. Una cabecera reenviada manipulable podía evadir el límite. | Corregido en `accounts/public_throttle.py`, `orders/views.py` e `inventory/views.py`. Los contadores pseudónimos se guardan en PostgreSQL con bloqueo de fila y las cabeceras solo se usan si se configuran saltos verificados. Requiere migración `accounts/0004`. |
| Media | `orders/views.py` permitía crear pedidos anónimos desde formularios sin CSRF. | Corregido con validación CSRF explícita y prueba sin token. La API pública sigue abierta a clientes legítimos y no sustituye un control contra abuso en el borde. |
| Media | PUT en `menus/views.py` seguía la escritura anidada predeterminada y podía fallar o evitar el flujo de versiones. | Corregido mediante validación y ruta de versionado existente. Prueba de conservación de la versión publicada. |
| Media | `catalog/views.py` podía devolver detalles internos o error 500 si fallaba S3 al guardar una fotografía. | Corregido con respuesta 503 genérica para errores de almacenamiento; prueba con fallo simulado. |
| Media | `config/settings.py` requiere confirmar TLS y la cadena de IP de Render/Vercel. Un salto incorrecto puede permitir suplantación o agrupar a todos los clientes. | Pendiente de staging. Mantener `LOGIN_TRUSTED_PROXY_HOPS=0` hasta verificar la cadena, restringir acceso directo y comprobar límites con varios clientes. El origen compartido puede reducir el cupo efectivo. |
| Baja | Vite advierte paquetes de más de 500 kB y `check --deploy` señala HSTS en cero. | Pendiente. Evaluar división de paquetes y activar HSTS gradualmente después de comprobar HTTPS. |

Los límites de solicitudes no impiden ataques distribuidos. En staging verificar protección del borde, capacidad y alertas. Las solicitudes pendientes reservan disponibilidad según las reglas actuales. La caducidad automática de pedidos requeriría una decisión de negocio y no se implementó.

## PostgreSQL y pruebas

Se usó un clúster PostgreSQL 18 temporal, escuchando solo en `127.0.0.1`, con bases de auditoría independientes. El servidor temporal se detuvo al finalizar. No se eliminó ninguna base de datos. La instalación limpia de las migraciones se verificó en `test_ata_audit_final`. Los datos sintéticos permanecen en el directorio temporal del clúster.

- `manage.py check` correcto, `makemigrations --check --dry-run` sin cambios y `showmigrations` con todas las migraciones aplicadas. `reports` no tiene migraciones propias. Las claves foráneas protegidas, restricciones únicas y controles de no negatividad se revisaron en los modelos.
- `manage.py test` con PostgreSQL aislado: 103 aprobadas, 0 fallidas. Incluye seguridad, permisos, pedidos, inventario, reservas, reversión de entregas, snapshots y reportes.
- `orders/test_preproduction_flow.py` recorre publicación, preparación, pedido público con CSRF, reintento, entrega repetida, reserva manual, reporte y cancelación. Comprueba ingresos y movimientos sin duplicar.
- `menus/test_scheduling_concurrency.py` ejecuta dos activaciones simultáneas sobre PostgreSQL. Solo una publica y registra el evento; los menús futuros y retirados mantienen su estado. La lógica usa la fecha local de Bogotá y bloqueos de fila. No se configuró un cron real.
- `check --deploy` con configuración sintética de producción terminó sin errores y con advertencia W004 por HSTS en cero. `collectstatic` con WhiteNoise terminó correctamente en un directorio temporal.
- `npm.cmd test`: 105 aprobadas, 0 fallidas. Se verificaron filtros, datos y exportaciones PDF, Excel y JSON, y el proxy con JSON, multipart, cookies y respuestas 429. PDF y Excel se inspeccionaron como archivos generados en pruebas; JSON se validó por serialización.
- `npm.cmd run build` correcto, con advertencias de tamaño. `git diff --check` correcto.
- `npm audit` sin vulnerabilidades notificadas. `pip check` sin dependencias rotas, con advertencia de una distribución local inválida `~ip` en el entorno virtual. Se consultó OSV para las versiones fijadas de los requisitos Python sin coincidencias. Estas consultas son puntuales y no garantizan ausencia de vulnerabilidades.
- El escaneo de patrones conocidos de claves privadas y tokens en archivos de texto versionables no encontró candidatos. Se excluyeron `.env`, binarios y archivos de bloqueo. No sustituye un detector de secretos con historial completo.

## Programación y fechas

`activate_scheduled_menus` llama a `activate_due_menus`. La función usa `America/Bogota`, verifica autorización y hora, bloquea filas y no vuelve a activar publicaciones retiradas. La consulta pública conserva activación de respaldo. Configurar y observar un cron real solo después de aprobar staging.

## Imágenes

Se inspeccionaron los archivos locales sin moverlos ni sobrescribirlos. Las referencias pueden encontrarse en `Dish.image`, snapshots de menú y pedidos. No se consultó la base operativa para verificar referencias concretas.

| Ruta relativa a `backend/media/` | Formato | Bytes | SHA-256 |
| --- | --- | ---: | --- |
| `dishes/2026/12/ATA-Menu-2026-12-18-v2-square.png` | PNG | 654772 | `1DDC90E6BDC7BC565568C797ADCDC5875CF01FDDA4504B57FB294F8747344ED3` |
| `dishes/2026/12/lomito_en_julianas.jpg` | JPEG | 39322 | `64B498B136FF9BF7E217967488E2C07B4B4B43E765076EBE50EBC9A1E85F755B` |

Desarrollo usa almacenamiento local y producción configura S3 sin URLs firmadas temporales. Las referencias `/media/dishes/` tienen redirección de compatibilidad. Las URLs absolutas antiguas requieren revisión individual en una copia autorizada. No se subieron objetos ni se verificaron permisos reales del bucket.

Para una migración futura, conservar originales y generar un manifiesto de rutas, tamaños y SHA-256. Revisar referencias en una copia aislada, copiar conservando claves y descargar los objetos para comparar hashes de contenido. Verificar URLs y snapshots antes de habilitar tráfico. Los ETag no garantizan SHA-256.

## Proxy e infraestructura

El proxy conserva método, consulta, cuerpo, CSRF, cookies y cada `Set-Cookie`; devuelve códigos y `Retry-After` y evita caché compartida. La prueba multipart conserva bytes y límite de separación. No reenvía credenciales de autorización arbitrarias ni publica `BACKEND_ORIGIN` en el cliente. Se verificaron respuestas simuladas, no una conexión real entre Vercel y Render.

Vite tiene deshabilitada la lectura automática de archivos de entorno locales. Las variables necesarias para el servidor se configuran en el entorno del proveedor. Django se ejecutó con la carga de dotenv deshabilitada durante la auditoría.

La configuración de Render propuesta usa Gunicorn, WhiteNoise, PostgreSQL y `/health/` con `SELECT 1`. Las migraciones deben ejecutarse una sola vez en un paso previo controlado. Los valores de localhost se limitan al desarrollo y pruebas. Verificar en staging los hosts, orígenes CSRF, cookies seguras, TLS, cabeceras de proxy, tamaño máximo de carga y límites del plan.

## Respaldo y recuperación

Se creó un `pg_dump --format=custom` de una base aislada con una categoría sintética. `pg_restore --list` pudo inspeccionarlo y la restauración en otra base aislada con `--no-owner --no-privileges --exit-on-error` terminó correctamente. Ambas bases devolvieron una fila de la categoría de prueba. El archivo temporal mide 103436 bytes y su SHA-256 es `08A86FCA4352965C352ABBE7B94697A7876FDD93F597F3BBAFF13D563C0863FF`.

Esto verifica el procedimiento local, con datos sintéticos. No existe evidencia de un respaldo externo automatizado ni de restauración de datos operativos. Configurar recuperación a un punto en el tiempo, exportaciones cifradas independientes, copias multimedia, retención aprobada, alertas y simulacros. La propuesta de retención está en `production-deployment.md`. Restaurar siempre en una instancia aislada y comprobar migraciones, conteos, relaciones y snapshots antes de decidir la recuperación del servicio.

## Lista de salida

- [ ] Aprobar el alcance de staging y configurar secretos exclusivamente en el gestor del proveedor.
- [ ] Verificar TLS, hosts, CSRF, cookies, cadena de IP y acceso directo al backend. Ajustar confianza solo con evidencia y probar límites desde clientes distintos.
- [ ] Configurar PostgreSQL, permisos mínimos, backups externos y alertas. Ensayar restauración aislada y rollback compatible con el esquema.
- [ ] Copiar y verificar imágenes por hash, permisos públicos de lectura y referencias históricas.
- [ ] Ejecutar migraciones controladas en staging y comprobar salud, estáticos y acceso administrativo.
- [ ] Probar Vercel y Render reales con login, logout, CSRF, multipart, menú público, pedidos, inventario, reportes y WhatsApp.
- [ ] Configurar cron y alertas, comprobar zona horaria y activación sin duplicados.
- [ ] Verificar protección contra abuso, capacidad y política de pedidos pendientes con el responsable.
- [ ] Revisar HSTS y `check --deploy` con configuración real antes de autorizar producción.
