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
| Loudest band | Whether the background noise runs at all |
| Bass, 20–200 Hz | Global scale |
| Peak frequency | The Hz readout |

---

## The Hexcore skin

One shell, with holes cut in it.

The first attempt made loose plates that floated apart. Wrong: in the reference the structure is continuous, and it is precisely because it is continuous that you can see the inner face of the far side through the openings. Separate plates have no far side to see.

So no geometry is carved up. The shell is the same closed mesh the wireframe uses, and the hole is opened in the fragment shader — each cell discards the pixels around its own seed. What is left between the holes are the struts, and they stay connected because they were never cut apart.

The hole test is an angle to the cell centre, evaluated **per pixel**, not read from a value interpolated at the vertices. That is the difference between a round rim and a polygon with as many sides as the subdivision happens to give.

The cell centre is stored **per triangle**. Per vertex, a triangle straddling a border interpolates between two seeds and yields a centre that exists nowhere; the angle comes out wrong and the hole rim lights up along the whole division, drawing a staircase over the struts. Constant across the triangle, it is never interpolated — and the mesh arrives non-indexed, so that costs no duplication.

Each hole is sized by its own band, so the openings differ in size and change with the music. In silence they close to pinholes and the shell reads as solid. The material is double-sided and the inner face picks up the core, which is what gives the reference its contrast: a dark shell with light coming through it.

Holes that are all one size read as perforated sheet metal. Three things break that up:

- **Size varies per cell**, from a low-frequency noise that groups neighbouring cells into a common regime plus a per-cell draw that scatters within the group. Noise alone gives soft blotches; the draw alone gives salt and pepper.
- **A floor on the radius.** The lobes are multiplicative, so on a small hole the harmonic outweighs the radius itself and the shape stops being a deformed circle and becomes a splash — below that floor there aren't enough pixels for the rim to resolve at all.
- **Shape is lobed**, but almost entirely by the 2-fold harmonic, which is an ellipse: always convex, always round. A harmonic of order k draws a rounded k-sided polygon, and at any real amplitude the polygon shows up before the circle does — that is where the squarish holes were coming from. A 3-fold trace survives, just to take the perfection off.

One hole per cell, and no special cases. There was a version where some cells became clusters — a small central hole ringed by three satellites. It read as a repeated trefoil, and worse because those cells all bottomed out on the radius floor and came out the same size: a motif stamped across the shell instead of variation. Continuous variation with nothing special about any cell turned out closer to the reference than the pattern that had been imposed on it.

Two shading signals share the cell and must not share a varying. Hole size reads the hard per-cell band, since a hole is one thing with no gradient inside it. Shading has to read the smooth six-band field: `aCenter` is constant across a triangle, so the hard band jumps at cell borders, and driving brightness with it draws a serrated step across the sphere wherever a loud cell meets a quiet one.

The ceiling on the radius is **per cell**, not one number for all of them. Seeds sit about 0.476 rad apart on average, but a Fibonacci spiral spaces them well rather than uniformly: some pairs sit closer than the average, and a ceiling computed from the average lets exactly those two holes meet and eat the strut between them. Each cell instead gets half the distance to its own nearest neighbour, minus a margin — which is precisely the half-strut. Roomy cells open wider, tight ones open less, and none of them break.

The rim width shrinks with that same headroom rather than staying fixed. Fixed, a large hole would spill its glow past the border into a neighbour with a different radius, and the brightness would jump there — the same serrated step again.

### Spikes

They grow from the **Voronoi vertices** — the points where three cells meet — and that is not an aesthetic choice. A Voronoi vertex is by definition the point locally furthest from every seed: the middle of a three-strut junction, the thickest part of the lattice, and the only place guaranteed to be outside every hole. A spike planted anywhere else would come out of the inside of a hole.

Each vertex is the circumcenter of a Delaunay triangle, which falls out of a cross product: the vector perpendicular to the plane of three seeds is equidistant from all three on the sphere. It counts only if no other seed is nearer — that is what separates the Delaunay triangles from the rest. Brute force over the triples, once at mount.

