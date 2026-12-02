# CYBER CYPHER Alpha

**Current Alpha version:** `1.0.0-alpha`. Previous Alpha owner sign-off is recorded in [`production/ALPHA-FINAL-SIGNOFF.md`](production/ALPHA-FINAL-SIGNOFF.md). The **12 November 2026 gameplay-clarity update** passed its new automated QA, but has not received an independent physical-device acceptance on that specific commit. See [`CYBER-CYPHER-PLAY-REVIEW.md`](CYBER-CYPHER-PLAY-REVIEW.md) for evidence and remaining checks.

A 2035 cyberpunk team word-spy party game for a TV and phones, for 2–10 players. Two hacker crews race to find their own words on a **5 × 5 grid of 25**. Only each crew's Operator knows which word is which, and they may say just one word and a number. Hit the Zero Day and you lose.

- `GAME-DESIGN.md`: rules, modes, screens, narrator and the tutorial script
- `ASSET-MANIFEST.md`: original asset specification; approved native portraits and audio are now integrated, not merely placeholders
- `CHATGPT-ART-AUDIO-PROMPT.md`: the prompt for ChatGPT + Creative Claw to make the art and audio

---

## 1. Play it on your own computer

1. Install **Node.js 20 or newer** from [nodejs.org](https://nodejs.org) (the "LTS" button).
2. Open a terminal in this folder. On Windows: click the File Explorer address bar, type `powershell`, press Enter.
3. Run `npm install` once.
4. For local play on this computer, run `npm start` and open `http://localhost:3000`.
5. For phones on Wi-Fi, find the computer’s private IPv4 address first (`ipconfig` on Windows). Set `ALLOWED_ORIGINS` to that exact address **including** the scheme and port, then start the server. Replace the example IP with yours.

   PowerShell

   ```powershell
   $env:ALLOWED_ORIGINS = 'http://192.168.1.23:3000'
   npm start
   ```

   Bash

   ```sh
   ALLOWED_ORIGINS=http://192.168.1.23:3000 npm start
   ```

6. Open that same LAN URL on the computer connected to the TV. The QR uses the address you opened on the TV. Connect phones to the same Wi-Fi, scan the QR, enter a codename and join. Players can change their assigned avatars in the lobby.
7. Select **Practice** for one guided turn, or **Start** to play a scored game.

To stop the game, press **Ctrl + C** in the terminal.

## 2. Test it on your own with bots

In PowerShell, type: `$env:BOTS=1; npm start`

Join on one phone, then press **ADD BOT** in the lobby for each extra seat. Bots play every role, so you can run full games alone. Leave bots off for real game nights.

## WebSocket Origin security

WebSocket upgrades are accepted from `https://cyber-cypher-j2ry.onrender.com`, from `http://localhost:<port>` and `http://127.0.0.1:<port>` for local testing, and from exact additional origins in the `ALLOWED_ORIGINS` environment variable. A rejected upgrade returns HTTP 403 and is logged. Clients omitting the `Origin` header (for example CLI test tools) work only when `NODE_ENV` is not `production`.

To add a custom domain on Render without changing code, set `ALLOWED_ORIGINS=https://games.example.com` under the service's environment variables; multiple entries are comma-separated. Include the scheme and, if non-default, the port. The variable takes **origins**, not paths or wildcard domains.

**Local Wi-Fi hosting:** When phones open a QR link using a computer's private LAN IP (for example `http://192.168.1.23:3000`), this is not a localhost origin. Explicitly set `ALLOWED_ORIGINS=http://192.168.1.23:3000` on the local server for those phones. The default Render QR flow needs no extra setting. Do not point the automated test tools at an active game server.

## 3. Live hosted game (Render)

The existing live service is **https://cyber-cypher-j2ry.onrender.com**, connected to `connex222/CYBER-CYPHER` branch `main` with automatic deployment, build `npm install`, start `node server.js` and health check `/healthz` (Render Free, Frankfurt). Open it on the TV and scan the lobby QR code on each phone.

Free services can sleep while idle. Open the TV page before a session to wake the service.

### Restart recovery

By default rooms are held in memory. To resume after a process restart, set `CC_CHECKPOINT_DIR` to a writable private directory outside `public/`. For hosted play, use a persistent disk on a single server instance. The checkpoint includes private boards and seat credentials. The server writes it about once per second and on graceful shutdown. Recovery retains the room code, boards, seats, scores and clocks. Live rounds wait for the TV and the players needed for the current phase before resuming. Pending votes need to be cast again. Keep the original TV and phone tabs open so they can rejoin using their saved seats. If the room is unavailable, the TV offers a fresh room and phones can scan its new QR.

### Measure pacing in the room

Start with `CC_PLAYTEST=1` to log timing events in the server console. The log records room joins, clue and turn timings, vote withdrawals, locks, reveals and pauses. It excludes player names, words and seat credentials. Use `roomMs` to compare joins to the first clue and `activeMs` to compare in-round events without pause time.

Run one four-player and one six-player game on a physical TV and phones. For each, time the first QR scan to the first clue with a stopwatch, note how long the inactive crew waits, and ask a Runner to withdraw a vote during the lock. Confirm HALO is audible, try a phone refresh and check that the Operator can type while reading the board. Compare the two sessions before changing timers.

## Controls

| Where | Control | What it does |
|---|---|---|
| TV | Click / remote | Menus, Training, Start |
| TV | **← →** | Step through Training |
| TV | **Play / Pause / Stop / Replay / Mute / Back / Next** | Control HALO's eleven recorded tutorial chapters without competing narration |
| TV | **Space** | Pause or resume a game |
| TV title and QR lobby | **FULL SCREEN / EXIT FULL SCREEN** button | Toggle immersive display without losing the current room |
| TV | **F** | Toggle full screen from the keyboard |
| Phone | ⓘ button | Rules summary |
| Phone | ⚙ button | Theme, text size, Grid or List board, vibration, fullscreen where supported, pause (host) |

## November 2026 lobby display and automatic audio

The TV title and join-room lobby now have a visible **FULL SCREEN / EXIT FULL SCREEN** button, and the **F** key also toggles full screen. Neither action reloads or ends an active room.

On opening the TV page the actual title music is queued immediately, and the lobby track takes over when a room is opened. **Audible autoplay is controlled by the browser**: where the browser permits it, music starts without a click; when blocked, an unobtrusive **ENABLE SOUND** button appears and the first user interaction unlocks the already-queued music. The browser may also block automatic fullscreen; the fullscreen button requires user activation. No extra splash screen, new audio files or game-state changes were introduced.

## November 2026 gameplay-clarity update

The approved 5 × 5 rules, word decks, 24 avatars, Visual 2.0 backgrounds and recorded HALO voice are unchanged. The TV shows active vote thresholds and locks, long words fit their nodes, and the QR **Back to Lobby** preserves the existing room. Handsets show votes needed, risk consequences, accessible cell details and role-specific keys. The Zero Day effect stays on its cell instead of obstructing the whole board.

[Branch-head QA](https://github.com/connex222/CYBER-CYPHER/actions/runs/43219537335): 40 unit tests, build, 17 real WebSocket acceptance checks, 26 multiplayer/rejoin checks, Chromium tutorial and 25-cell screenshots, and a complete six-player simulated match/rematch all passed. The [four-screen screenshot package](https://github.com/connex222/CYBER-CYPHER/actions/runs/43219537335/artifacts/13945576234) is attached to that run. This is **automated evidence only**, not a new claim of live-device sound quality or multiplayer acceptance.

## Checks

Run `npm ci --ignore-scripts`, `npm test` and `npm run build`. The GitHub acceptance workflow additionally checks all 24 avatars, 11 HALO recordings, local WebSocket behaviour and Chromium browser playback/viewport controls.

- `npm test`: rules, board invariants and automated regression tests. They cover both word decks, the board setup, clue rules, majority voting, turn endings, the Zero Day, timers, co-op ICE, the Mole vote, secrets staying off the TV, and full bot games at 2, 3, 4, 6 and 10 players.
- `npm run smoke`: plays a whole Adult-deck game with Mole mode over real connections, then starts a rematch. It also checks that no secret reaches the TV or spectators. First start a server with bots on: `$env:BOTS=1; $env:CC_SPEED=10; npm start`

## Changing things

| To change | Edit this |
|---|---|
| Timers, board makeup, limits | `src/config.js` |
| Word decks | `src/words.json` (drafts and the trimming script are in `words/`) |
| Screens | `public/tv.html` and `public/play.html` |
| Network code, icons, avatars, word splitting | `tools/shared.js`, then run `npm run build` |
| Art and sound | Drop files into `public/assets/` and `public/audio/` with the names in `ASSET-MANIFEST.md`. No code changes needed. |

Fonts: Orbitron and Atkinson Hyperlegible, both under the SIL Open Font License, embedded in the HTML.
