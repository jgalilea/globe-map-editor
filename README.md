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
  <img src="docs/screenshots/editor.webp" alt="The editor in flat view: a generated planet with continent, sea and city names, a highlighted kingdom with its area, and a selected dashed route showing its distance and travel time. Layers are on the left, the tools in the top bar, and the route's properties on the right.">
</p>

## Why

Worldbuilders usually draw maps flat, but planets are round. Globe Map Editor wraps your map image around a sphere and lets you annotate it on both the flat map and the globe at once.

- **See your world as a planet.** Upload an equirectangular map and spin it as a lit 3D globe with atmosphere and stars. No map? Generate a random planet.
- **Annotate in layers.** Add names, routes and regions in layers you can show, hide, fade, lock, reorder and rename, as in an image editor. Select several items at once, duplicate them, copy and paste.
- **Real distances on a sphere.** Routes show their length and how long the journey takes on foot, on horseback, under sail or on a dragon. Regions show their area, and the scale follows the planet radius you choose.
- **Trace borders automatically.** The magic wand turns a continent, sea or coloured country in your image into an editable region that follows its outline.
- **Your maps stay on your device.** Everything runs in the browser, your work is saved automatically and the app works offline. It can even be a single HTML file.
- **Share it.** Export the annotated flat map, or just an area of it, as PNG or as SVG to keep working on it in a vector editor, the globe as PNG, or an animated GIF of the planet spinning.
- **Desktop first, but usable on phones and tablets.**

<p align="center">
  <img src="docs/screenshots/globe.webp" alt="The same world on the globe: the route curves along the shortest path, and the kingdom and its capital are drawn on the sphere. The Planet tab on the right shows the globe settings." width="800">
</p>

<sub>The world in these screenshots (Aldmere, Norvhal, the Kingdom of Vael…) is fictional, made with the app's random planet generator.</sub>

## Getting started

Open **<https://jgalilea.github.io/globe-map-editor/>**. There is nothing to install and no account.

1. Click **Upload map** (or drag an image onto the window). An equirectangular image with a 2:1 aspect ratio wraps the globe without distortion; other ratios are stretched to 2:1. To try it out first, choose **File → Random planet**.
2. Pick a tool in the top bar (**Name**, **Route**, **Region**, **Wand**, **Measure**) and click on the map.
3. Switch between **Flat** and **Globe** with the buttons at the top left of the map, at any time; every tool works in both views.
4. Your work is saved in the browser as you go. Use **File → Save project** (Ctrl+S) to keep a `.json` project file you can open later or on another computer with **File → Open project…** (Ctrl+O).

## The screen