Which ones get a spike is decided farthest-point-first rather than at random, because Voronoi vertices come in tight triples and drawing randomly clumps them, leaving whole regions bare.

### A membrane, not a ball with nails

The reference is not a sphere with spikes stuck in it. It is a sheet pulled at points: every stretch of silhouette between two tips is **concave**. Reproducing that takes two things.

Each tip pulls with a **wide** influence as well as a narrow one. The wide one reaches most of the way to the neighbouring tip, so the whole shell is dragged rather than just the immediate surroundings — that is what makes an arm instead of a pin.

And what goes out has to come from somewhere. The shell shrinks globally in proportion to how far the tips are currently pulling, so the surface between two arms sinks instead of staying spherical. Without that term the silhouette stays convex everywhere and reads as a spiked ball no matter how long the spikes get.

The core shrinks along with it. Otherwise the surface between arms dips below the core's radius and the light pokes out through the hollow.

---

The spike itself is two radii of influence from the same point. A narrow one, cubed, lifts the point: with a cubic falloff the tip closes in a cusp instead of a dome. A wider one is passed to the fragment shader to shrink the holes around the base — without it a neighbouring cell's hole eats the flank and the spike is born torn.

**Each spike listens to its own band.** Seeds are sorted by latitude, so a cell's index *is* its frequency; a spike sits between three cells and takes their mean. The same map that governs the surface — bass low, treble high — governs the tips.

**And it is a spring, not a follower.** The length is integrated rather than assigned: a damped oscillator pulled toward the band, so it arrives with inertia, overshoots and comes back. That alone is the difference between a whip of liquid and a bar getting longer.

**Coupled to its neighbours, the springs become a wave.** A spring pulled by its neighbour is the discretised wave equation, so a hit on one tip travels across the shell instead of dying where it landed. Measured by striking a single tip in silence: the neighbour peaks 3 frames later, a distant tip 12 frames later, each weaker than the last.

Neighbours are read from a copy of the previous frame. Reading the live array, the tips updated first would already see the others' new values and a disturbance would cross the sphere in a single frame — which is not propagation, it is teleportation.

The tip thins as it extends and thickens as it retracts, which is what separates a jet from a rubber cone, and the axis sways on a slow cycle so it does not stand perfectly plumb.

The camera pulls back for this skin. Orb radius plus spike overruns the visible height at the wireframe's distance, and the tips were being cut off at the window edge.

---

## The Sigil skin

Cybersigilism, in chrome. The structure needed no new geometry — it is the Hexcore mesh, the same vertex shader, the same holes and tips. What changes is two thresholds and the material.

**The strut retreats almost to the absolute limit.** `aRoom` stores half the distance to a cell's nearest neighbour — the point where two holes would touch — and each skin subtracts its own half-strut from it. Hexcore leaves a visible rib; Sigil leaves almost nothing, so what is left reads as sinew rather than perforated shell.

**The hole floor rises nearly to the ceiling.** In Hexcore the hole size is what answers the music; here it cannot be. A quiet band would leave a thick rib and the drawing would lose its signature, so the lattice stays thin at all times and the needles carry the response instead.

**The tips are needles.** Longer, and as narrow as the subdivision can still resolve — past that the point falls between vertices and comes out faceted.

The material has no colour of its own. Chrome is almost entirely reflection, so rather than lighting the surface it reflects an invented environment: bright above, dark below, and a hard narrow band at the horizon. That band is what sells it — polished metal returns the horizon line as a clean cut, and it is that cut sweeping across the surface that reads as metal. Without it the material looks like grey plastic no matter how specular it gets.

The first version of that chrome sat dead on the surface, like a mask. Three things fixed it:

**The environment now flows.** A static environment only moves in the reflection if the normal moves, and on a rotating sphere the normal at any given point of the screen is always the same — the orb turned and the image did not. So the horizon undulates and drifts with time, and sound agitates the drift. The reflection crawls across the metal even when everything else is still.

