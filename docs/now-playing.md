# Now playing & lyrics — how it works

Findings from Phase 0 of the "LRCLIB retry, error messages and Spotify connection" spec, plus the decisions taken. State as of 2026-10-01.

## Local detection

| | |
| --- | --- |
| Module | `electron/desktop.js` |
| Process | Main process |
| Windows | SMTC (`Windows.Media.Control`), read by a long-lived PowerShell that prints one JSON line about every 900 ms. Picks the session whose `SourceAppUserModelId` matches `Spotify`. This is *not* the `Spotify.exe` window title. |
| macOS | Spotify's AppleScript dictionary via `osascript`, one process per poll. It checks `is running` first so it never launches Spotify. |
| Linux | None. Spotify's MPRIS reports `Position` as 0, so there is no usable clock. Linux relies on the Web integration only. |
| Track id | Synthesised as `local:artist\|title`, because SMTC has no Spotify id. |

**How it reaches the UI:** `main.js` runs a polling loop (`checarLetra`) only while the Lyrics skin is visible. The loop polls every 3 s while a track is playing and every 8 s otherwise. Each reading goes to the renderer over IPC on the `lyrics:state` channel (`webContents.send`). `preload.js` exposes it as `window.ruido.onLyrics`, and `App.jsx` keeps it in state and passes it to `Lyrics.jsx`.

The order is local first, then the Web API, only when the local source returns nothing.

## Spotify Web integration

| | |
| --- | --- |
| Module | `electron/spotify.js` |
| Flow | Authorization Code + PKCE (no client secret). Consent opens in the system browser, and a loopback HTTP server on `127.0.0.1:8888` catches the callback. |
| Redirect URI | `http://127.0.0.1:8888/callback` |
| Scopes | `user-read-currently-playing user-read-playback-state` |
| Client ID | **No ID is hard-coded.** It is read from `SPOTIFY_CLIENT_ID` (env) or `clientId` in `<userData>/spotify.json`. Each user registers their own app. |
| Token storage | `<userData>/spotify.json`, plain JSON. Only the **refresh token** is persisted. The access token lives in memory and is refreshed 30 s before it expires. A `400` on refresh (revoked grant) wipes the token. |
| Endpoint | `GET /v1/me/player/currently-playing` |

**What it gives that local detection does not:**
- **Linux**, where there is no local source.
- **Playback on another device**, such as a phone or another computer through Spotify Connect.
- A real Spotify track id.

**What it does *not* add:** position accuracy. On Windows and macOS, the local source already provides the position (SMTC `Position` + `LastUpdatedTime`, AppleScript `player position`). The Web API's `progress_ms` has network latency on top. It also has a known flaw: the desktop client often does not publish to Connect, and the API answers `204` while music plays. That flaw is why local detection exists.

## State of the dev key — ⚠️ not verified

The repository has no client ID, so there is no shared dev app to check: whether the app still exists depends on what each user registered. The Developer Dashboard and an end-to-end OAuth run could not be checked from this environment.

**To do by hand, once:** in the Spotify Developer Dashboard, confirm that the app exists and that its redirect URI is exactly `http://127.0.0.1:8888/callback`. Then run with `SPOTIFY_CLIENT_ID=<id>` on a machine with no local source (or with Spotify closed), switch to the Lyrics skin, click **Connect Spotify**, and confirm that a track shows up. Record the result here.

## Where the "Connect Spotify" button came from

- `src/components/Lyrics.jsx` rendered it in two places:
  1. `status === 'desconectado'` (no local source available and not connected): "Connect Spotify to follow along." + **Connect**.
  2. The message branch (`buscando`, `nao-encontrada`, `erro-letra`, …) whenever `estado.conectado === false`.
- **The hypothesis held, in part.** Branch 2 meant the button showed next to *every* lyric message, including "Lyrics lookup failed.", whenever the Web API was not connected. That was the case even with the desktop app detected and playing. The button followed "Web not connected" and ignored whether a local track was detected. Because it lived inside the lyric failure screen, it looked tied to the failure.
- The tray menu also always showed **Connect Spotify…**, even with no client ID, where clicking it failed quietly with `sem Client ID`.

## LRCLIB client (before)

