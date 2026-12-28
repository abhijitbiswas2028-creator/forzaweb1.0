# FORZA HORIZON X — Security Validation Report

**Date:** 2026-12-28 (Milestone 8 Hardening Update)

## Trust Boundaries Audited & Verified

| Boundary | Threats Mitigated | Status | Evidence |
|---|---|---|---|
| **WebSocket Server (`server/mp-server.mjs`)** | Default `127.0.0.1` bind (no unintended `0.0.0.0` exposure), CSWSH `Origin` allowlist (`403`), strict RFC-6455 handshake (`Upgrade: websocket`, `Sec-WebSocket-Version: 13`), required client frame masking, Ping→Pong (`0x0A`) & Close echo (`0x08`), `MAX_PAYLOAD_BYTES = 4096`, `MAX_BUF_BYTES = 16384`, `MAX_CLIENTS = 64`, `MAX_PER_IP = 16`, `MAX_MSG_PER_SEC = 40`, backpressure drop (`writableLength > 65536`), 65 s idle reaper, one-time `hasSpawned` anti-cheat (eliminated `(0,0)` alternate-tick teleport bypass), clamped `dt <= 0.5`, vertical delta check, control-char stripped chat, `O(N)` per-room snapshot encoding | **PASS** | `tests/run-tests.mjs` (`SECURITY` × 2 + `SYSTEM` live dual-client) |
| **Multiplayer Client (`src/game/multiplayer.ts`)** | `ws:`/`wss:` `new URL()` validation, `bufferedAmount` backpressure guard, finite coordinate checks, strict hex paint regex, remote count cap (64), sender length cap | **PASS** | Typecheck + code audit |
| **Save Import / IndexedDB (`src/game/storage.ts`)** | True UTF-8 `MAX_IMPORT_BYTES = 2 MB`, unified `isSafeKey()` blocking `__proto__`/`constructor`/`prototype` across **all** 7 dictionary maps, strict 3/6/8-char `HEX_COLOR_RE` (rejects invalid 5/7-char hex), `new URL()` `ws:`/`wss:` check, `activeProperty ∈ ownedProperties`, garage prop allowlist (`ALLOWED_GARAGE_PROPS`), finite ghost coords, non-negative record bounds, atomic single-`readwrite` IDB backup swap, full `localStorage` fallback when IDB unavailable, flush on `visibilitychange`/`pagehide`/`dispose` | **PASS** | `tests/run-tests.mjs` (`UNIT` + `SECURITY` × 2) |
| **EventLab (`src/game/eventlab.ts`)** | Zero `eval`/`new Function`/`innerHTML`, `UNSAFE_KEYS` & `evt_*` official-ID hijack protection, midnight `timeOfDay: 0` preserved, strict numeric parsing (rejects `null`/`''` coercion), control/bidi Unicode stripping, `'hydrant'` prop allowlist | **PASS** | `tests/run-tests.mjs` (`UNIT` + `SECURITY`) |
| **Upgrade / Ownership Guards (`src/game/engine.ts`)** | `buyUpgrade()` enforces `UPGRADE_CATALOG` costs & sequential level + car ownership (ignores caller-supplied cost); garage previewing unowned cars cannot persist `save.car` | **PASS** | Code audit + `tsc --noEmit` |
| **Production Global (`src/App.tsx`)** | `window.game` gated behind `import.meta.env.DEV` & deleted on unmount | **PASS** | Code audit |

## Remaining Security Notes

- `server/mp-server.mjs` is designed for **local / trusted LAN rooms**. Public internet deployment still requires TLS (`wss://`), authentication tokens, and server-authoritative race-finish verification.
