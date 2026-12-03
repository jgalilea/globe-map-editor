# 🌍 Globe Map Editor

Aplicación web que convierte la imagen de un mapa (fantasía, ciencia ficción…) en un **planeta 3D** y permite anotarlo por capas.

## Funcionalidades

- **Planeta a partir de una imagen**: sube un mapa (o arrástralo a la ventana). Lo ideal es la proyección equirectangular (proporción 2:1); otras proporciones se adaptan a 2:1. Sin imagen, se genera un planeta procedural (🎲 Aleatorio).
- **Vista plana o globo**: botones 🗺 Plano / 🌍 Globo. Todas las herramientas funcionan en ambas vistas. En el globo, una brújula y las marcas N/S indican dónde está el norte, y se puede mostrar el **eje de rotación** (opcional).
- **Nombres** (T): continentes, regiones/reinos, ciudades, capitales y mares, con fuente, tamaño, color, contorno, espaciado, rotación y símbolo.
  - **Fuentes**: las básicas del sistema, una selección de [Google Fonts](https://fonts.google.com) para mapas (fantasía y medieval, clásicas, ciencia ficción, modernas, manuscritas) o cualquier otra escribiendo su nombre. Se descargan de Google la primera vez que se usan y quedan guardadas para trabajar sin conexión. Solo se contacta con Google si eliges una de sus fuentes.
  - **Símbolos**: un desplegable con iconos agrupado por temática: básicos (punto, estrella, cuadrado), fantasía y medieval (castillo, velero, templo, dragón…), moderno (ciudad, barco, aeropuerto, fábrica…), ciencia ficción (cohete, planeta, OVNI, satélite…), naturaleza (bosque, volcán, lago…) y mapa y general (puerto, faro, puente, tienda…). 69 iconos en total.
- **Rutas** (R): clic para añadir puntos y Intro, doble clic o clic derecho para terminar. Para editarlas, arrastra los vértices o los puntos intermedios ◦, que añaden giros nuevos; Alt+clic borra un punto. Tienen curvas suaves opcionales, flecha y estilo de trazo. Por defecto muestran su nombre; opcionalmente, la **distancia** y la **duración** según el medio de transporte (a pie, caballo, barco, dragón, nave… o la velocidad que indiques). En el plano, la ruta va recta por el mapa tal como la ves; en el globo toma el camino más corto, y si cruza el borde del mapa continúa por el otro lado. Para cruzar el borde desde el plano, cambia el **centro** del mapa (campo «Centro» arriba a la derecha, o arrastra el mapa hacia los lados) y dibuja por encima del antiguo borde.
- **Regiones** (G): polígonos con relleno de color o transparentes (opacidad 0) para continentes, países o reinos, con nombre y **superficie**.
- **Varita** (W): clic dentro de una zona de la imagen (un continente, un mar, un país coloreado…) y crea una región que **sigue los bordes dibujados** en el mapa. Se ajustan la tolerancia de color, la simplificación del contorno y si se rellenan huecos (lagos, textos). Después se edita como cualquier región.
- **Capas**: Continentes, Regiones, Rutas y Nombres por defecto. Puedes añadir más capas, ocultarlas, cambiar su opacidad, renombrarlas, reordenarlas o borrarlas, y mover elementos de una capa a otra.
- **Escala**: radio del planeta (con valores de referencia), unidades en km, millas, leguas o una unidad personalizada, y barra de escala personalizable: visible u oculta, con o sin recuadro de fondo, posición, tamaño, divisiones, color y texto. La herramienta **Medir** (M) calcula distancias (por el recorrido y en línea ortodrómica) y el área, sirve para **calibrar la escala** con una distancia conocida y puede convertir la medición en una ruta.
- **Valores exactos y predeterminados**: cada slider tiene al lado un campo numérico para escribir el valor o ajustarlo con las flechas, y un botón ↺ para volver a su valor predeterminado.
- **Guardado automático**: el mapa subido y todas las ediciones se guardan en el navegador (IndexedDB) y se recuperan al recargar o volver a abrir la web. «✚ Nuevo» empieza un mapa desde cero. Las acciones que no se pueden deshacer (sustituir tu mapa, abrir otro proyecto, empezar uno nuevo, borrar el GIF) piden confirmación; el resto se deshace con Ctrl+Z.
- **GIF animado** del planeta girando (se puede descargar o eliminar y generar otro): tamaño, velocidad (también en sentido inverso), fotogramas por segundo, inclinación del eje y ángulo de la cámara. Cada GIF da exactamente una vuelta y se repite sin cortes.
- **Exportación**: mapa plano en PNG con todas las ediciones y la escala, imagen del globo (desde cualquier vista), y proyecto `.json` (guarda la imagen y las capas) para seguir editando después.
- Deshacer y rehacer (Ctrl+Z / Ctrl+Y).
- **Móvil y tablet**: pensada para escritorio, pero también se usa con el dedo. En pantallas estrechas (móvil o tablet en vertical) los paneles de capas y propiedades se abren como cajones con los botones de la izquierda del mapa, y la barra superior se desplaza hacia los lados. Mientras dibujas aparecen los botones **Terminar**, **Último punto** y **Cancelar** (equivalen a Intro, quitar el último punto y Esc). Se pellizca para hacer zoom, se arrastra para mover el mapa, se mantiene pulsado un punto para borrarlo, y los puntos de control son más grandes al tocar. En tablet horizontal se ven los tres paneles como en el escritorio.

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

## Idiomas

La interfaz está en **español** e **inglés**. Al abrirla por primera vez usa el idioma del navegador (español si es español, inglés en los demás casos) y se puede cambiar en el menú de la barra superior; la elección se recuerda. Al cambiar de idioma no se pierde el trabajo. También se traducen los textos que se dibujan en el mapa (escala, distancias y duraciones), el formato de los números (1.234,5 / 1,234.5) y los nombres por defecto («Mi mundo», capas…) mientras no los cambies.

Tecnologías: TypeScript, Vite, three.js, gifenc y [Tabler Icons](https://tabler.io/icons) (incluidos en el build, funcionan sin conexión).

## GitHub Actions

`.github/workflows/ci.yml` ejecuta en cada push y pull request la comprobación de tipos, los tests unitarios, el build y los tests e2e en Chromium. En `main`, además, publica la web en **GitHub Pages**. Para activarlo, ve a *Settings → Pages → Source* y elige **GitHub Actions**.