| | |
| --- | --- |
| Endpoints | `GET /api/get` (exact: track, artist, album, duration), then `GET /api/search` when the exact lookup has no synced lyrics |
| Timeout | None |
| User-Agent | `ruido/2.0 (https://github.com/pmsantanna/noise)` ✓ |
| Retry | None. Any non-404 status threw `LRCLIB <status>`. |
| Cache | `Map` keyed by track id, never expired, **including errors**. A single 503 left "Lyrics lookup failed." in place for that track until the app restarted. The raw `LRCLIB 503` string was shown in red. |

## What changed

### Requirement 1: retry (`electron/lyricsClient.js`)

- `classify(response | error)` → `success | not_found | transient | fatal`. 429 and 500/502/503/504 are transient, as are network errors and timeouts. 404 is `not_found`. Any other status, including 400, is fatal.
- Waits of 1, 2, 4 and 8 s with ±20% jitter, up to 5 attempts. On a 429, the wait is `max(backoff, Retry-After)`. Each attempt has an 8 s timeout.
- Each request (`/get` and `/search`) has its own retry sequence.
- One `AbortController` per track. When the track changes, both in-flight requests and backoff sleeps are cancelled, and late responses are discarded.
- When retries run out, the state is `unavailable` and **one** silent round runs 60 s later if the same track is still current. The UI stays on `unavailable` during that round and does not flash back to loading.
- In-memory cache keyed by `artist|title|duration(s)`:
  - Hits are kept for the session.
  - `not_found` and fatal results are kept for 24 h.
  - `unavailable` results are never cached.
- The lookup runs outside the polling loop. Its retries can take tens of seconds, and they no longer stall re-anchoring.
- 400: no retry, and the failed request is logged with its parameters.
- Logs go to the main-process console as `[lyrics] {...}` with URL, attempt number and reason.

### Requirement 2: UI states

| `status` | Text |
| --- | --- |
| `idle` | Nothing playing. |
| `loading` | Looking for lyrics… (fixed through all retries) |
| `ready` | the lyrics |
| `not_found` | No lyrics for this track. (also covers "plain lyrics only" and 400) |
| `unavailable` | Lyrics unavailable right now. + **Try again** |
| `source-error` | Spotify is not answering. (Web connected but the API failed) |

- No HTTP code or provider name appears on screen.
- With `RUIDO_DEBUG=1`, the technical detail becomes a tooltip on the message.
- **Try again** sends IPC `lyrics:retry`, which clears the negative cache entry for the track and restarts the sequence.

> Strings are in English to match the rest of the UI (Listen, Pin, Ghost…). The spec's Portuguese copy maps one to one.

### Requirement 3: button and decision

**Decision: A, keep the Web integration as a fallback.** It is the only source on Linux and for playback on other devices, which local detection cannot cover. The dev key could not be verified here (see above). If the manual test shows the key is dead *and* Linux and other devices do not matter, switching to B means deleting `spotify.js`, the `spotify:*` IPC, and the tray entry.

- The button left the lyric area. It now has its own row above the controls and depends only on `showConnect`, computed in `main.js`:
  `showConnect = !localTrackDetected && hasClientId && !connected`
- Lyric state is not an input, so no lyric failure can show or hide the button.
- The app has no settings window, so the tray menu plays that role. **Sources** shows the local source, plus one of three entries for the Web integration:
  - `Spotify Web: connected` when connected.
  - `Connect Spotify Web…` when it has a client ID but no token.
  - `Spotify Web: off (no Client ID)` otherwise.
- Without a client ID, the integration is effectively off, which matches "off by default".

## Tests

`npm test` uses `node --test` and needs no extra dependencies or network. `test/lyricsClient.test.js` covers:
- the `classify()` table;
- backoff values and jitter bounds;
- `Retry-After` parsing;
- with Node's mock timers: real backoff timing, 429 + `Retry-After: 3` waiting at least 3 s, and the 8 s timeout;
- every lyric-related acceptance criterion, run through the controller.

The one criterion not covered by unit tests, "with Spotify desktop playing, the button never appears", follows from the `showConnect` formula, which does not read lyric state. It was also checked by rendering each state in Chromium.
