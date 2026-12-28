# FORZA HORIZON X — Validation Report

Date: 2026-12-28
Branch / Base Commit: `main` (`acf6040`, with uncommitted Milestone 1–4 validation/fix changes)
Host: Linux `6.8.0-1073-azure` x86_64 · 4 vCPUs · 15 GiB RAM (12 GiB available) · 18 GiB disk free
Runtime: Node `v24.22.2` · npm `11.19.1`

## 1. Baseline & Build Verification
| Check | Status | Evidence |
|---|---|---|
| `npm test` (`tests/run-tests.mjs`) | **PASS** | 14/14 passed (`UNIT: 7, INTEGRATION: 2, REGRESSION: 1, SECURITY: 1, SYSTEM: 3`) |
| `npx tsc --noEmit` | **PASS** | 0 TypeScript errors (`strict: true`, `noUnusedLocals`, `noUnusedParameters`) |
| `npm run build` | **PASS** | `dist/index.html` 0.78 kB (`gzip 0.42 kB`); lazy `three.webgpu` chunk 585.29 kB |
| Real browser launch (`chromium`/`playwright`) | **BLOCKED** | Container lacks Chrome/Chromium/Firefox/Playwright/`xvfb-run`/`libgbm1`/`libEGL`/`libGL` |

## 2. Source & Architecture Audit Findings Repaired This Pass
| Severity | Defect | Root Cause | File(s) Fixed | Verification |
|---|---|---|---|---|
| **P1** | Unbounded WebSocket buffer / missing rate limit / unvalidated `paint`/`carId`/`ping.t` | `server/mp-server.mjs` had no frame/buffer caps or per-second rate limiter | `server/mp-server.mjs` | **PASS** (`SECURITY` test closes >4 KB frame & sanitizes fields) |
| **P1** | Crafted save JSON could smuggle invalid `customEvents`, non-hex colors, `javascript:` WS URLs, or `__proto__` keys | `migrateAndValidateSave()` did not run `validateCustomEvent()` or regex checks | `src/game/storage.ts` | **PASS** (`SECURITY` test verifies sanitization & size cap) |
| **P1** | Fabricated drag racing `reactionTime` (`0.08 + Math.random() * 0.12`) | Placeholder random number on green light | `src/game/engine.ts` | **PASS** (measures exact `ev.time` on first throttle > 0.15 + regression check) |
| **P2** | Untracked `setTimeout` handles in `AudioEngine.playCheckpoint`/`playFinish` | Raw `setTimeout` not cleared on `dispose()` | `src/game/audio.ts` | **PASS** (tracked in `sfxTimers`, cleared in `dispose()`) |

## 3. Cross-Referenced Reports
- Assets: [ASSET_VALIDATION_REPORT.md](./ASSET_VALIDATION_REPORT.md)
- Vehicles (19-car matrix): [VEHICLE_QA_REPORT.md](./VEHICLE_QA_REPORT.md)
- Physics (Rapier 3D): [PHYSICS_VALIDATION_REPORT.md](./PHYSICS_VALIDATION_REPORT.md)
- Visual QA & Manual Browser Checklist: [VISUAL_QA_REPORT.md](./VISUAL_QA_REPORT.md)
- Performance & Profiling: [PERFORMANCE_REPORT.md](./PERFORMANCE_REPORT.md)
- Browser Runtime Status: [BROWSER_TEST_REPORT.md](./BROWSER_TEST_REPORT.md)
- Security Validation: [SECURITY_VALIDATION_REPORT.md](./SECURITY_VALIDATION_REPORT.md)
- Final Gate Summary: [FINAL_VERIFICATION_REPORT.md](./FINAL_VERIFICATION_REPORT.md)
