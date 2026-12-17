# ATA Cocina Oculta

Prototipo React con Vite basado en el mockup original de Gemini. La interfaz original se conserva completa en `ATA Cocina Oculta.jsx` y se carga desde `src/App.jsx` sin editarla.

## Requisitos

- Node.js 20.19 o posterior (probado con Node 24.20.0)
- npm 10 o posterior

## Instalación y ejecución

```bash
npm ci
npm run dev
```

Vite mostrará la URL local (normalmente `http://localhost:5173`). Para generar la compilación de producción ejecuta `npm run build`; para previsualizarla localmente, `npm run preview`.

## Dependencias principales

- React y React DOM 19.3.1
- Vite 8.4.4 y `@vitejs/plugin-react` 6.3.1
- Tailwind CSS 4.3.5 mediante `@tailwindcss/vite` 4.3.5
- Lucide React 1.94.0
- Recharts 3.11.3

Las dependencias están fijadas a versiones exactas y `package-lock.json` debe mantenerse junto a `package.json`.

## Alcance y limitaciones

- Es un prototipo de demostración: el inicio de sesión usa credenciales visibles en el código (`admin@atacocina.com` / `ata2026`) y no es autenticación segura.
- Catálogo, menús, pedidos, configuración, historial y estado de sesión usan `localStorage`; los cambios son locales a cada navegador y no se sincronizan.
- Las fotografías cargadas desde el dispositivo se guardan como datos locales en el navegador. No existe servicio de almacenamiento.
- Los datos iniciales son demostrativos. WhatsApp y las fotografías de Unsplash dependen de servicios externos.
- No se añadieron backend, base de datos ni variables de entorno.
- No se ha desplegado ni publicado la aplicación.
