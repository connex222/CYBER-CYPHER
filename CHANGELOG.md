# CYBER CYPHER — CHANGELOG

## 5 December 2026 — Security and abuse fixes

- **Crash fix:** a single bad web address (for example `/%E0` or one containing a hidden NUL character) used to crash the whole server and end every live game. These now get a "Bad request" page.
- **Room limits:** one internet address can have at most 3 games open, and the server holds at most 500. Asking for a new room from a TV that already has one returns the same room.
- **Connection limit:** at most 20 connections from one internet address. Home-network and local addresses are never limited, so a whole family on one Wi-Fi is fine.
- **Code guessing:** after 30 wrong room codes in a minute, that address must wait a minute. This stops strangers finding live games by trying codes.
- **Ghost seats:** a phone that moved to another seat could leave its old seat marked "connected" for good, blocking host handover, pauses and team votes. It is now released properly.
- **Spectators:** seats left by spectators who have gone are reused, so join/leave cycles cannot fill a room.
- **Host control:** the TV can now remove a host who is spoiling the game; host passes to the next connected agent.
- **Settings:** an invalid timer value can no longer break the TV screen.
- **Slow clients:** a phone that stops reading messages is dropped instead of using more and more server memory. Room messages are encoded once per broadcast, which reduces server load.
- `ws` updated from 8.22.1 to 8.23.1 (security advisory). CI pinned to Ubuntu 24.04. 11 new tests in `test/abuse-limits-20261205.test.js`.
- Game rules, word decks, secrecy rules and the message protocol are unchanged.

---
## 12 November 2026 — Expansion packs

- New `packs/` folder: each `.json` file is a word pack that appears in the host's lobby under **Expansion packs**. See `packs/README.md`.
- New `src/packs.js` reads and checks packs at start-up. A broken pack is skipped with a `[cc] pack warning`; it cannot stop the server.
- Host settings gain `packs` (which packs are on) and `packsOnly` (mixed into the deck, or pack words only). Family packs work with both decks; adult packs only with the Adult deck.
- Four free family packs: Christmas Chaos (122 words), Football Night (179), Britain (218) and Future 2035 (180).
- Phone lobby: new Expansion packs section. TV lobby: new chip showing the active pack.
- The main Family and Adult decks, game rules, secrecy rules and message protocol are unchanged. 10 new tests in `test/packs.test.js`.
- **Not yet deployed.** Pushing to `main` restarts the server and ends live games.

---
## 14 November 2026 — Lobby fullscreen and immediate music

- Added a TV fullscreen/exit control to both the title and live QR/join lobby, preserving the existing keyboard shortcut and room state.
- Start the existing title audio pipeline on page load; the existing lobby and game music still transition with screen/phase changes.
- Where browser autoplay policy blocks sound, show a small enable-sound control and resume the pending track after user activation. No silent autoplay bypass is possible in these browsers.
- Add unit and real Chromium checks for fullscreen state, immediate authorised playback and blocked-autoplay recovery. Approved voice, artwork and multiplayer rules are unchanged.

## 12 November 2026 — Game clarity, HALO and navigation consolidation

- Preserved the 25-cell 5×5 board, all team/word rules, Visual 2.0 assets, 24 avatar bindings, and 73 audio assets.
- HALO: single tutorial voice at a time; start, pause, stop, replay and mute controls; no game narration during tutorial; cleaned stale subtitles.
- QR/join: Back to Lobby keeps the session and lets the host return to the same four-letter room.
- TV/phone: scan/majority thresholds, accessible word cells, private Operator key protection, long-word fitting, small-screen heading readability, and clearer risk and winning explanations.
- Removed board-obscuring turn banner and whole-board Zero Day glitch in favour of brief, restrained, local effects.
- New QA covers 40 unit tests, build, 17 independent WebSocket checks, 26 multiplayer matrices, actual Chromium TV/phone screenshots and complete simulated team match/rematch.
- Latest verified branch QA: [Actions run #44](https://github.com/connex222/CYBER-CYPHER/actions/runs/43219537335), all checks passed. Real-device acceptance for this update remains separate.
- Owner explicitly authorised merge and deployment on 12 November 2026.

---

# Historical audio production notes

## 2026-11-03 — Premium audio production staging

- Approved and saved HALO Voice 1 in Creative Claw, replacing the prior Old Silas designed voice slot.
- Generated 45/45 narration lines with exact `ASSET-MANIFEST.md` wording.
- Generated 21/21 original Creative Claw interface and gameplay sound effects.
- Generated new title, sparse-game-bed alternative, victory and defeat music candidates in Creative Claw.
- Created and locally tested a 100 BPM A-minor lobby track and three genuinely additive 112 BPM A-minor gameplay stems with exactly 6,048,000 decoded samples each.
- Added an optional one-click Windows audio downloader/mastering utility with `AUDIO-SOURCES.json` and a separate QA report.
- Kept game engine, `src/`, existing `tools/shared.js`, build, QR and smoke tools, test suite and message protocol unchanged.
- **Not yet completed:** cloud media must be downloaded and mastered, music loop/voice/effect QA, 40-image production, and Fire Stick and real-device visual acceptance.