- **Top bar**: the world's name, the **File** menu and **Upload map** on the left; the tools, undo and redo in the middle; the **Export** menu, **Settings** (gear: theme and language) and **Help** (?) on the right.
- **Left panel**: the layers and what each one holds.
- **Map**: the **Flat** / **Globe** switch at the top left, with the options of the current tool below it (the name type, or the wand's tolerance); the map **Centre** and the button that fits the view at the top right; a one-line hint at the bottom.
- **Right panel**, in two tabs:
  - **Properties**: whatever is selected, or the measurement while you measure. With nothing selected it says how to start.
  - **Planet**: scale and units, the globe settings and the GIF animation.

## Features

### Planet from an image

Upload a map, or drag it onto the window. The ideal is an equirectangular projection (2:1 ratio). Other ratios are adapted to 2:1. Without an image, a procedural planet is generated (**File → Random planet**).

Images up to 16,384 px per side, 128 megapixels and 200 MB per file are accepted.

### Flat or globe view

The **Flat** and **Globe** buttons switch views, and all tools work in both. On the globe, a compass and N/S marks show where north is, and the **rotation axis** can be shown too (optional). The globe settings, in the **Planet** tab, cover auto-rotation and its speed, axial tilt, lighting, atmosphere and its colour, stars and the background.

### Names (T)

Continents, regions or kingdoms, cities, capitals and seas, with font, size, colour, outline, letter spacing, rotation, **curve** (bent into an arc, up or down, for seas and mountain ranges) and symbol. Choose the **Name type** over the map before you click, or use the quick styles in its properties afterwards.

- **Fonts**: the basic system fonts, a selection of [Google Fonts](https://fonts.google.com) suited to maps (fantasy and medieval, classic, science fiction, modern, handwritten), or any other Google font by typing its name. Fonts are downloaded from Google the first time they are used and kept for offline work. The app only contacts Google if you choose one of its fonts.
- **Symbols**: a drop-down of icons grouped by theme. The themes are basic shapes (dot, star, square), fantasy and medieval (castle, sailboat, temple, dragon…), modern (city, ship, airport, factory…), science fiction (rocket, planet, UFO, satellite…), nature (forest, volcano, lake…), and map and general (port, lighthouse, bridge, shop…). There are 69 icons, plus the three basic shapes.

### Routes (R)

Click to add points, then press Enter, double-click or right-click to finish. To edit a route:
- Drag its points.
- Drag the in-between points ◦ to add new bends.
- Alt+click a point to delete it.

Routes have optional smooth curves, an arrow and a line style (solid, dashed, dotted). By default they show their name; with **Text along the route** it follows the line, as a river's name does. They can also show the **distance** and the **travel time** for a mode of travel: on foot, on horseback, by cart, sailing ship, flight or dragon, starship, or a speed you set.

On the flat map a route runs straight across the map as you see it. On the globe it takes the shortest path, and if it crosses the map's edge it continues on the other side. To cross the edge from the flat map, change the map's **centre**: use the **Centre** field at the top right, or drag the map sideways. Then draw over the old edge.

### Regions (G)

Regions are polygons with a colour fill, or transparent (opacity 0). Use them for continents, countries or kingdoms. They can show their name and **area**, in the font, size and colour you choose (the same fonts as names, Google Fonts included).

The name goes in the middle of the region. To move it (for example, when a continent's name covers the regions inside it), select the region and drag its name; **Centre name** in its properties puts it back. Moving the region takes the name along. There is no limit on the number of points; the magic wand keeps its outlines to 400 points at most.

#### Magnet: shared borders without gaps

While you draw a route or a region, or drag one of its points, the point **sticks** to the nearest vertex or edge of another route or region (a pink ring shows where), also in a locked layer. Place two points in a row on the same border and the vertices between them are added for you, the shorter way round. A region that starts and ends on the same border is closed along it. So a kingdom follows its continent's coast, and two neighbouring kingdoms share one border, without clicking every point.

Turn the **Magnet** off over the map while the route or region tool is active, or hold **Alt** for a single point.

### Magic wand (W)

Click inside an area of the image (a continent, a sea, a coloured country…) to create a region that **follows the borders drawn** on the map. Over the map you can adjust the colour tolerance and the outline simplification, and choose whether holes such as lakes and text are filled. Afterwards it edits like any other region.

### Layers

By default there are four layers: Names, Routes, Regions and Continents. You can add more with **+ Layer**, and hide, fade, rename, reorder or delete them. Click a layer to make it active: new items go into it, and its opacity shows. The move and delete buttons appear when you point at a layer. Items can be moved from one layer to another.

**Lock** a layer (the padlock next to its opacity) so its items can't be picked or moved on the map by mistake, for example the continents while you draw the regions inside them. A locked layer shows a padlock; its items can still be chosen in the layer list to change their properties.

To find an item, type part of its name in the **search box** above the layers (case and accents don't matter): only what matches is listed, and Enter selects all of it. **Double-click** an item in the list, press **F**, or use the **Show it on the map** button in its properties to bring the map or the globe to it.

### Selecting several, copy and paste

- **Shift+click** adds an item to the selection or takes it out; **Shift+drag** on an empty spot selects everything inside a rectangle; **Ctrl+A** selects every item you can pick. In the layer list, Shift or Ctrl+click adds too.
- With several selected, drag any of them to move them all, give them **one colour**, move them to another layer (if they are the same kind), or delete them together.
- **Duplicate** (Ctrl+D) puts a copy next to the original. **Copy** (Ctrl+C), **cut** (Ctrl+X) and **paste** (Ctrl+V): with the pointer over the map the copies go there, keeping their shape; otherwise next to the originals.
- The **colour picker** opens beside the colour box, with a hex code field, an eyedropper (in browsers that have one), quick colours and your **recent colours**: the last 8 you chose, kept in this browser.
- **Copy style** (brush button, Ctrl+Alt+C) takes how an item looks: colours, sizes, font, symbol, line and fill. Select one or more items of the same kind and **Paste style** (Ctrl+Alt+V) gives it to them, keeping their own text, name and place. One undo takes the whole paste back.
- On touch screens, the **Select several** button in the properties makes each tap add or remove an item, and dragging on an empty spot draws the rectangle. Duplicate and Copy are buttons there too, and Paste appears when nothing is selected.

### Grid of meridians and parallels

In **Planet → Grid**, turn on lines of longitude and latitude every 5°, 10°, 15°, 20°, 30° or 45°, with their degrees written along the equator and the prime meridian. The equator and the prime meridian are drawn a little thicker. Choose the colour and opacity. The grid is part of the map: it shows on the flat map and the globe, and in the PNG and GIF exports.

### Title and legend

In **Planet → Title and legend**, add a title box (the project's name, or your own text, with a subtitle) and a legend. The legend fills itself in from the map: one entry per symbol (named after its name type, such as Capital or City, or the symbol), per route style and per region colour; several routes or regions sharing a style take their layer's name. Hide an entry or rename it in the list. Both boxes share a font, size, colours and a frame (none, simple or double), and they appear in the PNG, SVG and area exports and over the flat map, where you drag them into place. They are not drawn on the globe.

### Scale and measuring

Scale and units are in the **Planet** tab. **Planet radius**:
- Reference sizes: Earth, Mars, Moon, small, giant.
- Units: kilometres, miles, leagues, or a custom unit.

**Scale bar**:
- Shown or hidden, with or without a background box.
- Position, size, divisions, colour and caption.

**Measure** (M), shown in the **Properties** tab while you measure:
- Distances along the drawn path and along the great circle, plus the enclosed area.
- **Calibrate the scale** from a known distance.
- Turn the measurement into a route.

Distances are calculated on the sphere along the drawn path. Areas are exact for polygons drawn on the equirectangular map (Green's theorem).

### Exact values and defaults

Every slider has a number field beside it, so you can type a value or step it with the arrows. A ↺ button returns it to its default value.

### Autosave

The uploaded map and all edits are saved in the browser (IndexedDB) and come back when you reload or reopen the site. **File → New map** starts a map from scratch.

**Everything stays in this browser on this device; nothing is uploaded.** A browser may delete a site's data when disk space runs low, when you clear browsing data, or (Safari) after some days without a visit. So:

- After your first change, the app asks the browser to keep its data (persistent storage). Chrome and Edge decide by themselves; Firefox may ask you.
- The first time you edit, a notice says that the work is only in this browser, with a **Save project now** button.
- After 50 changes without downloading the project, and every 100 more, it reminds you again. Downloading the project (**File → Save project**, Ctrl+S) or opening one from a file resets the count.
- The help (**?**) explains this under *Where your work is kept*.

The `.globe.json` project file is the real backup: keep it wherever you like, and **File → Open project** brings it back here or on another device.

Actions that cannot be undone ask first, in the app's own dialog: replacing your map, opening another project, starting a new one, deleting a saved version and deleting the GIF. Deleting a layer that has items asks too. Everything else can be undone with Ctrl+Z.

### Saved versions

**File → Saved versions…** keeps named copies of the map in the browser (“before redoing the south”), each with its names, routes, regions, settings and map image. Going back to one is safe: what you have at that moment is saved first as another version, so you can return to it. Versions can be renamed and deleted. A map image shared by several versions is stored only once. Like the autosave, versions stay in this browser only, so they are not a backup; use **File → Save project** to keep a file or move the map to another device.

### First-time tips

A small tip appears the first time something easy to miss comes up: the magnet when you start drawing, the curve when you select a name, text along a route, copy style when you have several items of one kind, the layer search on a busy map, saved versions after a good amount of work, and the title and legend after a first export. Each tip shows once, never two together and a few minutes apart, and goes away on its own. **No more tips** turns them off for good in this browser.

### Animated GIF

**Export → Animated GIF…** opens its settings in the **Planet** tab. Create a GIF of the planet spinning, then download it, or delete it and make another. You can set the size, the speed (also in reverse), the frames per second, the axial tilt and the camera angle. Each GIF makes exactly one turn and loops seamlessly.

### Export

From the **Export** menu:
- **Map image (PNG)**: the flat map with every visible layer and the scale bar.
- **Area of the map…**: drag a rectangle over the flat map and download just that part, as PNG or SVG, at the width you choose (a kingdom enlarged, say). It can cross the map's edge. The area is kept with the project, so the same area can be exported again after more changes.
- **Vector map (SVG)**: the same flat map, to retouch in Inkscape, Illustrator or another vector editor. The base image, the grid, each layer and the scale are separate groups (layers in Inkscape), names stay editable text (a curved name or one along a route, one letter per text) and routes, regions and symbols are vector paths. Google fonts are linked; to edit the text offline, install the font.
- **Globe image (PNG)**: the globe image, from either view.
- **Animated GIF…**: see above.

**File → Save project** (Ctrl+S) saves a `.json` project with the image and the layers, to keep editing later.

### Phones and tablets

The app is designed for desktop, but works with a finger too.

On narrow screens (a phone, or a tablet in portrait):
- The tools, undo and redo move to a bar at the bottom of the screen, within reach of the thumb.
- The layers and properties panels open as drawers, from the buttons at the top left and top right of the map.
- On a phone, **Upload map** moves into the **File** menu.
- In portrait, the flat map fills the height; drag sideways to see the rest.
- In portrait, the globe fits the width of the screen, as it fits the height on a wide one.

While you draw, **Finish**, **Last point** and **Cancel** buttons appear. They stand in for Enter, removing the last point and Esc. On the smallest phones (320 px wide) the last two show only their icon.

Pinch to zoom and drag to move the map; two fingers move it while you draw or edit. Touch and hold a point to delete it.

On any touch screen, whatever its size, buttons, boxes and control points are sized for a finger. A tablet in landscape shows all three panels, as on desktop; without a mouse, the active layer shows its move and delete buttons, on a line of their own when the panel is narrow. In a narrow drawer, each setting's name goes above its control so the control gets the whole width.

<p align="center">
  <img src="docs/screenshots/phone.webp" alt="The editor on a phone: the map fills the screen, with buttons to open the layers and properties drawers, and the tools in a bar at the bottom." width="270">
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
| Enter / double-click / right-click | Finish the route or region |
| Esc | Cancel or deselect |
| Delete / Backspace | Delete the selected items |
| Shift+click / Shift+drag | Add to the selection / select with a rectangle |
| Ctrl+A | Select everything |
| Ctrl+D | Duplicate |
| Ctrl+C / Ctrl+X / Ctrl+V | Copy / cut / paste (at the pointer) |
| Ctrl+Alt+C / Ctrl+Alt+V | Copy / paste style |
| Alt+click | Delete a point (while drawing or dragging: no magnet) |
| Arrow keys | Nudge the selected items (Shift: bigger steps) |
| F | Show the selected items on the map |
| Ctrl+Z / Ctrl+Y (or Ctrl+Shift+Z) | Undo / redo |
| Ctrl+S / Ctrl+O | Save / open a project |
| Mouse wheel | Zoom |

The **Help** button (?) lists these, or the touch gestures on a phone or tablet.

## Languages

The interface is available in **English** and **Spanish**. On first visit it follows the browser's language: Spanish for Spanish browsers, English for all others. You can change it in the **Settings** menu (gear) in the top bar, where each language appears under its own name, and the choice is remembered. Changing language does not lose your work.

A language change also translates:
- The text drawn on the map (scale, distances, durations).
- The number format (1,234.5 / 1.234,5).
- The default names (the world's name, the layers…), until you rename them.

## Light and dark theme

The **Settings** menu in the top bar (gear) offers **Automatic**, **Light** and **Dark**. Automatic is the default: it follows the light or dark setting of your device, and changes with it. A light or dark choice is remembered in this browser. The globe's space background is a setting of the globe (Planet tab), the same in both themes.

## Offline use

The app needs no server and calls no outside service, except for the Google Fonts you choose yourself. Everything is processed in the browser and your maps never leave your device.

- **Installable web app (PWA)**: after the first visit, a service worker keeps the app available offline. In Chrome or Edge you can also install it as an application (install icon in the address bar).
- **Single file**: [`globe-map-editor-offline.html`](https://jgalilea.github.io/globe-map-editor/globe-map-editor-offline.html) contains the whole app in one HTML file. It is on the published site, and in `dist/` after `npm run build`. Download it and open it with a double click, with no server and no internet.

Shared links (WhatsApp, Telegram, X, Discord…) show a preview image (`public/og-image.png`). To regenerate it and the icons after visual changes, run `npm run build && node scripts/generate-images.mjs`. If you publish at another URL, set `SITE_URL` when building.

## Opening projects from others

A `.globe.json` file shared by someone else is safe to open. Before anything from it is used:
- every value is checked and limited (text lengths, number of points, items and layers, numbers within range), so a damaged or hostile file cannot freeze the page;
- the map image is accepted only when embedded in the file as PNG, JPEG, WebP, GIF, BMP or AVIF: no links to other sites (they could tell someone that you opened it) and no SVG (it can carry scripts);
- colours and font names are accepted only in the forms the app writes, so they cannot slip other CSS into the page or into an exported SVG;
- nothing from the file is ever inserted as HTML.

The published page and the single offline file both carry a Content-Security-Policy: they only run their own code, and only contact Google Fonts.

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

### Code layout

Plain TypeScript and DOM, no UI framework. In `src/`:

| Where | What |
|---|---|
| `main.ts` | Entry point: theme, language, the app, the offline service worker. |
| `app.ts` | The `App`: the project and its map image, undo history, the composite (the map with every layer drawn on it), loading and saving. It builds the interface modules and tells them to refresh. |
| `editor/` | Everything done with the pointer on the map: tools, selection, dragging, drawing (`editor.ts`, which talks to the app through the `EditorHost` interface); the magnet and border following (`snap.ts`); moving items (`geometry.ts`); what is drawn over the map while editing (`overlay.ts`). |
| `model/` | The project's data, its defaults and the operations on it (`project.ts`); reading files safely, every value checked and limited (`parse.ts`). |
| `render/`, `svg-export.ts` | Drawing onto a canvas: the map and its layers (`map.ts`), the title, legend and scale bar (`decorations.ts`), text with halos, spacing and curves (`text.ts`), shared pieces (`style.ts`). `svg-export.ts` records the same drawing as SVG. |
| `views/` | The flat map (2D canvas) and the globe (three.js). |
| `ui/` | The interface, one module per part: `topbar`, `toolbar`, `viewport`, `shell` (side panels, drawers, tabs), `layers-panel`, `props-panel`, `measure-panel`, `planet-panel`, `decorations-panel` (title and legend), `gif-panel`, `exports`, `versions-dialog`, `confirm` (the app's own confirmation dialog: the browser's `confirm()` is not used), `help`, `keyboard`. Each owns its elements and has a `refresh()`. |
| `autosave.ts`, `backup.ts`, `versions.ts`, `storage.ts` | Keeping the work in the browser (IndexedDB), the backup reminders, saved versions. |
| `tips.ts` | First-time tips and notices. |
| `geo.ts`, `units.ts`, `wand.ts`, `fonts.ts`, `gif.ts`, `procedural.ts`… | Self-contained helpers (spherical geometry, units, the magic wand, Google Fonts, GIF encoding, the random planet). |

Every text shown is written in Spanish inside `t('…')`; `i18n-en.ts` has the English for each.

### Continuous integration

On every push and pull request, `.github/workflows/ci.yml` runs:
- the type check;
- the unit tests;
- the build;
- the end-to-end tests in Chromium.

On `main` it also publishes the site to **GitHub Pages**. To enable this on a fork, go to *Settings → Pages → Source* and choose **GitHub Actions**.

## License

[MIT](LICENSE). The bundled libraries (three.js, gifenc and [Tabler Icons](https://tabler.io/icons)) are also MIT licensed; their notices are shown in the app's **Help** (the ? button), under *Third-party licences*. Google Fonts you choose are downloaded from Google under their own licences (mostly the SIL Open Font License).
