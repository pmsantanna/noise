# Noise

A chrome orb — or a transparent CD case — that sits in the corner of your screen, listens to whatever your machine is playing, and shows the words in time with it.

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

## Now playing, from any player

Noise knows what is playing in **any** Windows player, not only Spotify — YouTube and YouTube Music in the browser, Deezer, Tidal, VLC, Apple Music — and shows that track's synced lyrics under the skin, in the same corner, without opening another window.

**The operating system already knows.** It is what draws the media overlay that pops up with the volume and media keys: SMTC, `GlobalSystemMediaTransportControlsSessionManager`, available since Windows 10 1809. Every app that integrates with it publishes a session — title, artist, album, artwork, status, position — and Chrome, Edge, Spotify and VLC all do.

**Electron cannot speak WinRT, so a sidecar does.** `sidecar/` is a small C# program (.NET 10, self-contained single file, about 42 MB — untrimmed, because trimming breaks the WinRT projections) that subscribes to the session manager and every session's media, playback and timeline events, and prints one JSON line per event to stdout — always a full snapshot of the session, never a diff, so a lost line never leaves anything half-updated. Artwork goes as base64 only when its hash changes. Unchanged snapshots are not repeated — paused, Spotify republishes the same one every ~4.5 s with only the timestamp changed, and that stays in the sidecar. It beats every 5 s, exits with code 2 where SMTC does not exist (Windows older than 1809, N editions), and gets `--parent <pid>` so it exits by itself if the app dies without closing it. Nobody opens the exe by hand: the main process starts it with `spawn`, reads it with `readline` and supervises it (`electron/smtc.js`): 10 s without a line and it is presumed stuck and killed; any death is followed by a restart after 1, 2, 4, 8, 16, then 30 s; quitting Noise ends it. It replaced the previous PowerShell loop, which could only see Spotify and paid process start-up for every line.

**Which session wins** (`electron/sessions.js`) — the one that is *Playing*; on a tie, the one that changed state most recently; with nothing playing, the last one paused is kept for 30 s and then hidden. `changing` — the instant between two tracks — inherits the previous status, otherwise another tab that is also playing would steal the slot for a frame. Each browser tab is its own session. One app can be pinned (only the browser, say) and any can be ignored (Discord, Teams).

