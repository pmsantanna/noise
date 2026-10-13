# Now playing, lyrics and skins: how it works

This doc maps the spec "Now Playing do Windows, Letras universais e Skin CD Case" (2026-10-13) to the code: the sources, the data contracts, the states, the edge cases, and where the code departs from the spec and why. The earlier doc (LRCLIB retry, error messages, Spotify connection) is folded in. Those decisions still hold.

## Sources

| Source | Module | Platform | Notes |
| --- | --- | --- | --- |
| SMTC (any player) | `sidecar/Program.cs` + `electron/smtc.js` | Windows 10 1809+ | One JSON line per event; supervised, restarted with backoff |
| Spotify Web API | `electron/spotify.js` | all | Only when connected (user's own Client ID, PKCE). Preferred when it has a track |
| AppleScript (Spotify) | `electron/desktop.js` | macOS | Kept from before; the spec leaves macOS out of the universal now playing |

All sources converge in `electron/nowPlaying.js` into one `NowPlaying`.

### The sidecar

- `GlobalSystemMediaTransportControlsSessionManager.RequestAsync()`, then `SessionsChanged` and `CurrentSessionChanged`. For each session: `MediaPropertiesChanged`, `PlaybackInfoChanged` and `TimelinePropertiesChanged`.
- Every event emits a **full snapshot** of the session, debounced 60 ms (a track change fires all three events at once). A 1 s sweep re-reads the cheap state (status and timeline) and emits only on change, because not every app fires `TimelinePropertiesChanged`.
- Media properties, including the thumbnail stream, are re-read only after `MediaPropertiesChanged`. Artwork goes as base64 only when its SHA-1 changes. After that, only `artworkHash` travels.
- `sessionId` is `AUMID#n`. Several browser tabs share one AUMID, and the counter is what tells them apart.
- `lastUpdatedAt` is `0` when SMTC has no `LastUpdatedTime` (it reports `DateTimeOffset.MinValue`, the year 1601). The main process reads 0 as "don't extrapolate".
- Heartbeat every 5 s. Exit code **3** means Windows older than 1809. EOF on stdin means exit 0: the sidecar dies with the app.
- Build: `npm run sidecar:build` (`dotnet publish`, self-contained, single file, trimmed, compressed). The output is **10.7 MB**, within the 20 MB installer budget, and cross-compiles from Linux with `EnableWindowsTargeting`.

### Supervisor (`electron/smtc.js`)

| State | Meaning | Tray shows |
| --- | --- | --- |
| `starting` / `running` | Up | System media: on |
| `restarting` | Died or went silent for 10 s; next attempt after 1, 2, 4, 8, 16, 30 s (resets after 60 s of stable life) | restarting… |
| `unsupported` | Exit code 3 | needs Windows 10 1809 or later |
| `missing` | `sidecar/dist/NoiseNowPlaying.exe` (dev) or `resources/sidecar/…` (packaged) not found | sidecar not built |
| `unavailable` | Not Windows | Windows only |

`NOISE_SIDECAR=<script.js | exe>` replaces the sidecar. A `.js` file runs under Electron's own Node.

## Active session (`electron/sessions.js`)

1. Ignored apps are dropped. With an app pinned, only that app competes.
2. A *Playing* session wins. On a tie, the one whose status changed most recently wins.
3. `changing` inherits the previous status, so another tab doesn't flash in between tracks.
4. With nothing playing, the most recently paused session stays for 30 s. A timer re-evaluates when the 30 s run out.

App keys come from `electron/apps.js`: lower-case, without `.exe`, the `#n` tab suffix, or the Store package hash. Pinning "Chrome" covers every tab.

**Untrustworthy timeline:** duration 0, `lastUpdatedAt` 0, or the same position republished with fresh timestamps while playing for 4 s. Any of these sets `timelineOk = false` until the next track.

### Choosing between sources (automatic)

1. A local session that is playing and isn't Spotify wins. The Web API can't see it.
2. Otherwise the Web API wins if it has a track, as long as it's playing or nothing local is playing. This is the dedupe for Spotify on both sides.
3. Otherwise the local session wins. This covers the Web API's `204` while the desktop client plays.

*Preferred source* in the tray forces one side. Pinning a non-Spotify app takes the Web API out entirely.

## Normalization (`electron/normalize.js`)

`normalize({ app, title, artist, album, durationMs, trusted? }) → { artist, title, featuring, confidence, kind }`

`kind` is an addition to the spec: `track`, `stream` (no lookup) or `ad` (lyrics hidden until the next track). The rules run in the spec's order. Details that the spec doesn't spell out:

- **Trusted** means any app that isn't a browser, or a browser session with an album filled in. YouTube Music and the Spotify and Deezer web players fill in the album; plain YouTube doesn't. The Spotify Web API is always trusted.
- **Duration 0 from a trusted app is not a stream.** It's an app that doesn't publish a timeline, and the lyrics view handles that case with plain scrolling.
- **Ads:** duration between 0 and 40 s, or a title like `Advertisement` / `Anúncio`.
- **Separators** need spaces around them, so `Jay-Z` stays whole. `|` segments that are only video keywords, or repeat the channel name, are dropped first. `Song - Artist` is flipped only when the right side matches the channel.
- **`part.`** needs its dot. "Part 2" is part of the song title.
- **Confidence:** trusted 0.95; separator confirmed by the channel 0.95, unconfirmed 0.85; `- Topic` channel 0.9. A channel name used as the artist starts at 0.4, with +0.3 when a video block was removed, +0.2 for a VEVO/Official/Records suffix, and +0.1 for a 1.5–8 min duration. Below 0.5, no lookup happens and only the title shows.
- Removed blocks are allowed a few extra keywords beyond the spec's list: *oficial*, *vídeo*, *videoclipe*, *letra*, *legendada*, *tradução*, *MV*.

New real-world cases go into the table in `test/normalize.test.js`.

## Lyrics

### Lookup chain

1. Cache (`electron/lyricsStore.js`, `userData/lyrics-cache.json`), checked immediately.
2. *Noise's current Spotify provider*. There has never been one besides LRCLIB, so this step is the next two with Spotify's exact album and duration as input.
3. `GET /api/get`, skipped when the duration is 0.
4. `GET /api/search`, then `pickBest`.
5. Nothing found becomes `{ kind: 'none' }`, cached for 24 h.

The network steps run only after **800 ms** on the same track. Preference order: synced from the exact lookup, synced from the search, instrumental, plain from the exact lookup, plain from the search. A `400` on `/get` doesn't stop the search.

### Scoring

Duration first: up to 2 s is a strong match, up to 5 s acceptable, beyond 5 s discarded. Then title and artist each need Jaro-Winkler ≥ 0.85, computed after removing accents, punctuation and feat/remaster suffixes. An artist list matches if any one of its names does. Order: duration tier, then synced first, then similarity. With no duration on our side, only similarity decides.

### Retry and states

These are unchanged from the earlier spec. `classify()` sorts each response into `success | not_found | transient | fatal`. Transient failures retry after 1, 2, 4 and 8 s with ±20% jitter, honouring `Retry-After`, with an 8 s timeout per attempt. Once retries run out, the state is `unavailable` and one silent retry follows 60 s later. Each track has its own `AbortController`, and an answer whose `trackKey` is no longer current is dropped. `unavailable` is never cached.

| `lyrics:update.status` | Meaning | On screen |
| --- | --- | --- |
| `loading` | debounce or request in flight | *Looking for lyrics…* (fades in 3 s) |
| `ready` + `synced` | — | 3 lines, active one lit |
| `ready` + `plain` | — | slow scroll proportional to the track |
| `ready` + `instrumental` | — | *Instrumental* (fades in 3 s) |
| `ready` + `none` | — | *No lyrics for this track.* (fades in 3 s) |
| `unavailable` | LRCLIB down or rate-limited | *Lyrics unavailable right now.* + **Try again** |
| `skipped` | `reason`: `stream`, `ad`, `low-confidence` or `off` | title only; for `ad`, nothing |

## Timing (`src/lyrics/clock.mjs`)

- Position is `positionMs + (now − lastUpdatedAt) × playbackRate`, only while playing, capped at the duration.
- A new snapshot more than **1.5 s** away from the extrapolated position is a seek: the view re-anchors without animation. Under **250 ms** with the same status, the old anchor stays.
- The active line is found by binary search at `position + offsetMs`. The line change animates over 150 ms.
- When `timelineOk` is false, synced lyrics are shown as plain text.
- `[` / `]` shift the offset by ±250 ms per track, persisted through `lyrics:offset`. The tray has the same actions plus *Reset*.

## Data contracts

```typescript
type SidecarEvent =
  | { type: 'session'; session: SmtcSession }
  | { type: 'removed'; sessionId: string }
  | { type: 'heartbeat'; ts: number }
  | { type: 'error'; message: string };

type SmtcSession = {
  sessionId: string;        // AUMID#n (one per tab)
  app: string;              // AUMID: 'Chrome', 'MSEdge', 'Spotify.exe', …
  title: string;
  artist: string;
  album?: string;
  status: 'playing' | 'paused' | 'stopped' | 'changing';
  positionMs: number;
  durationMs: number;
  lastUpdatedAt: number;    // epoch ms; 0 = no timeline
  playbackRate: number;
  artworkHash?: string;
  artworkBase64?: string;   // only when the hash changes
  artworkMime?: string;     // + to the spec
};

type NowPlaying = {
  source: 'smtc' | 'spotify-web' | 'applescript';  // + applescript (macOS)
  app: string;
  appLabel: string;         // + 'Chrome', 'VLC', …
  appKind: string;          // + spotify | browser | vlc | …  (icon)
  pinned: boolean;          // + this app is the pinned one
  sessionId: string;        // +
  artist: string;
  title: string;
  featuring: string[];      // +
  album: string;            // +
  rawTitle: string;
  rawArtist: string;        // +
  status: SmtcSession['status'];
  positionMs: number;
  durationMs: number;
  lastUpdatedAt: number;
  playbackRate: number;     // +
  timelineOk: boolean;      // +
  artworkUrl?: string;
  confidence: number;
  kind: 'track' | 'stream' | 'ad';   // +
  trackKey: string;         // + 'artist|title|seconds', sticky while the track is the same
};

type Lyrics =
  | { kind: 'synced'; lines: { tMs: number; text: string }[]; provider: string }
  | { kind: 'plain'; text: string; provider: string }
  | { kind: 'instrumental' }
  | { kind: 'none' };
```

### IPC (`contextBridge`, `window.noise`, no `nodeIntegration`)

| Channel | Direction | Payload |
| --- | --- | --- |
| `np:update` | main → renderer | `NowPlaying \| null`, sent only when something changed |
| `lyrics:update` | main → renderer | `{ trackKey, status, lyrics: Lyrics \| null, offsetMs, reason?, debug? }` |
| `lyrics:offset` | renderer → main | `{ trackKey, offsetMs }` → saved value |
| `np:pin-source` | renderer → main | `app \| null` |
| `skin:set` | renderer → main | `skinId`, persisted |
| `window:hit-test` | renderer → main | `boolean`: cursor over something opaque |
| `settings:get` / `settings:set` / `settings:update` | both ways | settings |
| `lyrics:retry` | renderer → main | *Try again* |
| `window:drag` | renderer → main | `'start' \| 'stop'` (moves the window by hand in the CD Case) |
| `ui:extra-height` | renderer → main | height of the lyrics strip; the window grows by this much |

## Skins

```typescript
type SkinFrame = {                 // App's frameRef, written once per frame
  np: NowPlaying | null;
  lyrics: LyricsUpdate | null;     // +
  positionMs: number;
  playing: boolean;                // +
  bands: Float32Array;
  bass: number;
  treble: number;                  // last quarter of the bands, smoothed
  level: number;                   // +
  lyricLineChanged: boolean;
  lineIndex: number;               // +
  lineChangedAt: number;           // + (performance.now) — for pulses under frameloop="demand"
  seekAt: number;                  // +
  trackChangedAt: number;          // +
};
```

`SkinDefinition` is `{ id, name, size, lyricsPlacement, Component }`. The first four live in `shared/skins.json`, because the main process sizes the window from them. `Component` receives `{ frameRef, env }`. `env` is an addition to the spec: it carries the slow-changing data (theme, settings, `np`, `lyr`) and two hooks (`setHitTest`, `setSettings`).

### Departures from the spec, and why

- **The orb isn't an R3F component.** It keeps its own three.js renderer. The spec's contract is to read `frameRef` and never re-render per frame, and it already did that. Rewriting 1,200 lines of shader and physics to change who calls `render()` would change nothing visible.
- **`.js`/`.jsx`, not `.ts`/`.tsx`, under `src/skins/`.** The project is JavaScript. The file tree follows the spec's suggested structure otherwise.
- **Plastic transmission.** The spec allows either `MeshTransmissionMaterial` or `transmission`. I used three's built-in `transmission`, because drei's material forces alpha 1, which in a transparent window paints the desktop behind the case black. I also undo three's "transparent clear → 50% white" before the transmission pass (same reason), and set `thickness` to 0.02–0.03 in scene units (1 = 100 mm). The quality tiers therefore vary DPR, environment resolution and contact shadows; there are no `samples`.
- **Lyrics placement.** Below the skin, and the window grows to fit it. The skin keeps its size.
- **Spotify connect button.** It moved to the tray only (*Now playing → Connect Spotify Web…*), alongside the other settings.

## Edge cases

| Situation | Behavior | Where |
| --- | --- | --- |
| Several YouTube tabs | One session per tab (`AUMID#n`); the playing one wins, a tie goes to the most recent change | sidecar, `selectSession` |
| Ad on YouTube or Spotify | `kind: 'ad'` (duration < 40 s or ad title): the strip is hidden until the next track | `normalize` |
| Vlog, live, podcast | `confidence < 0.5` or `stream`: no lookup, title only | `normalize`, `nowPlaying` |
| Spotify on both sources | Web API wins | `escolherFonte` |
| Sidecar hangs or disappears | 10 s without a line → killed; restarts after 1 s … 30 s; the skin keeps running without track data | `smtc.js` |
| Windows older than 1809 | Exit code 3, feature off, the tray says so | sidecar, `smtc.js` |
| LRCLIB down or 429 | `unavailable`, not cached; retried silently once, and again the next time the track plays | `lyricsClient` |
| Track changes mid-lookup | Request aborted; a late answer is dropped by `trackKey` | `lyricsClient` |
| Wrong timestamps | `[` / `]` per track, persisted | `lyricsStore` |
| Weak GPU, no WebGL2 | CD Case starts at Low; with no WebGL at all, the 2D orb | `webgl.js`, `CdCaseSkin`, `OrbSkin` |
| Nothing playing | Case closes, disc stops, label shows "—" | `CdCaseSkin` |

## Acceptance criteria: what was checked here

The development environment is Linux, so anything that needs real SMTC was checked up to the sidecar protocol boundary.

| Criterion | Status |
| --- | --- |
| Official YouTube video with Spotify closed shows correct artist and title in ≤ 2 s | **Logic verified:** `normalize` table, plus Electron end-to-end with a fake sidecar (Chrome session → "Daft Punk · Get Lucky" in the strip). **Needs Windows:** the real SMTC timing |
| Synced lyrics stay within 500 ms | Clock tested (extrapolation, re-anchoring). **Needs Windows + LRCLIB** to measure against real playback |
| Pause, resume and seek reflected in ≤ 1.5 s | Sidecar reacts to events plus a 1 s sweep; re-anchoring tested. **Needs Windows** |
| Switching between two playing tabs follows the rule without flashing | `selectSession` tests, including `changing` |
| Live / lofi radio doesn't trigger a lookup | `normalize` and `nowPlaying` tests |
| Killing the sidecar → back on its own in ≤ 10 s | Supervisor tests with a fake sidecar (silent → killed and restarted; crash → backoff) |
| Spotify Web API flow unchanged | Same `spotify.js` (plus artwork); orchestrator test with the Web API connected |
| Installer grows ≤ 20 MB | Sidecar is 10.7 MB uncompressed; R3F and drei add ~80 KB gzipped to a lazily loaded chunk |
| CD Case: no .glb / .gltf / .obj / HDRI | All geometry and textures are generated in code; environment comes from `Lightformer`s |
| Refraction of the disc, linear highlights on the edges | Checked in Chromium (SwiftShader) screenshots |
| Lid spring, drag with inertia, return to pose | Implemented; spring checked in screenshots. **Needs a real GPU** for feel |
| Disc spins only while playing, slows down on pause | Implemented (`GIRO_ALVO`, `FREIO`) |
| Iridescence reacts to bass | `iridescenceThicknessRange[1]` follows the smoothed bass |
| Label shows the current title | Checked in screenshots |
| Clicks on transparent areas reach the app behind | Implemented (`window:hit-test` + `setIgnoreMouseEvents(…, { forward: true })`). **Needs Windows** to confirm |
| 60 fps on Iris Xe at Medium; GPU near 0% when paused and idle | `frameloop="demand"` plus a watcher that only asks for frames while something moves. **Needs the hardware** |

## Risks still open

- **LRCLIB coverage for less-known Brazilian music:** measure the hit rate in the first weeks. The `[lyrics]` logs record every miss.
- **Lyrics licensing in a public release:** decide before publishing.
- **Browser timeline quality:** it depends on each site's Media Session. The untrustworthy-timeline detection falls back to plain lyrics.
- **Antivirus and unsigned single-file .NET executables:** sign the build, or move to napi-rs.
- **Transmission in a transparent window on weak GPUs:** Low drops the transmission pass, and `PerformanceMonitor` steps down by itself.
- **Open question:** stream overlay (OBS) over a `localhost` WebSocket, reusing the same `NowPlaying`, in v2.
