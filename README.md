# Ruído

A chrome orb that sits in the corner of your screen and listens to whatever your machine is playing.

Not a full-screen visualizer — a small desktop object. Frameless, transparent, always on top, draggable from anywhere on its body. Controls only appear when the pointer is near it.

---

## The structure is the spectrum

The sphere is cut into 64 Voronoi cells. Each cell is tuned to one frequency band and moves only when that band has energy.

The cells are seeded on a Fibonacci spiral, then **sorted by latitude**: the band a cell listens to is its height on the sphere. Bass at the south pole, treble at the north. Put on a kick drum and the bottom swells; bring in cymbals and the crown breaks up. The two ends move independently, which is the whole point — a single global amplitude can't show you that.

The cells organise the response, but they are never drawn. There are no borders and no seams on the surface — see below.

The strip below the orb draws the same 64 bands. Bar 40 and cell 40 are the same number in the same frame — nothing is recomputed between them.

| Signal | Drives |
|---|---|
| Per-band peak, 30 Hz – 16 kHz, log spaced | How far each cell pushes out |
| Cell latitude | Which band it listens to, and its color |
| Overall level | Rotation speed |
| Bass, 20–200 Hz | Global scale |
| Peak frequency | The Hz readout |

---

## The mesh flows, it does not just ripple

Displacing along the normal alone pins every vertex to its spot on the sphere. The wave passes underneath a grid that never moves, and the whole thing reads as a rigid net with relief on it.

So vertices are pushed sideways too, along a bounded tangential field, and the fabric itself slides.

Three things decide whether that reads as flow at all:

**It has to be a stream function, not a vector noise.** Take a scalar noise, project its gradient onto the tangent plane, rotate it 90° with a cross product against the normal. That field is divergence-free, so it preserves area. An arbitrary vector noise projected onto the tangent plane is not: the flow packs the mesh together in one place and thins it out in another, and the surface goes blotchy — dense patches and frayed ones — instead of sliding as one weave. Building the field from a gradient also sidesteps the pole singularity, where any tangent basis built from a cross product spins around and leaves a ring of seam.

**The spatial frequency has to be high enough.** Too low and whole regions move together, and locally coherent motion is indistinguishable from rigid rotation — it disappears into the orb's own spin instead of adding to it. What you see is the shear: neighbours going different ways.

**The magnitude has to be saturated.** Simplex gradients are unbounded and spike well above their mean; one local spike throws a vertex clear of its neighbours and the mesh tears into ribbons. `curl /= 1.0 + length(curl)` keeps it in [0,1) and makes `uFlow` mean something — roughly the peak angular offset, in radians. Strain goes as `uFlow × FLOW_FREQ`; past ~0.2 the weave reads as pulled taffy.

It is a bounded offset, not advection: a vertex wanders around its home and comes back. Integrating the flow would let bands migrate across the orb and the bass would end up at the top.

Measured with rotation and breathing both frozen, so the drift is the only thing left that can move anything: 0% of the interior pixels change between frames without it, 34% with it.

---

## Why the surface has no seams

A hard partition leaves a mark. Where two neighbouring cells carry different energies, the surface creases along their shared edge, and the full set of those creases draws a net of contour lines that reads as foam or waves across the orb.

Blending the two nearest cells softens the edge between them, but not the points where three cells meet — and those vertices are exactly what ties the creases together into a network.

So each vertex takes a weighted average of its **K** nearest bands, with

```
w = (1 - d / d_K+1)²
```

where `d` is the angular distance to that seed and `d_K+1` the distance to the first seed outside the set. The last weight reaches zero precisely when it ties with the next one out, which is the moment the two swap places — so the field crosses the swap without a step. No borders, no creases, no contours, and the mesh stays watertight for free.

All of it is computed once at mount — the cells never move in cell-space, they only travel along their normals.

Band amplitudes reach the GPU as a 64×1 data texture, sampled in the vertex shader. A uniform array would have been simpler to read but dynamic indexing into one depends on the GLSL version; a texture works everywhere.

---

## Hidden lines, and why a wireframe needs a depth pass

Lines are thin. They cover a pixel here and there and leave the depth buffer almost empty, so nothing decides which edge is in front: when a swell passes over another part of the surface, both draw at equal strength and the crossing turns into a tangle of triangles that looks like broken geometry.

So the same mesh is drawn twice. First solid and invisible — `colorWrite: false` — purely to fill the depth buffer with the closed surface. Then the wireframe on top, depth-testing against it. Anything behind the shell now fails the test and never reaches the screen.

A `polygonOffset` pushes that first pass slightly away from the camera. Without it the depth surface competes with the very edges it is supposed to let through, and the wireframe flickers.

---

## Why the far side is dimmed in the vertex shader

In wireframe the mesh is drawn as `gl.LINES`, and that changes two things people usually assume are handled for them.

Face culling only applies to triangles, so `side` — `FrontSide`, `BackSide`, `DoubleSide` — has no effect at all here: the edges of the far hemisphere rasterize either way. And `gl_FrontFacing` is specified to be `true` for every primitive that isn't a triangle, so a fragment shader cannot tell the two hemispheres apart.