**The normal now belongs to the structure, not the sphere.** The shell is a zero-thickness surface and its normal is the smooth sphere's; chrome shaded with it is a decal. Three normals replace it. Across each strut the normal rolls from one hole's edge to the neighbour's, as if the strut were a tube — the middle points out, the edges lean into the holes — so the horizon line bends around every rib, and since the holes rotate with the orb, the reflection finally rotates too. On the needles, where the surface strays furthest from the sphere, screen derivatives recover the actual triangle normal — faceted, but on a narrow tip a facet reads as a cut metal edge. And a second copy of the shell, scaled down a few percent, sits behind the first: the holes are opened by direction so the two walls' holes align by construction, and the parallax between them is what reads as wall thickness instead of chromed paper.

**The fill is liquid.** Through Hexcore's holes you see a core of light; through Sigil's you used to see the back of the shell, standing still. Now a chrome blob sits inside, displaced by noise in the vertex shader and bump-mapped by the same field's finite-difference gradient in the fragment, shaded with the same environment one step darker. It swells with the bass, yields when the shell shrinks behind the needles, and never stops moving entirely — a resting amplitude keeps it liquid even in silence.

The theme survives as a faint veil over the chrome — enough that Drift still does something, not enough to turn it into coloured plastic. No aura: the references are dry contrast.

---

## The Lyrics skin

The orb area is given over to the words of whatever Spotify is playing, scrolling in time with it.

**Identifying the track is the easy half — but not through the API.** Spotify has an official, free endpoint for it, `/v1/me/player/currently-playing`, and it returns `progress_ms` alongside the track, which is exactly the clock the timing needs. It has one flaw that matters: it can only see what Spotify Connect publishes, and the desktop client has a long history of publishing nothing. The reply comes back `204 No Content` while the app in the taskbar plays perfectly. That is theirs to fix, not something to work around from here.

So the first place to ask is the operating system, which already knows — it is what draws the system's own media control, the panel with the artwork and the progress bar. That reading is local: no authorisation, no quota, no network, no lag. It beats the API on every axis that matters here, and the API stays as fallback for what it is still good at — Spotify playing on a phone or another machine.

- **Windows** — SMTC (`Windows.Media.Control`), read by one PowerShell process kept alive printing a line of JSON at a time. Opening a PowerShell per poll would cost half a second of process startup every three seconds. The position it reports is current *as of* `LastUpdatedTime`, not as of now — SMTC is only updated when something changes — so the elapsed time since that stamp is added back on. A stamp that isn't plausibly recent is ignored rather than trusted: apps that leave the timeline unset report `DateTimeOffset.MinValue`, and extrapolating from 1601 would peg every song at its final line.
- **macOS** — the Spotify AppleScript dictionary, which answers `player position` to a fraction of a second. `is running` is checked first, and from outside the `tell` block: naming the app inside one is enough to make macOS launch it, and an audio visualiser that opens Spotify by itself when you switch skins would be an unpleasant surprise.
- **Linux** — deliberately left on the API. Spotify publishes MPRIS there, but with `Position` pinned at zero for years. That gives the track and not the instant, and synced lyrics without the instant are not synced lyrics.

The local reading carries no Spotify track id, so the cache key is synthesised from artist and title — it only has to be stable per track. It may also carry no duration, since SMTC publishes one only if the app filled in the timeline. That matters downstream: duration is the strongest matching signal, so when it is missing the duration filter is dropped and the similarity threshold rises to cover for it, rather than silently rejecting every candidate.

Authorisation applies only to the API fallback — on Windows and macOS the skin works with nothing connected at all. Where it is needed it is Authorization Code + PKCE, which exists precisely for apps that run on the user's own machine: no client secret, because a secret shipped inside an installed app is not a secret. The consent page opens in the system browser rather than an Electron window — that is where the person is already signed in, and where they can see the address bar and check they are typing a password into Spotify's domain and not into a screen this app drew.

The Client ID comes from the user, not from the code: each person registers their own app in Spotify's dashboard. A shared ID would put everyone on one quota and let any one of them get it revoked for all.

