# 🌍 Globe Map Editor

Aplicación web que convierte la imagen de un mapa (fantasía, ciencia ficción…) en un **planeta 3D** y permite anotarlo por capas.

## Funcionalidades

- **Planeta a partir de una imagen**: sube un mapa (o arrástralo a la ventana). Lo ideal es la proyección equirectangular (proporción 2:1); otras proporciones se adaptan a 2:1. Sin imagen, se genera un planeta procedural (🎲 Aleatorio).
- **Vista plana o globo**: botones 🗺 Plano / 🌍 Globo. Todas las herramientas funcionan en ambas vistas.
- **Nombres** (T): continentes, regiones/reinos, ciudades, capitales y mares, con fuente, tamaño, color, contorno, espaciado, rotación y símbolo.
- **Rutas** (R): clic para añadir puntos y Intro, doble clic o clic derecho para terminar. Para editarlas, arrastra los vértices o los puntos intermedios ◦, que añaden giros nuevos; Alt+clic borra un punto. Tienen curvas suaves opcionales, flecha y estilo de trazo. Muestran la **distancia** y la **duración** según el medio de transporte (a pie, caballo, barco, dragón, nave… o la velocidad que indiques).
- **Regiones** (G): polígonos con relleno de color o transparentes (opacidad 0) para continentes, países o reinos, con nombre y **superficie**.
- **Capas**: Continentes, Regiones, Rutas y Nombres por defecto. Puedes añadir más capas, ocultarlas, cambiar su opacidad, renombrarlas, reordenarlas o borrarlas, y mover elementos de una capa a otra.
- **Escala**: radio del planeta (con valores de referencia), unidades en km, millas, leguas o una unidad personalizada, y barra de escala. La herramienta **Medir** (M) calcula distancias (por el recorrido y en línea ortodrómica) y el área, sirve para **calibrar la escala** con una distancia conocida y puede convertir la medición en una ruta.
- **GIF animado** del planeta girando: tamaño, velocidad (también en sentido inverso), fotogramas por segundo, inclinación del eje y ángulo de la cámara. Cada GIF da exactamente una vuelta y se repite sin cortes.
- **Exportación**: mapa plano en PNG con todas las ediciones y la escala, imagen del globo, y proyecto `.json` (guarda la imagen y las capas) para seguir editando después.
- Deshacer y rehacer (Ctrl+Z / Ctrl+Y).

Las distancias se calculan sobre la esfera siguiendo el trazado dibujado. Las áreas se calculan con exactitud para polígonos dibujados sobre el mapa equirectangular (teorema de Green).

## Uso sin conexión

La app no usa ningún servidor ni recurso externo: todo se procesa en el navegador y tus mapas no salen de tu equipo.

- **Web instalable (PWA)**: después de la primera visita, un service worker guarda la app y funciona sin conexión. En Chrome o Edge también puedes instalarla como aplicación (icono de instalar en la barra de direcciones).
- **Un solo archivo**: `globe-map-editor-offline.html` (en la web publicada o en `dist/` tras `npm run build`) contiene toda la app en un único HTML. Descárgalo y ábrelo con doble clic, sin servidor ni internet.

Al compartir el enlace (WhatsApp, Telegram, X, Discord…) se muestra una vista previa con imagen (`public/og-image.png`). Para regenerarla junto a los iconos tras cambios visuales: `npm run build && node scripts/generate-images.mjs`. Si publicas en otra URL, define `SITE_URL` al construir.

## Desarrollo

```bash
npm install
npm run dev          # servidor de desarrollo
npm run build        # build en dist/ (web + versión offline de un solo archivo)
npm test             # tests unitarios (Vitest)
npx playwright install chromium
npm run test:e2e     # tests end-to-end (Playwright, construye y sirve la app)
npm run test:all     # typecheck + unitarios + build + e2e
```

Tecnologías: TypeScript, Vite, three.js y gifenc.

## GitHub Actions

`.github/workflows/ci.yml` ejecuta en cada push y pull request la comprobación de tipos, los tests unitarios, el build y los tests e2e en Chromium. En `main`, además, publica la web en **GitHub Pages**. Para activarlo, ve a *Settings → Pages → Source* y elige **GitHub Actions**.
