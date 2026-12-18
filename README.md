# ATA Cocina Oculta

Prototipo React con Vite basado en el mockup original de Gemini. La interfaz original se conserva completa en `ATA Cocina Oculta.jsx` y se carga desde `src/App.jsx` sin editarla.

## Requisitos

- Node.js 22.12 o posterior (probado con Node 24.20.0)
- npm 10 o posterior

## Instalación y ejecución

```bash
npm ci
npm run dev
```

Vite mostrará la URL local (normalmente `http://localhost:5173`). Para generar la compilación de producción ejecuta `npm run build`; para previsualizarla localmente, `npm run preview`.

Para validar filtros, exportaciones y reglas de inventario/pedidos/menús ejecuta `npm test`.

## Dependencias principales

- React y React DOM 19.3.1
- Vite 8.4.4 y `@vitejs/plugin-react` 6.3.1
- Tailwind CSS 4.3.5 mediante `@tailwindcss/vite` 4.3.5
- Lucide React 1.94.0
- Recharts 3.11.3
- jsPDF 4.2.1 y jsPDF-AutoTable 5.0.9 (reportes PDF)
- ExcelJS Community 5.3.0 (reportes `.xlsx` editables)

Las dependencias están fijadas a versiones exactas y `package-lock.json` debe mantenerse junto a `package.json`.

## Alcance y limitaciones

- Es un prototipo de demostración: el inicio de sesión usa credenciales visibles en el código (`admin@atacocina.com` / `ata2026`) y no es autenticación segura.
- Catálogo, menús, pedidos, configuración, historial y estado de sesión usan `localStorage`; los cambios son locales a cada navegador y no se sincronizan.
- Las fotografías cargadas desde el dispositivo se guardan como datos locales en el navegador. No existe servicio de almacenamiento.
- Los datos iniciales son demostrativos. WhatsApp y las fotografías de Unsplash dependen de servicios externos.
- No se añadieron backend, base de datos ni variables de entorno.
- No se ha desplegado ni publicado la aplicación.
- Los reportes separan los pedidos de demostración de los pedidos creados en este navegador. Solo los pedidos `Entregado` cuentan como ingresos; costos, gastos y utilidad aparecen únicamente cuando existen datos completos.
- Las exportaciones PDF y Excel usan los filtros activos de periodo y origen de datos. El JSON se conserva como alternativa técnica.
- No existe una fuente contable de costos/gastos en el mockup; por ello no se inventan valores ni utilidad.
- Inventario, pedidos y menús usan un esquema agregado `ata_workflow_v2` en `localStorage`. Los datos `v1` se migran al primer inicio sin borrar sus claves antiguas; los saldos previos se conservan como apertura, incluso cuando tienen diferencias.
- Las reservas se derivan de pedidos activos. Una entrega actualiza cantidades vendidas una sola vez; cancelaciones y ajustes quedan en el historial de movimientos. Las correcciones de pedidos entregados exigen un motivo.
- Los menús publicados guardan una instantánea por versión. Editar un publicado crea un borrador de una versión nueva; editar uno pendiente de autorización invalida la solicitud para volver a requerir autorización.
- Las pruebas cubren 16 reglas de flujo y 7 de reportes/exportaciones (`npm test`: 23 aprobadas).
- `npm audit` no pudo consultar el registro npm en la última ejecución por un error DNS (`ENOTFOUND registry.npmjs.org`); no se pudo confirmar el estado actual de avisos.
- El build termina correctamente, aunque Vite advierte que algunos chunks superan 500 kB minificados. La verificación visual se realizó en escritorio para portada y menú público; no se generó una captura de móvil ni se verificó visualmente todo el flujo administrativo.