Together those mean a `gl_FrontFacing ? 1.0 : 0.38` dim never fires: the back of the orb draws at full brightness on top of the front, every edge is painted twice, and the overlap reads as hard-edged wedges that look like stray geometry.

The facing term is therefore computed per vertex, as the dot product of the view direction and the normal, and passed down as a varying. `uBack` sets how much brightness the far side keeps. The same value doubles as the Fresnel input, since `1 - abs(facing)` is exactly the silhouette.

---

## Tuning

The knobs live in `shellU` inside `src/components/Orb.jsx`:

| Uniform | Default | What it changes |
|---|---|---|
| `uReact` | `0.19` | How hard a band pushes the surface out, linearly |
| `uPeak` | `0.17` | A cubic term on top. It stays near zero until a band is genuinely loud, so the resting surface gets smoother while the peaks go higher — the two are not a trade-off |
| `uBreath` | `0.10` | Background noise deformation, so it stays alive in silence |
| `uFlow` | `0.06` | Peak tangential slide, in radians. Zero pins the grid to the sphere; past ~0.08 at the current `FLOW_FREQ` the weave starts to look stretched |
| `uAlpha` | `0.82` | Overall opacity of the mesh |
| `uBack` | `0.18` | Brightness the far hemisphere keeps. Raise it for a denser, more tangled orb; at `1.0` the two hemispheres stack and the overlap turns to mush |
| `uDeep` / `uBright` | indigo / cyan | Ends of the spectrum gradient |

`BAND_COUNT` in `src/audio/bands.js` sets both the cell count and the bar count. 64 reads well at this size; past ~128 the cells get too small to tell apart in a 320 px window.

`K` in `src/components/voronoi.js` is how many bands each vertex averages — 6. Lower is more faceted and more literal about the spectrum; higher is smoother and vaguer. Below 3 the creases start coming back. It went from 4 to 6 because a loud narrow band — a kick drum is exactly that — pushed only its immediate neighbourhood and raised a cone; a wider neighbourhood turns the same peak into a dome.

Mesh density is not a constant — `detailFor()` in `Orb.jsx` derives it from how many device pixels the orb actually has to fill, so the triangles keep the same size on screen at every window size. A fixed subdivision that looks right at one size overshoots at another: the edges land closer together than a pixel, each fades out on its own, and the whole thing reads as grain rather than mesh.

---

## Audio sources

**System audio** — Press *Listen*. Captures the loopback of your output device, so it reacts to Spotify, YouTube, a game, anything. Windows only: loopback capture is the one thing Chromium exposes on Windows and not on macOS or Linux.

**A file** — Drag an audio file onto the window. Works everywhere. Loops until you stop it.

---

## Controls

| | |
|---|---|
| **Listen / Stop** | Connect to or release the system audio |
| **Pin** | Keep the window above everything, including full-screen apps |
| **Ghost** | Let clicks pass through to whatever is underneath. Turn it back off from the tray icon — once ghosted, the window can't be clicked |
| **Hide** | Send it to the tray. Click the tray icon to bring it back |

**Every one of those is in the tray menu too**, checkboxes included, and the two stay in sync. That is not only convenience: Ghost makes the window ignore the mouse, so the tray is the only way back out of it.

The tray menu also has:

- **Size** — *Small* 200×238, *Medium* 260×309, *Large* 320×380. Same proportions, so the orb keeps the same share of the window, and the mesh re-tessellates to hold its on-screen density. Resizing anchors the bottom-right corner, so the widget stays in its corner instead of walking out of it.
- **Reset position** — snaps the window back to the bottom-right corner of whichever monitor your cursor is on.

Size is not remembered between launches; it starts at Large every time.

Drag the window by the orb, the readout, or the spectrum strip. The button row is deliberately not a drag region — an Electron drag region receives no mouse events at all, so anything inside one can never be hovered or clicked.

---

## Running it

```bash
npm install
npm run dev
```

Two processes start: Vite on 5173 and Electron pointing at it. Edits to `src/` hot-reload; edits to `electron/` need a restart.

`npm start` is the other way in: no dev server, Electron loads the built `dist/`. Since `dist/` is gitignored, a fresh pull leaves a stale one behind and you get the previous build with none of your changes — so `start` rebuilds first.

To package a Windows installer:

```bash
npm run dist
```

---

## Layout

```
electron/
  main.js       window, tray, system-audio handler, IPC
  preload.js    the only bridge into the renderer
src/
  App.jsx       widget shell and controls
  styles.js     tokens and CSS
  audio/
    bands.js         log-spaced band splitting, shared by orb and strip
    useAnalyser.js   capture, FFT, level / bass / centroid
  components/
    voronoi.js     seeds, per-vertex cell assignment, band texture
    Orb.jsx        icosahedron, per-cell displacement, seam glow
    Spectrum.jsx   the same 64 bands as bars
```

Audio metrics live in refs, not React state — they change sixty times a second and only the render loop reads them. Only the Hz readout crosses into React, and it does so on a timer.

---

## Stack

Electron 31 · React 18 · Three.js · Vite · Web Audio API