**Lyrics come from LRCLIB.** Chosen for being genuinely open — no key, no signup, and it returns LRC with timestamps, which is what synchronisation needs. Musixmatch, the one Spotify itself uses, gives only an excerpt on its free tier and forbids synced display.

**The genuinely hard parts are the other two.** Matching a Spotify track to an LRCLIB entry: the same recording is catalogued with different suffixes — remaster, anniversary edition, "feat." in the title instead of the artist field — so titles are stripped of all that before comparing. Duration is the strongest signal by far, and by a wide margin: spelling varies between catalogues, but the same recording runs the same length in both. Anything off by more than five seconds is a different recording — live, extended, radio edit — and its timings are useless no matter how well the title matches.

And drift. The renderer is handed the lines once plus an anchor — position and the instant it was read — and runs its own clock from there; asking Spotify for the position at frame rate would blow the quota and still be worse, because the reply arrives after a variable network delay. Each subsequent poll only re-anchors, which is what corrects local drift and, more importantly, what notices a pause or a seek. Without re-anchoring the words keep rolling over stopped music.

Coverage is community-sourced, so some tracks have plain lyrics with no timings and some have none. Both say so rather than guessing.

**LRCLIB wobbles, and a wobble is not an answer.** A `503` there is a few seconds of overload, not a missing song, so every response is classified before anything is decided: `404` means no lyrics (cached for a day), `400` is a malformed request (logged, not repeated), and `429`, `5xx`, timeouts and network errors are retried — 1, 2, 4, 8 s with ±20% jitter, honouring `Retry-After`. Out of attempts, the window says *Lyrics unavailable right now* with a *Try again*, and one silent round follows a minute later. The whole sequence hangs off one `AbortController` per track, so changing songs kills pending retries and a late answer can never paint the previous song's words over the new one. Status codes go to the log, never to the window. The full map of detection, the Web fallback and these states is in [`docs/now-playing.md`](docs/now-playing.md).

