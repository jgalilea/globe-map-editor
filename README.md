<div align="center">
  <img src="public/icon.svg" alt="Globe Map Editor logo" width="96">
  <h1>Globe Map Editor</h1>
  <p><strong>Turn a flat fantasy or sci-fi map into a 3D planet, then label it, chart routes and measure it, all in your browser.</strong></p>
  <p>
    <a href="https://github.com/jgalilea/globe-map-editor/actions/workflows/ci.yml"><img alt="CI and deploy" src="https://github.com/jgalilea/globe-map-editor/actions/workflows/ci.yml/badge.svg"></a>
    <img alt="Works offline" src="https://img.shields.io/badge/works-offline-2ea44f">
    <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
    <img alt="Languages: English and Spanish" src="https://img.shields.io/badge/UI-English%20%7C%20Espa%C3%B1ol-4aa3ff">
  </p>
  <p><a href="https://jgalilea.github.io/globe-map-editor/"><strong>Open the app</strong></a> · <a href="#features">Features</a> · <a href="#offline-use">Offline use</a> · <a href="#development">Development</a></p>
</div>

<p align="center">
  <img src="docs/screenshots/editor.webp" alt="The editor in flat view: a generated planet with continent, sea and city names, a dashed route showing its distance and travel time, and a highlighted kingdom with its area. Layers are on the left and settings on the right.">
</p>

## Why

Worldbuilders usually draw maps flat, but planets are round. Globe Map Editor wraps your map image around a sphere and lets you annotate it on both the flat map and the globe at once.

- **See your world as a planet.** Upload an equirectangular map and spin it as a lit 3D globe with atmosphere and stars. No map? Generate a random planet.
- **Annotate in layers.** Add names, routes and regions in layers you can show, hide, fade, reorder and rename, as in an image editor.
- **Real distances on a sphere.** Routes show their length and how long the journey takes on foot, on horseback, under sail or on a dragon. Regions show their area, and the scale follows the planet radius you choose.
- **Trace borders automatically.** The magic wand turns a continent, sea or coloured country in your image into an editable region that follows its outline.
- **Your maps stay on your device.** Everything runs in the browser, your work is saved automatically and the app works offline. It can even be a single HTML file.
- **Share it.** Export the annotated flat map or the globe as PNG, or an animated GIF of the planet spinning.
- **Desktop first, but usable on phones and tablets.**

<p align="center">
  <img src="docs/screenshots/globe.webp" alt="The same world on the globe: the route curves along the shortest path, and the kingdom and its capital are drawn on the sphere." width="800">
</p>

<sub>The world in these screenshots (Aldmere, Norvhal, the Kingdom of Vael…) is fictional, made with the app's random planet generator.</sub>

## Getting started

Open **<https://jgalilea.github.io/globe-map-editor/>**. There is nothing to install and no account.

1. Click **Upload map** (or drag an image onto the window). An equirectangular image with a 2:1 aspect ratio wraps the globe without distortion; other ratios are stretched to 2:1. To try it out first, press **Random** for a generated planet.
2. Pick a tool in the top bar (**Name**, **Route**, **Region**, **Wand**, **Measure**) and click on the map.
3. Switch between **Flat** and **Globe** at any time; every tool works in both views.
4. Your work is saved in the browser as you go. Use **Save** to keep a `.json` project file you can **Open** later or on another computer.

## Features

### Planet from an image

Upload a map, or drag it onto the window. The ideal is an equirectangular projection (2:1 ratio). Other ratios are adapted to 2:1. Without an image, a procedural planet is generated (**Random**).

Images up to 16,384 px per side, 128 megapixels and 200 MB per file are accepted.

### Flat or globe view

The **Flat** and **Globe** buttons switch views, and all tools work in both. On the globe, a compass and N/S marks show where north is, and the **rotation axis** can be shown too (optional). Globe settings cover auto-rotation and its speed, axial tilt, lighting, atmosphere and its colour, stars and the background.

### Names (T)

Continents, regions or kingdoms, cities, capitals and seas, with font, size, colour, outline, letter spacing, rotation and symbol. Quick styles set up each kind in one click.