**The Spotify Web API stays, and wins when it is connected.** It has richer data and the artwork as a URL. Two exceptions: a local player that is not Spotify and is playing beats it — the API cannot see YouTube — and when the API answers `204` while the desktop client plays (Spotify Connect's long-standing habit), the SMTC session covers for it. Spotify on both sides is deduplicated in favour of the API. macOS keeps its Spotify-only AppleScript reading; Linux has the API only.

### Cleaning up YouTube titles

Plain YouTube publishes the *video* title as the title and the *channel* as the artist: "Daft Punk - Get Lucky (Official Video)" by "DaftPunkVEVO". `normalize()` (`electron/normalize.js`) is a pure function that turns that into artist and title, plus how much to trust the guess:

1. A trustworthy source — Spotify, YouTube Music (a browser session with an album filled in), native apps — is used as is.
2. `VEVO`, ` - Topic`, `Official` and `Records` come off the channel name.
3. `()` and `[]` blocks with video keywords — official, video, audio, lyric(s), visualizer, remaster(ed), HD, 4K, clipe, ao vivo, legendado — come off the title.
4. `feat.`, `ft.` and `part.` move to a `featuring` field and stay out of the search.
5. ` - `, ` – ` or ` | ` in the title splits it: artist on the left, song on the right, and that beats the channel name.
6. Duration 0 or over 20 minutes is a live stream or radio, and gets no lookup. Under 40 s is an ad, and hides the lyrics until the next track.

Confidence under 0.5 — a vlog, a podcast — shows the title and skips the lookup. The test table in `test/normalize.test.js` is where new real-world cases go.

### Lyrics: LRCLIB, matching and cache

**Lyrics come from LRCLIB.** Chosen for being genuinely open — no key, no signup, and it returns LRC with timestamps (`syncedLyrics`), plain text (`plainLyrics`) and an `instrumental` flag. Musixmatch, the one Spotify itself uses, gives only an excerpt on its free tier and forbids synced display.

The chain: the local cache answers first; then `GET /api/get` with title, artist, album and duration (only when both album and duration exist — LRCLIB requires them, and plain YouTube publishes no album); then `GET /api/search` on title and artist, with each candidate scored. Synced wins over everything, then instrumental, then plain. Nothing anywhere becomes *no lyrics* and is not looked up again for 24 h.

**Duration is the strongest signal.** Spelling varies between catalogues, but the same recording runs the same length in both. Within 2 s is a strong match, within 5 s acceptable, beyond that a different recording — live, extended, radio edit — whose timings are useless however well the title matches. Title and artist then each need Jaro-Winkler ≥ 0.85 after lower-casing and stripping accents and punctuation; an artist list ("Daft Punk, Pharrell Williams") matches any of its names. On a tie, synced lyrics win.

**Cache** (`electron/lyricsStore.js`): a JSON file in `userData`, keyed `artist|title|rounded duration`. Hits never expire; misses last 24 h; *unavailable* is never cached, because it is an answer about the server, not the song. Each track's manual offset lives in the same file. One request per track change, after an 800 ms debounce, so skipping through ten tracks is not ten lookups.

**LRCLIB wobbles, and a wobble is not an answer.** A `503` there is a few seconds of overload, not a missing song, so every response is classified before anything is decided: `404` means no lyrics, `400` is a malformed request (logged, not repeated), and `429`, `5xx`, timeouts and network errors are retried — 1, 2, 4, 8 s with ±20% jitter, honouring `Retry-After`. Out of attempts, the window says *Lyrics unavailable right now* with a *Try again*, and one silent round follows a minute later. The whole sequence hangs off one `AbortController` per track, so changing songs kills pending retries and a late answer can never paint the previous song's words over the new one. Status codes go to the log, never to the window.

### Keeping time

SMTC does not stream the position. Timeline events arrive around once a second, and in between the renderer extrapolates at 60 fps from the last anchor: `positionMs + (now − lastUpdatedAt) × playbackRate`, only while playing, capped at the duration. A new snapshot that disagrees with the extrapolation by more than 1.5 s is a seek: re-anchor without animation. Under 250 ms it is jitter, and the old anchor stays — re-anchoring on 80 ms of noise would make the active line step back and forth across a boundary. The active line is a binary search over the LRC timestamps, with the track's offset applied; `[` and `]` move it by 250 ms and it is saved per track.

A timeline that cannot be trusted — duration 0, a zero timestamp, or an app that keeps republishing the same position with a fresh timestamp while playing — shows the lyrics as plain text scrolling slowly instead. Highlighting the wrong line is worse than highlighting none.

Under the skin: small artwork, artist · title and the source icon (click it to pin that app), then three lines — previous dimmed, current lit, next dimmed. *Looking for lyrics…*, *No lyrics* and *Instrumental* are quiet and fade in 3 s. The window grows by the height of that strip rather than squeezing the skin. On a line change the skin pulses: the orb's Voronoi cells, the CD Case's stickers.

**Both halves talk to the network through `net.fetch`, not the global `fetch`.** Node's `fetch` — undici — carries its own network stack: it does not read the system proxy and it trusts only the certificate list compiled into Node. Behind a corporate proxy, or with antivirus that opens TLS to inspect it, every request dies before it leaves, always with the same words: `fetch failed`, undici's generic `TypeError` for a connection that never happened, with the actual reason buried in `cause`. `net.fetch` goes out through Chromium — same proxy the embedded browser uses, same trust roots as the operating system, which is where the intercepting certificate was installed in the first place. The two stacks fail for opposite reasons, so the other one stands as fallback and a failure that takes both reports both. And what reaches the log — and, with `NOISE_DEBUG=1`, a tooltip in the window — is the flattened `cause` chain — `ENOTFOUND`, `ECONNREFUSED`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` — plus the body of any HTTP error.

The full map — sources, IPC contracts, states and edge cases — is in [`docs/now-playing.md`](docs/now-playing.md).

---

## Skins

Every skin is a component that receives the same frame: `{ np, positionMs, bands, bass, treble, lyricLineChanged, … }`. It sits in a ref that one loop in `App` updates outside React — read the analyser once, extrapolate the position, find the active line — and each skin reads it inside its own render loop, so nothing re-renders at 60 fps. Switching skins touches neither capture nor lyrics nor IPC: the old one cross-fades out over 300 ms, the window animates to the new one's size, and the outgoing skin disposes its own geometry and textures.

- **Orb** — the sphere above, in its three styles: Wireframe, Hexcore, Sigil. It keeps its own three.js renderer (`createOrb` in `noise-core/`) rather than becoming a React Three Fiber component: the contract is to read the frame ref and never re-render per frame, and it already does exactly that. With no WebGL at all it falls back to a 2D ring drawn from the same bands.
- **CD Case** — below.
- **Lyrics** — only words: more lines, wrapping, in place of the skin.

---

## The CD Case skin

A transparent CD jewel case floats in the corner, with real reflections and refraction and a holographic disc inside. A tap opens it, a drag turns it, and it moves with the music. There is no 3D model anywhere: every piece is generated in code, and every measurement lives in `CASE_DIMENSIONS` — a real jewel case is 142 × 125 × 10 mm and a disc is 120 mm with a 15 mm hole, which is where the numbers come from.

- **Tray** — a `RoundedBox` back plate, outer walls extruded from a framed `Shape` with a rounded bevel, and the inner insert that gives a jewel case its tangle of parallel lines: an inner frame with gaps at the middle of the top, bottom and right, diagonal braces in the inner corners, the rectangular latch on the spine, and tabs touching the disc's edge. **Lid** — a thin rounded plate, a raised rim, an inner step and the snap tabs, built in the hinge's space so opening is a single rotation. **Hinge** — two short cylinders on the left. **Hub** — a large clear rosette: three concentric rings lathed from a 2D profile, with teeth around the hole. **Disc** — a lathed data area with a rounded edge, and a clear ring around the hole. **Inlay** — the current artwork behind the disc. **Shadow** — a blurred rounded rectangle on a plane behind the case, offset down and right: the case floating in front of the screen. On a case that faces the camera, a contact shadow on a floor nobody sees would cost an extra render pass for nothing.

**Plastic.** A jewel case reads by its edges: almost no body, a thin grey line where each surface turns away from you, and white right at the edge. So every plastic part except the lid is a stylised "glass": `MeshPhysicalMaterial` with `ior` 1.49 and clearcoat, transparent, without depth writes (each layer shows through the others: the inner frame through the lid, the hub through the disc's hole), plus a shader that draws that grey band and white edge from the angle between surface and view. The tray floor is the same with a light frosted veil. The lid uses real `transmission`, so the disc shows refracted through it. A scratch map is drawn on a canvas with a fixed seed, at low intensity. The environment is not an HDRI: three light strips and a ring rendered once into a cubemap make the linear highlights along the edges that read as "CD case". Three things matter in a transparent window, and none of them is in the spec's snippet:

- Three's built-in transmission is used, not drei's `MeshTransmissionMaterial`. The latter forces alpha to 1, which paints the desktop behind the plastic black.
- Three itself replaces a transparent clear colour with 50% white before the transmission pass. That avoids black refraction on a web page; over a desktop it turns the case milky. The skin keeps it clear.
- `thickness` is in scene units, and here 1 unit is 100 mm. The spec's 0.6 would be 60 mm of acrylic, and the screen-space refraction would draw a ghost disc beside the real one. 0.02–0.03 is the real wall.

At face-on, acrylic reflects about 4%, which in a transparent window reads as nothing — hence the stylised edges. They are corrections for legibility, not physics. Transparent parts without depth writes paint in the order they are drawn, so the order is fixed: shadow, frosted floor, hub, clear ring and walls, then the lid.

**The disc.** The default Holo disc is near-black metal that reflects little of the environment, so the rainbow shows up in bands and the stickers jump out. On top of the base sits the diffraction of the tracks: for each of two virtual lights, a band where the track tangent is perpendicular to the light/view bisector, coloured by `hue = fract(dot(trackTangent, h) · k + radius · k2)` through a soft spectral palette. The tracks are circles, so each band is a diameter that stays still relative to the light while the disc turns under it, which is how a real disc behaves. The other discs use native iridescence (`iridescenceIOR` 1.3, thickness 100–800 nm) too. Bass stretches the top of the iridescence thickness range, so the rainbow breathes. Treble lights a grain of glints tied to the tracks. The disc spins once every ~1.8 s while music plays, eases to a stop over 1.2 s on pause, and jolts on a track change.

**Stickers** are Noise's own, 16 designs drawn on canvas at start-up into one 2048² atlas: an inflated NOISE wordmark, a LYRICS speech bubble, a PLAY button, a CRT monitor with the orb on screen, the chrome Voronoi orb itself, a mirror ball, a vinyl record, a cassette, headphones, a waveform, music notes, a checkerboard strip, a bolt, four-point stars, a pixel heart, a ringed planet. Each has a thick white paper outline, a drop shadow, a glossy plastic highlight, an optional holographic foil mask, and a 0.2 mm bulge so it catches light differently from the disc. About twenty go on the disc, packed close and slightly overlapping, like stickers stuck on by hand. The one sticker that changes is the label with the current title, tinted with the dominant colour of the artwork (an 8 × 8 canvas, weighted by saturation). The layout is a `{id, angle, radius, scale, rotation}` list from a seed. Double-click the disc to reshuffle it.

| Gesture | Result |
| --- | --- |
| Click the case | Opens or closes the lid: ~105° on a damped spring that overshoots and settles |
| Drag | Turns the case with inertia; X limited to ±35°, Y free; after 4 s idle it eases back to its pose |
| Drag the disc (lid open) | Scratch: the drag speed becomes the disc speed |
| Double-click the disc | Reshuffles the stickers |
| Hover | Tilts 3° toward the cursor |
| Wheel | Zooms between 0.9× and 1.15× |

On hover, a pill under the case shows four discs — **Holo** (stickers, the default), **Prata** (classic silver CD-R, no stickers), **Rosa** (copper, warm iridescence), **Opala** (pearl white, soft iridescence) — plus open/close, inlay on/off, and pause. In v1, pause freezes only the animation. Changing discs lifts the current one out and drops the new one in.

**Clicks go through the empty space.** On every pointer move the renderer raycasts against the case. Over it, or over a control, the window captures the mouse. Anywhere else it calls `setIgnoreMouseEvents(true, { forward: true })`, so clicking around the case reaches whatever is behind it. Native drag regions and click-through do not mix, because the renderer gets no pointer events over a drag region. So in this skin the window is moved by hand, from the strip and the readout.

**Idle GPU is idle.** `frameloop="demand"`: frames are requested only while something moves — the disc turning, the lid spring, inertia, the hover tilt, a line-change pulse. Paused and untouched, nothing is drawn. Quality is *Automatic* by default: the skin averages 90 consecutive frames and steps between High, Medium and Low (device pixel ratio, environment resolution); a level that could not hold becomes a ceiling.

**One case, two hosts.** Everything that makes the case — geometry, materials, stickers, label, shadows, the disc's spin, the disc swap and the light — is `createCdCaseScene` in `noise-core/cd-case/`, in plain three.js. The app hosts it inside React Three Fiber (`CdCaseSkin.jsx` keeps the canvas, quality, hint and disc bar); the portfolio's web demo hosts the same scene with `createCdCase`, its own renderer and no React. The light used to be drei's `<Environment>` with `<Lightformer>`s; it is now the same rectangles rendered once into a cubemap by `criarAmbiente`, so drei is no longer a dependency. Low drops the transmission pass for 25% opacity plus reflections. Without WebGL2 the skin starts at Low, and without WebGL at all it falls back to the 2D orb.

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

- **Size** — *Mini*, *Small*, *Medium* and *Large*: half, 62.5%, 81.25% and all of the skin's full size (the orb is 320×380 at Large, the CD Case 420×480). Same proportions, so the skin keeps the same share of the window, and the mesh re-tessellates to hold its on-screen density. Resizing anchors the bottom-right corner, so the widget stays in its corner instead of walking out of it.
- **Skin** — *Orb*, *CD Case* or *Lyrics* (only the words). **Orb style** picks between *Wireframe*, the mesh sphere; *Hexcore*, a continuous shell with holes opened through it, a lit core behind them, iridescent rims and an aura; and *Sigil*, the same structure in chrome with the ribs pulled thin and the tips drawn out into needles. Pair it with the *Arcane* theme for the canonical purple-and-gold. In silence the holes close to pinholes and the shell reads as solid; a track opens them, each one sized by its own band.
- **Graphics quality** — *Automatic*, *High*, *Medium* or *Low*; it matters for the CD Case.
- **Now playing** — the sidecar's state; *Show lyrics*; *Visible lines* (1, 3 or 5); the lyrics offset for the current track; *Preferred source* (automatic, system media only, Spotify Web only); *Pin source app*; *Ignore apps*; and the Spotify Web connection.
- **Theme** — *Aurora* (violet → cyan, the default), *Ember* (red → amber), *Moss* (green → lime), *Ice* (blue → near-white), and *Drift*, which rotates the hue continuously: a full turn takes about six minutes, slow enough that you notice it has moved rather than watching it move.
- **Spectrum** — show or hide the strip under the orb.
- **Mesh** — turn the orb off and keep only the strip. The window shrinks to fit it — around 60 px tall at Mini, 99 at Large — because an unshrunk window would leave a large transparent area that is invisible but still a drag region, so you would be grabbing the window out of thin air. The renderer measures that height rather than the main process guessing it: the chrome shrinks by media query, so the content height depends on the width in a way only the CSS knows.
- **Reset position** — snaps the window back to the bottom-right corner of whichever monitor your cursor is on.

Turning both Spectrum and Mesh off leaves the readout and the buttons.

Skin, lyrics, sources and quality are remembered in `settings.json` in the app's data folder; size starts at Large every time.

Drag the window by the orb, the readout, or the spectrum strip (in the CD Case, by the track strip or the readout — the case itself turns when dragged). The button row is deliberately not a drag region — an Electron drag region receives no mouse events at all, so anything inside one can never be hovered or clicked.

---

## Running it

```bash
npm install
npm run dev
```

Two processes start: Vite on 5173 and Electron pointing at it. Edits to `src/` hot-reload; edits to `electron/` need a restart.

`npm start` is the other way in: no dev server, Electron loads the built `dist/`. Since `dist/` is gitignored, a fresh pull leaves a stale one behind and you get the previous build with none of your changes — so `start` rebuilds first.

The now-playing sidecar is a .NET 10 program. Build it once, and again only when the C# changes:

```bash
npm run build:sidecar      # needs the .NET 10 SDK; output in sidecar/bin/publish/
```

`npm run dev` starts it by itself from there — nothing is opened by hand. The script closes any running `NoiseNowPlaying.exe` first (a file in use breaks the publish). `sidecar/nuget.config` adds nuget.org for this project, because a machine that only sees *Microsoft Visual Studio Offline Packages* fails restore with NU1101. Behind a corporate proxy, set `HTTP_PROXY`/`HTTPS_PROXY` in the same terminal before building. To check the sidecar alone, run the exe in a terminal and play something: one JSON line per change.

It cross-compiles from any OS (`EnableWindowsTargeting`), but it only runs on Windows. Without it, the tray says so and everything else works — the skins, audio, and the Spotify Web API. `NOISE_SIDECAR=path/to/fake.js` runs any script that speaks the same protocol in its place, which is how the whole flow can be exercised on a machine without SMTC (`test/fixtures/fakeSidecar.js` is one). `NOISE_DEBUG=1` puts technical failure details in tooltips.

**What the `npm run dev` terminal tells you:**

| Log | Meaning | What to do |
| --- | --- | --- |
| `[smtc] exe não encontrado: …` | The sidecar was never built | `npm run build:sidecar` |
| `[smtc] spawn falhou (caminho errado?)` | The exe exists but did not start | Check the path in the log; run the exe by hand |
| `[smtc] saiu com código 2` | No SMTC on this Windows | `winver`: needs 10 1809+, not an N edition without the Media Feature Pack |
| `[smtc] sem heartbeat, reiniciando` | The sidecar hung | Run the exe in a terminal and read the error |
| `[smtc] linha inválida: …` | Something other than JSON on its stdout | Debug output goes to stderr, never stdout |
| `[lyrics] … HTTP 429` | LRCLIB rate limit | Wait; the cache avoids repeats |
| `[lyrics] … net::ERR_PROXY…` / `ERR_TUNNEL…` | The network blocks LRCLIB | Try off VPN, or ask for `lrclib.net` to be allowed |

To package a Windows installer (builds the sidecar too and ships it in `resources/sidecar/` — note that the untrimmed sidecar adds about 42 MB):

```bash
npm run package
```

The app was renamed to Noise. On first launch under the new name, `spotify.json`, the settings and the lyrics cache are copied from the old data folder if they exist.

---

## Layout

```
electron/
  main.js         window, tray, system-audio handler, IPC, sizing per skin
  preload.js      the only bridge into the renderer
  smtc.js         supervises the SMTC sidecar: lines, heartbeat, restarts
  sessions.js     session memory and the active-session rule
  apps.js         AUMID → stable key, label, kind
  normalize.js    YouTube titles → artist, title, confidence
  nowPlaying.js   every source into one NowPlaying; lyrics on or off
  lyrics.js       LRC parsing, Jaro-Winkler, candidate scoring
  lyricsClient.js LRCLIB: classify, retry, debounce, per-track cancel
  lyricsStore.js  the on-disk cache and per-track offsets
  settings.js     settings.json and the old-name migration
  desktop.js      macOS: what Spotify is playing, via AppleScript
  spotify.js      Spotify Web API: PKCE authorisation and now-playing
  rede.js         main-process fetch, out through Chromium
sidecar/
  Program.cs      the SMTC reader, one JSON line per event
shared/
  themes.json     palettes, read by the renderer and the tray
  skins.json      skin names, sizes and lyrics placement
noise-core/        the visuals with no React and no Electron — the web demo copies this folder
  createOrb.js       the orb: scene, loop, sources, crossfade, dispose
  orbMaterial.js     every orb shader, the uniforms, the style table
  voronoi.js, bands.js, sampler.js, procedural.js, spectrum.js, palette.js
  cd-case/
    scene.js         the whole case as one three.js scene: createCdCaseScene
    createCdCase.js  the case with its own renderer and loop, for a plain page
    environment.js   the lightformer cubemap and the two real lights
    dimensions.js    CASE_DIMENSIONS
    variants.js      Holo, Prata, Rosa, Opala
    geometry/        tray, lid, hinge, hub, disc
    materials/       plastic (+ low-quality fallback), holographic disc
    stickers/        designs, atlas, seeded layout, dynamic label
    interaction/     lid spring, drag/inertia/zoom/scratch, hit-test
core-demo.html     both skins in an empty page, no React — /core-demo.html under `npm run dev`
src/
  App.jsx         shell, the per-frame loop, controls, sizing, hit-test
  styles.js       tokens and CSS
  audio/          capture, FFT, log-spaced bands
  lyrics/
    clock.mjs          extrapolation, re-anchoring, active line — pure
    LyricLines.jsx     synced, plain-scroll and state views
    NowPlayingStrip.jsx  artwork, artist · title, source, lines
  skins/
    index.js           the SkinDefinition registry
    SkinHost.jsx       cross-fade between skins
    orb/               thin wrapper over createOrb, and the 2D fallback
    lyrics/            the words-only skin
    cd-case/
      CdCaseSkin.jsx   R3F canvas hosting createCdCaseScene; quality, hint
      interaction/     React hooks over noise-core's lid, drag and hit-test
      DiscBar.jsx      the disc bar
docs/
  now-playing.md   sources, contracts, states and edge cases
test/              `npm test` — normalize table, sessions, matching, cache,
                   sidecar supervisor, orchestration, clock, LRCLIB retry
```

Audio metrics live in refs, not React state — they change sixty times a second and only the render loop reads them. Only the Hz readout crosses into React, and it does so on a timer.

The per-frame `sample()` call lives in `App`'s single loop, not in any skin's: every skin, the strip and the Hz readout read what it leaves in the frame ref, and turning the skin off cannot freeze the strip.

Outside Electron there is no tray and no main process, so the fallback bridge takes commands, now playing, lyrics and settings from `noise:command`, `noise:np`, `noise:lyrics` and `noise:settings` window events instead. The app stays drivable in a plain browser, which is also how the layouts get checked.

Themes live in `shared/themes.json`, not in a module, because the tray menu needs the list too and the main process is CommonJS — it cannot import `src/themes.js`. Both sides read the one file, so a new theme shows up in the menu instead of the menu holding a copy that goes stale.

`paletteAt(theme, seconds)` is a pure function, and both the orb and the strip call it from their own render loops with `performance.now()`. That is what keeps the two halves the same colour while Drift rotates, with no shared state between them — and the clock has to be absolute, since a clock started at mount would put the halves out of step the moment one of them remounts.

---

## Stack

Electron 31 · React 18 · Three.js · React Three Fiber (CD Case host) · Vite · Web Audio API · .NET 10 (SMTC sidecar)