**Both halves talk to the network through `net.fetch`, not the global `fetch`.** Node's `fetch` — undici — carries its own network stack: it does not read the system proxy and it trusts only the certificate list compiled into Node. Behind a corporate proxy, or with antivirus that opens TLS to inspect it, every request dies before it leaves, always with the same words: `fetch failed`, undici's generic `TypeError` for a connection that never happened, with the actual reason buried in `cause`. `net.fetch` goes out through Chromium — same proxy the embedded browser uses, same trust roots as the operating system, which is where the intercepting certificate was installed in the first place. The two stacks fail for opposite reasons, so the other one stands as fallback and a failure that takes both reports both. And what reaches the log — and, with `RUIDO_DEBUG=1`, a tooltip in the window — is the flattened `cause` chain — `ENOTFOUND`, `ECONNREFUSED`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` — plus the body of any HTTP error, because Spotify puts the reason there and a bare `400` does not distinguish a stale grant from a wrong Client ID.

---

## The aura

Not glowing geometry — a flat quad behind the orb. A halo built from a luminous shell would have to be larger than the orb, and it would show through the holes, giving away the fake sphere.

It sits outside the rotating group. Parented to it, the ragged edge would spin along and the aura would read as a solid object turning rather than a field standing around one.

It is marked `transparent: false` despite being translucent. Three.js splits the scene into an opaque list and a transparent list and draws the transparent one after all opaques — between lists, `renderOrder` decides nothing. Marked transparent, the aura drew over the orb and added onto it, washing the shell white. In the opaque list with `renderOrder: -1` it paints the background first and the orb covers it.

---

## Silence is a sphere

Nothing deforms the orb unless the audio does. In silence every band is zero, the background noise is gated shut, and what is left is a plain sphere — measured at 0.2% deviation from a perfect circle across 180 radii. Put a track on and the same measurement goes to 2.2%, with the radius up 14%.

The noise is there so the drawing does not repeat: without it, two passes of the same track give the same shape twice. But it is gated on `uLive`, taken from the loudest band rather than the mean level — bands already arrive normalised to 0..1, so any real audio opens the gate with no calibration constant to tune, and silence closes it completely. Fast attack so the first bar is not missed, slow release so the surface does not snap between notes.

The mesh itself is fixed to the sphere and only travels along its normals. A tangential drift was tried — it made the surface swirl on its own whether or not anything was playing, which is the opposite of the point.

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

The knobs live in `createUniforms()` inside `noise-core/orbMaterial.js`:

| Uniform | Default | What it changes |
|---|---|---|
| `uReact` | `0.19` | How hard a band pushes the surface out, linearly |
| `uPeak` | `0.17` | A cubic term on top. It stays near zero until a band is genuinely loud, so the resting surface gets smoother while the peaks go higher — the two are not a trade-off |
| `uBreath` | `0.10` | Background noise deformation, so the same track never draws the same shape twice. Gated by `uLive`, so it is absent in silence |
| `uHole` | `0.225` | Hexcore: base hole radius in radians. Scaled by `uLive`, so the shell closes in silence |
| `uHoleAmp` | `0.050` | Hexcore: how much a loud band widens its own hole |
| `uHoleMin` | `0.105` | Hexcore: floor on the radius, scaled by `uLive`. Below it the lobes outweigh the radius itself and the hole stops being a deformed circle. The ceiling is not a uniform here — it is `aRoom`, computed per cell |
| `uAura` | `1.0` | Hexcore: overall aura brightness. Zero switches it off |
| `uAlpha` | `0.82` | Overall opacity of the mesh |
| `uBack` | `0.18` | Brightness the far hemisphere keeps. Raise it for a denser, more tangled orb; at `1.0` the two hemispheres stack and the overlap turns to mush |
| `uDeep` / `uBright` | from the theme | Ends of the spectrum gradient, set per frame rather than at mount |

`BAND_COUNT` in `noise-core/bands.js` sets both the cell count and the bar count. 64 reads well at this size; past ~128 the cells get too small to tell apart in a 320 px window.

`K` in `noise-core/voronoi.js` is how many bands each vertex averages — 6. Lower is more faceted and more literal about the spectrum; higher is smoother and vaguer. Below 3 the creases start coming back. It went from 4 to 6 because a loud narrow band — a kick drum is exactly that — pushed only its immediate neighbourhood and raised a cone; a wider neighbourhood turns the same peak into a dome.

Mesh density is not a constant — `detailFor()` in `noise-core/createOrb.js` derives it from how many device pixels the orb actually has to fill, so the triangles keep the same size on screen at every window size. A fixed subdivision that looks right at one size overshoots at another: the edges land closer together than a pixel, each fades out on its own, and the whole thing reads as grain rather than mesh.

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

- **Size** — *Mini* 160×190, *Small* 200×238, *Medium* 260×309, *Large* 320×380. Same proportions, so the orb keeps the same share of the window, and the mesh re-tessellates to hold its on-screen density. Resizing anchors the bottom-right corner, so the widget stays in its corner instead of walking out of it.
- **Skin** — *Lyrics*, which replaces the orb and the strip with the words of whatever Spotify is playing; *Wireframe*, the mesh sphere; *Hexcore*, a continuous shell with holes opened through it, a lit core behind them, iridescent rims and an aura; or *Sigil*, the same structure in chrome with the ribs pulled thin and the tips drawn out into needles. Pair it with the *Arcane* theme for the canonical purple-and-gold. In silence the holes close to pinholes and the shell reads as solid; a track opens them, each one sized by its own band.
- **Theme** — *Aurora* (violet → cyan, the default), *Ember* (red → amber), *Moss* (green → lime), *Ice* (blue → near-white), and *Drift*, which rotates the hue continuously: a full turn takes about six minutes, slow enough that you notice it has moved rather than watching it move.
- **Spectrum** — show or hide the strip under the orb.
- **Mesh** — turn the orb off and keep only the strip. The window shrinks to fit it — around 60 px tall at Mini, 99 at Large — because an unshrunk window would leave a large transparent area that is invisible but still a drag region, so you would be grabbing the window out of thin air. The renderer measures that height rather than the main process guessing it: the chrome shrinks by media query, so the content height depends on the width in a way only the CSS knows.
- **Reset position** — snaps the window back to the bottom-right corner of whichever monitor your cursor is on.

Turning both Spectrum and Mesh off leaves the readout and the buttons.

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
npm run package
```

