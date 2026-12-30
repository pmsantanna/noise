# Noise

A transparent CD case that sits in the corner of your screen, spins with whatever your machine is playing, and shows the words in time with it.

Not a full-screen visualizer — a small desktop object. Frameless, transparent, always on top. There are no buttons in the window: just the case and the lyrics. Every option lives in the tray menu.

| | | |
|---|---|---|
| ![The closed case with synced lyrics under it](docs/img/case.jpg) | ![The case open, with the album artwork on the disc](docs/img/open.jpg) | ![The Lyrics skin: only the words](docs/img/lyrics.jpg) |
| The case, with the lyrics under it | Open, with the album artwork on the disc | The *Lyrics* skin |

![The four discs: Holo, Silver, Rose and Opal](docs/img/discs.jpg)

*The four discs: Holo, Silver, Rose and Opal. The track and lyrics in the screenshots are made up.*

---

## Installing

Download `Noise-Setup-x.y.z.exe` from the [Releases](https://github.com/pmsantanna/noise/releases) page and run it. The wizard, in English or Portuguese, lets you choose the folder, a desktop shortcut and whether Noise starts with Windows, and opens the app at the end. It needs 64-bit Windows 10 1809 or later, installs for the current user without asking for administrator rights, and brings everything with it: no Node or .NET required.

To update, run the newer installer over the old one. It closes Noise by itself and keeps your settings.

The installer is not code-signed, so Windows SmartScreen may show *Windows protected your PC*. *More info → Run anyway* continues.

Noise lives in the notification area, next to the clock. Right-click its icon for the menu.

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

Under the skin: small artwork and artist · title, then three lines — previous dimmed, current lit, next dimmed. *Looking for lyrics…*, *No lyrics* and *Instrumental* are quiet and fade in 3 s. The window grows by the height of that strip rather than squeezing the skin. On a line change the CD Case's stickers pulse.

**Both halves talk to the network through `net.fetch`, not the global `fetch`.** Node's `fetch` — undici — carries its own network stack: it does not read the system proxy and it trusts only the certificate list compiled into Node. Behind a corporate proxy, or with antivirus that opens TLS to inspect it, every request dies before it leaves, always with the same words: `fetch failed`, undici's generic `TypeError` for a connection that never happened, with the actual reason buried in `cause`. `net.fetch` goes out through Chromium — same proxy the embedded browser uses, same trust roots as the operating system, which is where the intercepting certificate was installed in the first place. The two stacks fail for opposite reasons, so the other one stands as fallback and a failure that takes both reports both. And what reaches the log — and, with `NOISE_DEBUG=1`, a tooltip in the window — is the flattened `cause` chain — `ENOTFOUND`, `ECONNREFUSED`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE` — plus the body of any HTTP error.

The full map — sources, IPC contracts, states and edge cases — is in [`docs/now-playing.md`](docs/now-playing.md).

---

## Skins

Every skin is a component that receives the same frame: `{ np, positionMs, bass, treble, lyricLineChanged, … }`. It sits in a ref that one loop in `App` updates outside React — read the analyser once, extrapolate the position, find the active line — and each skin reads it inside its own render loop, so nothing re-renders at 60 fps. Switching skins touches neither capture nor lyrics nor IPC: the old one cross-fades out over 300 ms, the window animates to the new one's size, and the outgoing skin disposes its own geometry and textures.

- **CD Case** — below, with the lyrics under it. The default.
- **Lyrics** — only words: more lines, wrapping, in place of the case.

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

The tray's *Disc* menu has four — **Holo** (stickers, the default), **Silver** (classic silver CD-R, no stickers), **Rose** (copper, warm iridescence), **Opal** (pearl white, soft iridescence) — and a switch for the artwork behind the disc. Changing discs opens the lid, lifts the current one out, drops the new one in and closes it again.

**Clicks go through the empty space.** On every pointer move the renderer raycasts against the case. Over it, or over the lyrics strip, the window captures the mouse. Anywhere else it calls `setIgnoreMouseEvents(true, { forward: true })`, so clicking around the case reaches whatever is behind it. Native drag regions and click-through do not mix, because the renderer gets no pointer events over a drag region. So in this skin the window is moved by hand, from the lyrics strip.

**Idle GPU is idle.** `frameloop="demand"`: frames are requested only while something moves — the disc turning, the lid spring, inertia, the hover tilt, a line-change pulse. Paused and untouched, nothing is drawn. Quality is *Automatic* by default: drei's `PerformanceMonitor` steps between High, Medium and Low (device pixel ratio up to 1.5, environment resolution, contact-shadow resolution). Low drops the transmission pass for 25% opacity plus reflections. Without WebGL2 the skin starts at Low, and without WebGL at all the *Lyrics* skin takes its place.

---

## Audio sources

**System audio** — *Listen to system audio* in the tray menu. Optional: the case spins and the lyrics run without it, and with it the disc's rainbow follows the bass and treble. Captures the loopback of your output device, so it reacts to Spotify, YouTube, a game, anything. Windows only: loopback capture is the one thing Chromium exposes on Windows and not on macOS or Linux.

**A file** — Drag an audio file onto the window. Works everywhere. Loops until you stop it.

---

## Controls

Everything is in the tray menu. Click the tray icon to show or hide the window.

- **Listen to system audio / Stop** — connect to or release the system audio.
- **Skin** — *CD Case* or *Lyrics* (only the words).
- **Disc** — *Holo*, *Silver*, *Rose* or *Opal*, and the artwork behind the disc.
- **Size** — *Mini*, *Small*, *Medium* and *Large*: half, 62.5%, 81.25% and all of the skin's full size (420×480 for the CD Case). Resizing anchors the bottom-right corner, so the widget stays in its corner.
- **Graphics quality** — *Automatic*, *High*, *Medium* or *Low*.
- **Now playing** — the sidecar's state; *Show lyrics*; *Visible lines* (1, 3 or 5); the lyrics offset for the current track; *Preferred source* (automatic, system media only, Spotify Web only); *Pin source app*; *Ignore apps*; and the Spotify Web connection.
- **Always on top** — keep the window above everything, including full-screen apps.
- **Start with Windows** — the same switch the installer offers. Only in the installed app.
- **Click-through** — let every click pass to whatever is underneath.
- **Reset position** — snaps the window back to the bottom-right corner of whichever monitor your cursor is on.

Skin, disc, lyrics, sources and quality are remembered in `settings.json` in the app's data folder; size starts at Large every time.

Drag the CD Case window by the strip under it — the case itself turns when dragged. The Lyrics skin drags from anywhere.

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

The installer lands in `release/`. Run it on Windows: on Linux it needs a working 32-bit Wine.

GitHub does the same on a Windows machine (`.github/workflows/windows.yml`). Every push that touches the app builds the installer, installs it, opens the app, updates it, uninstalls it and keeps the `.exe` as an artifact of the run. To make a release, raise `version` in `package.json`, merge, and push the matching tag:

```bash
git tag v0.4.1
```

```bash
git push origin v0.4.1
```

Tag an up-to-date `main`: a tag on an older commit does not carry the release step. That creates a **draft** release with the installer attached. Try it, then publish the draft.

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
  skins.json      skin and disc names, sizes and lyrics placement
src/
  App.jsx         shell, the per-frame loop, sizing, hit-test
  styles.js       tokens and CSS
  audio/          capture, FFT, log-spaced bands
  lyrics/
    clock.mjs          extrapolation, re-anchoring, active line — pure
    LyricLines.jsx     synced, plain-scroll and state views
    NowPlayingStrip.jsx  artwork, artist · title, lines
  skins/
    index.js           the SkinDefinition registry
    SkinHost.jsx       cross-fade between skins
    lyrics/            the words-only skin
    cd-case/
      CdCaseSkin.jsx   scene, quality, hint
      dimensions.js    CASE_DIMENSIONS
      geometry/        tray, lid, hinge, hub, disc
      materials/       plastic (+ low-quality fallback), holographic disc
      stickers/        designs, atlas, seeded layout, dynamic label
      interaction/     lid spring, drag/inertia/zoom/scratch, hit-test
      variants.js      the finish of each disc
docs/
  now-playing.md   sources, contracts, states and edge cases
test/              `npm test` — normalize table, sessions, matching, cache,
                   sidecar supervisor, orchestration, clock, LRCLIB retry
```

Audio metrics live in refs, not React state — they change sixty times a second and only the render loop reads them.

The per-frame `sample()` call lives in `App`'s single loop, not in any skin's: both skins and the lyrics read what it leaves in the frame ref.

Outside Electron there is no tray and no main process, so the fallback bridge takes commands, now playing, lyrics and settings from `noise:command`, `noise:np`, `noise:lyrics` and `noise:settings` window events instead. The app stays drivable in a plain browser, which is also how the layouts get checked.

Skin and disc names live in `shared/skins.json`, not in a module, because the tray menu needs the list too and the main process is CommonJS. Both sides read the one file.