- **Fonts**: the basic system fonts, a selection of [Google Fonts](https://fonts.google.com) suited to maps (fantasy and medieval, classic, science fiction, modern, handwritten), or any other Google font by typing its name. Fonts are downloaded from Google the first time they are used and kept for offline work. The app only contacts Google if you choose one of its fonts.
- **Symbols**: a drop-down of icons grouped by theme. The themes are basic shapes (dot, star, square), fantasy and medieval (castle, sailboat, temple, dragon…), modern (city, ship, airport, factory…), science fiction (rocket, planet, UFO, satellite…), nature (forest, volcano, lake…), and map and general (port, lighthouse, bridge, shop…). There are 69 icons in total.

### Routes (R)

Click to add points, then press Enter, double-click or right-click to finish. To edit a route:
- Drag its points.
- Drag the in-between points ◦ to add new bends.
- Alt+click a point to delete it.

Routes have optional smooth curves, an arrow and a line style (solid, dashed, dotted). By default they show their name. They can also show the **distance** and the **travel time** for a mode of travel: on foot, on horseback, by cart, sailing ship, flight or dragon, starship, or a speed you set.

On the flat map a route runs straight across the map as you see it. On the globe it takes the shortest path, and if it crosses the map's edge it continues on the other side. To cross the edge from the flat map, change the map's **centre**: use the **Centre** field at the top right, or drag the map sideways. Then draw over the old edge.

### Regions (G)

Regions are polygons with a colour fill, or transparent (opacity 0). Use them for continents, countries or kingdoms. They can show their name and **area**.

### Magic wand (W)

Click inside an area of the image (a continent, a sea, a coloured country…) to create a region that **follows the borders drawn** on the map. You can adjust the colour tolerance and the outline simplification, and choose whether holes such as lakes and text are filled. Afterwards it edits like any other region.

### Layers

By default there are four layers: Names, Routes, Regions and Continents. You can add more layers, and hide, fade, rename, reorder or delete them. Items can be moved from one layer to another.

### Scale and measuring

**Planet radius**:
- Reference sizes: Earth, Mars, Moon, small, giant.
- Units: kilometres, miles, leagues, or a custom unit.

**Scale bar**:
- Shown or hidden, with or without a background box.
- Position, size, divisions, colour and caption.

**Measure** (M):
- Distances along the drawn path and along the great circle, plus the enclosed area.
- **Calibrate the scale** from a known distance.
- Turn the measurement into a route.

Distances are calculated on the sphere along the drawn path. Areas are exact for polygons drawn on the equirectangular map (Green's theorem).

### Exact values and defaults

Every slider has a number field beside it, so you can type a value or step it with the arrows. A ↺ button returns it to its default value.

### Autosave

The uploaded map and all edits are saved in the browser (IndexedDB) and come back when you reload or reopen the site. **New** starts a map from scratch.

Actions that cannot be undone ask for confirmation: replacing your map, opening another project, starting a new one and deleting the GIF. Everything else can be undone with Ctrl+Z.

### Animated GIF

Create a GIF of the planet spinning, then download it, or delete it and make another. You can set the size, the speed (also in reverse), the frames per second, the axial tilt and the camera angle. Each GIF makes exactly one turn and loops seamlessly.

### Export

- **Map PNG**: the flat map with every visible layer and the scale bar.
- **Globe PNG**: the globe image, from either view.
- **Save**: a `.json` project with the image and the layers, to keep editing later.

### Phones and tablets

The app is designed for desktop, but works with a finger too.

On narrow screens (a phone, or a tablet in portrait):
- The layers and properties panels open as drawers from the buttons on the left of the map.
- The top bar scrolls sideways.
- In portrait, the flat map fills the height; drag sideways to see the rest.

While you draw, **Finish**, **Last point** and **Cancel** buttons appear. They stand in for Enter, removing the last point and Esc.

Pinch to zoom and drag to move the map. Touch and hold a point to delete it. Control points are bigger when you use touch. A tablet in landscape shows all three panels, as on desktop.

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="The editor on a phone: the map fills the screen, with buttons to open the layers and properties drawers." width="270">
  &nbsp;
  <img src="docs/screenshots/phone-panel.webp" alt="The properties drawer open on a phone, editing the route's colour, line, travel mode and speed, with its distance and duration." width="270">
</p>

### Keyboard shortcuts

| Key | Action |
| --- | --- |
| V | Select and edit |
| T | Add a name |
| R | Draw a route |
| G | Draw a region |
| W | Magic wand |
| M | Measure |
| Enter | Finish the route or region |
| Esc | Cancel or deselect |
| Delete / Backspace | Delete the selected item |
| Alt+click | Delete a point |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Mouse wheel | Zoom |

## Languages

The interface is available in **English** and **Spanish**. On first visit it follows the browser's language: Spanish for Spanish browsers, English for all others. You can change it in the menu in the top bar, and the choice is remembered. Changing language does not lose your work.

A language change also translates:
- The text drawn on the map (scale, distances, durations).
- The number format (1,234.5 / 1.234,5).
- The default names (the world's name, the layers…), until you rename them.

## Offline use

The app needs no server and calls no outside service, except for the Google Fonts you choose yourself. Everything is processed in the browser and your maps never leave your device.

- **Installable web app (PWA)**: after the first visit, a service worker keeps the app available offline. In Chrome or Edge you can also install it as an application (install icon in the address bar).
- **Single file**: [`globe-map-editor-offline.html`](https://jgalilea.github.io/globe-map-editor/globe-map-editor-offline.html) contains the whole app in one HTML file. It is on the published site, and in `dist/` after `npm run build`. Download it and open it with a double click, with no server and no internet.

Shared links (WhatsApp, Telegram, X, Discord…) show a preview image (`public/og-image.png`). To regenerate it and the icons after visual changes, run `npm run build && node scripts/generate-images.mjs`. If you publish at another URL, set `SITE_URL` when building.

## Development

Requires Node.js and npm.

```bash
git clone https://github.com/jgalilea/globe-map-editor.git
cd globe-map-editor
npm install
npm run dev          # development server
npm run build        # build into dist/ (website + single-file offline version)
npm test             # unit tests (Vitest)
npx playwright install chromium
npm run test:e2e     # end-to-end tests (Playwright; builds and serves the app)
npm run test:all     # typecheck + unit + build + e2e
```

The end-to-end tests also run the app on emulated phones and tablets.

Built with TypeScript, Vite, three.js, gifenc and [Tabler Icons](https://tabler.io/icons). The icons are bundled into the build, so they work offline.

### Continuous integration

On every push and pull request, `.github/workflows/ci.yml` runs:
- the type check;
- the unit tests;
- the build;
- the end-to-end tests in Chromium.

On `main` it also publishes the site to **GitHub Pages**. To enable this on a fork, go to *Settings → Pages → Source* and choose **GitHub Actions**.

## License

[MIT](LICENSE). The bundled libraries (three.js, gifenc and [Tabler Icons](https://tabler.io/icons)) are also MIT licensed; their notices are shown in the app's **Help** panel, under *Third-party licences*. Google Fonts you choose are downloaded from Google under their own licences (mostly the SIL Open Font License).