---

## Layout

```
electron/
  main.js       window, tray, system-audio handler, IPC, lyrics polling
  preload.js    the only bridge into the renderer
  desktop.js    what the Spotify desktop app is playing, read from the OS
  spotify.js    the API fallback: PKCE authorisation and now-playing
  lyrics.js     LRC parsing, track matching
  lyricsClient.js  LRCLIB requests: classify, retry, cache, per-track cancel
  rede.js       main-process fetch, out through Chromium
noise-core/     the orb with no React and no Electron — see below
  createOrb.js    scene, camera, render loop, sources, crossfade, dispose
  orbMaterial.js  every shader, the uniforms, the skin table
  voronoi.js      seeds, per-vertex cell assignment, band texture
  bands.js        log-spaced band splitting, shared by orb and strip
  sampler.js      AnalyserNode → bands + level / bass / centroid / peak
  procedural.js   fake bands for when nothing is playing (web demo)
  spectrum.js     the 64 bands as bars, on a 2D canvas
  palette.js      '#hex', 0xhex or [r, g, b] → the two gradient ends
src/
  App.jsx       widget shell and controls
  styles.js     tokens and CSS
  audio/
    useAnalyser.js   capture and sources; the per-frame read is noise-core's sampler
  components/
    Orb.jsx        thin wrapper: mounts createOrb, passes theme and skin
    Spectrum.jsx   thin wrapper over drawSpectrum
    Lyrics.jsx     the words, on a local clock re-anchored by each poll
core-demo.html  the core alone in an empty page, procedural mode — /core-demo.html under `npm run dev`
docs/
  now-playing.md   how detection, the Web fallback and lyric states fit together
test/
  lyricsClient.test.js   classify, backoff, retry and cancel — `npm test`
```

`noise-core/` is the part that also runs on the web. The portfolio site copies the folder as-is into its own `src/vendor/noise-core/`, with the commit hash it came from, and drives the same shaders from a plain `<audio>` element. Nothing in it may import React, Electron or the preload bridge — `test/noiseCore.test.js` fails if something does. The contract:

```js
const orb = createOrb({ container, theme, skin, quality })
orb.setSource(analyserNode)   // or { bands, sample() }, or null for procedural
orb.start(); orb.stop()
orb.resize(w, h)
orb.setTheme({ deep, bright }) // or (seconds) => ({ deep, bright })
orb.dispose()                  // geometry, materials, texture, renderer and the WebGL context
```

Switching between a real source and the procedural idle is a 400 ms crossfade on the CPU, before the band texture is written, so the strip and the orb see the same blended numbers. The desktop app is born with a source and never passes null, so the blend sits at exactly 1 and the numbers reaching the GPU are the sampler's own.

Audio metrics live in refs, not React state — they change sixty times a second and only the render loop reads them. Only the Hz readout crosses into React, and it does so on a timer.

The per-frame `sample()` call lives in the orb's render loop, so `App` runs its own loop while the orb is switched off. Without that, nothing reads the analyser, the bands stop being filled, and the strip — the one thing left on screen — freezes solid along with the Hz readout.

Outside Electron there is no tray, so the fallback bridge takes commands from a `ruido:command` window event instead. The app stays drivable in a plain browser, which is also how the layouts get checked.

Themes live in `shared/themes.json`, not in a module, because the tray menu needs the list too and the main process is CommonJS — it cannot import `src/themes.js`. Both sides read the one file, so a new theme shows up in the menu instead of the menu holding a copy that goes stale.

`paletteAt(theme, seconds)` is a pure function, and both the orb and the strip call it from their own render loops with `performance.now()`. That is what keeps the two halves the same colour while Drift rotates, with no shared state between them — and the clock has to be absolute, since a clock started at mount would put the halves out of step the moment one of them remounts.

---

## Stack

Electron 31 · React 18 · Three.js · Vite · Web Audio API
