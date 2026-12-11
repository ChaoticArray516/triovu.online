# Triovu

**Privacy-first STL viewer and measurement tool that runs entirely in your browser.**

Triovu opens binary and ASCII STL files locally, lets you inspect and measure them, and exports labeled snapshots. Files are never uploaded, and there is no signup, watermark, account system, or server-side conversion.

## Features

- **Local STL viewing.** Binary and ASCII STL are detected automatically. Orbit, pan, zoom, fit, and seven standard views (front, back, left, right, top, bottom, isometric).
- **Display controls.** Solid, wireframe, and X-ray modes, light or dark canvas, and fullscreen.
- **Measurement.** Point-to-point distance with ΔX, ΔY, and ΔZ offsets, axis-aligned bounding box dimensions, total surface area, and enclosed volume. Multiple measurements can be kept, listed, and copied as text.
- **Surface or vertex snapping.** Pick points on the mesh surface or snap to the nearest vertex.
- **Mesh diagnostics.** Degenerate triangles, open edges, and non-watertight meshes are reported; volume is labeled as approximate for open meshes.
- **Clipping planes.** Enable X, Y, and Z planes, move each plane through the model, and flip its direction.
- **Units.** STL stores no physical units, so Triovu assumes millimetres by default and states that assumption in the UI. Source and display units can be set independently to mm, cm, or inch; switching units changes readings, not vertex coordinates.
- **Snapshot export.** Save a PNG of the current view, including measurement lines and labels.
- **Lazy loading.** The viewer module is imported only when the canvas enters the viewport, then loads a bundled same-origin sample model. A user-selected file always takes priority.

## Privacy model

- File contents and file names never leave the device. Parsing, statistics, measurement, and rendering all run in the browser.
- There is no upload endpoint, no account system, no cloud storage, and no server-side conversion.
- The only model fetched automatically is the bundled sample under `public/samples/`, served from the same origin.
- The viewer creates no network request containing file bytes.

## Tech stack

| Layer | Choice |
| --- | --- |
| Framework | Astro 7 with static output (no SSR) |
| Language | TypeScript |
| Styling | Tailwind CSS 4 |
| 3D | Three.js r187 via `three/webgpu`, `WebGPURenderer` with automatic WebGL2 fallback |
| Mesh queries | `three-mesh-bvh` |
| Parsing | Dedicated Web Worker |
| SEO | Static HTML, JSON-LD, `sitemap.xml`, `robots.txt` |

## Getting started

### Requirements

- Node.js **22.23.4** or newer
- npm **9.6.5** or newer

### Install and run

```bash
npm ci
npm run dev
```

The dev server starts at `http://localhost:4321`.

### Build

```bash
npm run build
npm run preview
```

The static site is written to `dist/` and can be served by any static host.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Astro dev server |
| `npm run build` | Build the static site into `dist/` |
| `npm run preview` | Preview the production build |
| `npm run check` | Run `astro check` (types and Astro diagnostics) |
| `npm run verify` | Audit the built output: routes, metadata, JSON-LD, FAQ, sitemap, 404 |
| `npm run budget` | Check gzip budgets for shell JS, viewer JS, CSS, sample, and first screen |

## Project structure

```
.
├── public/                  Static assets, icons, sample STL
├── scripts/                 Build verification and budget audits
├── src/
│   ├── components/          Page shell, viewer UI, SEO components
│   ├── content/             Structured page copy (single source)
│   ├── data/                Route table, format registry, site metadata
│   ├── formats/             STL constants, limits, error messages
│   ├── layouts/             Base HTML layout
│   ├── pages/               Home, measurement page, 404, sitemap, robots
│   ├── scripts/             Client-side viewer startup
│   ├── styles/              Tailwind entry and global CSS
│   ├── viewer/              Scene, model, measurement, clipping, units, export
│   └── workers/             STL parser worker and message protocol
├── astro.config.mjs
└── package.json
```

## How it works

### Startup

The page ships static HTML first. `src/scripts/viewer-page.ts` watches the canvas host with an `IntersectionObserver`; when it becomes visible, the viewer is dynamically imported and initialized once. A selected file that arrives before initialization is queued and opened as soon as the viewer is ready.

### Worker pipeline

The main thread handles UI, camera, and rendering. A Web Worker performs:

1. Reading the `File` via `arrayBuffer()`
2. Binary/ASCII STL detection and parsing
3. Geometry statistics: bounding box, surface area, signed volume, boundary and non-manifold edges
4. Normal generation and BVH construction

Geometry buffers and the serialized BVH are transferred back with `Transferable` objects.

### Cancellation and stale results

Each load receives an incrementing task ID. Cancel requests, worker termination, and task ID checks ensure a superseded load cannot write results into the current view. Aborting also releases the in-flight sample fetch.

### Limits

- Local safety ceiling: **20 MiB** per file.
- Parse timeout: **60 seconds**.
- The UI states that the maximum supported size for a given device has not been verified yet; these are local safety limits, not device limits.

### Rendering

`WebGPURenderer` is used by default with Three.js's automatic WebGL2 fallback. In development, `?forceWebGL` forces the WebGL2 path for testing. The render loop uses `Timer` and stops updating while the page is hidden; full disposal happens on unload.

## Status

Early development. STL is the only supported format in the current build. The live pages are `/` and `/stl-measurement/`; additional format viewers exist in the route table but are disabled (`live = false`) and are not built or linked.

The production origin is `https://triovu.online`. Deployment, live HTTPS behavior, real-device size limits, and field performance have not been verified yet.

## Sample model

`public/samples/example-cube.stl` is a self-generated 10 mm binary STL cube (12 triangles, 684 bytes), dedicated to the public domain under **CC0 1.0**. No third-party model data, scans, or textures are included. Full provenance and SHA-256 are recorded in `public/samples/LICENSE.txt` and `public/samples/manifest.json`.

## License

No project license has been published yet. The bundled sample model is CC0 1.0; all other files remain under their authors' default copyright until a license is added.
