# Token Launch Radar v2 — Build Report

## 1. Universe & Coverage
- **Snapshot**: DefiLlama (`as_of: 2026-11-14`, `floor_usd: $50,000,000`, `758` total protocols)
- **Ranked pre-token board**: **198 rows** (`40` watchlist + `158` early below-floor pre-token protocols)
- **Watchlist coverage**: **40 / 40 (100%)**
- **Full 758-protocol accounting ledger**: `198` ranked + `416` live-token set aside + `144` excluded (`Category: Bridge`: 28, `Category: CEX`: 42, `Category: Canonical Bridge`: 15, `Category: Liquid Restaking`: 3, `Category: Liquid Staking`: 38, `Category: Restaked BTC`: 2, `Versioned deployment suffix`: 11, `Wrapped/staked product`: 5) = **758**
- **Farm steps**: 6 concrete costed steps per row (`126..219` chars trimmed), **198 / 198** unique protocol-specific plans, `$0.00` max step-cost vs `total_cost_usd` discrepancy across all 198 rows; verdict breakdown: `68 Positive` ($\ge \$15/\text{hr}$), `88 Marginal` ($\$0\text{--}\$15/\text{hr}$), `42 Negative` ($< \$0/\text{hr}$).

## 2. Fitted Model & Twice Held-Out Validation
- **Huber IRLS Size Curve** ($N = 92$ eligible token-having peers with `mcap_usd > 0` and `tvl_usd > 0`):
  $$\log_{10}(\text{mcap}) = 3.74166460 + 0.42405316 \cdot \log_{10}(\text{TVL})$$
- **Selected Multipliers** (grid-validated on both independent 2-fold held-out splits):
  - Growth weight $w_g = 0.25$ (clamped 7d TVL change $[-60\%, +120\%]$)
  - Maturity weight $w_m = 0.40$ ($0.6 + 0.4 \cdot \min(\text{age}, 1095)/1095$, unknown age prior `365d`)
- **Held-Out Median Absolute Log10 Error (MedAE)**:
  - **TVL 2-fold split**: Selected fit `0.4758` vs Huber-only `0.4883` vs Starter flat `0.25×TVL` `0.6233`
  - **Listing-date 2-fold split**: Selected fit `0.5207` vs Huber-only `0.5426` vs Starter flat `0.25×TVL` `0.6233`
- **Logistic Token-Issuance Odds** (L2-regularized Newton-Raphson across all `758` protocols, clamped $[0.02, 0.98]$):
  - **5-fold OOF AUC**: `0.7855`
  - **TVL 2-fold AUC**: `0.7346`
  - **Listing-date 2-fold AUC**: `0.7330`
- **Bootstrap Rank Intervals**: `200` seeded peer resamples reporting 5–95% rank range per row.

## 3. Artifacts, Sizes & Gate Checks
- **Dashboard source (`dashboard/`)**: **52,786 bytes** (`index.html`: 1,247 B, `app.css`: 11,154 B, `app.js`: 40,385 B) — under 60,000 B target; `0` `http://`/`https://` references.
- **Generated data (`out/data.js`)**: `403,748` bytes; `out/board.json`: `374,017` bytes.
- **Screenshots (`screenshots/`, `1440×900` JPEG)**:
  - `1-board.jpg`: `322,196` bytes
  - `2-detail.jpg`: `345,337` bytes
  - `3-filtered.jpg`: `314,576` bytes
- **Dossier (`out/dossier.json`)**: `1,364,910` bytes (`<= 1.5 MiB`, sha256 `10f87937427920e7602aea350d0a1cfd05003d74bacf49fd9ae19788e23b4fba`), text `53,054` bytes (`truncated: false`), byte-identical to fresh `buildDossier('/tmp/radar-verify-r3', { text_max_bytes: 65536 })`.
- **Determinism**: Fresh run into `/tmp/radar-verify-r3` vs `out/` produced `diff -r` exit code `0` (byte-identical).
- **Starter immutability**: `LICENSE` and `vendor/makefun-board.ts` verified byte-identical to the kit starter.
- **Playwright interactive verification**: 0 browser errors; 0 rank swaps at defaults; all 3 sliders re-rank & preserve focus; Detail Step 6 stays synced with live Net EV; 4th compare checkbox syncs; Compare-3 swaps without duplicates; Ledger renders all 758 rows and preserves `#l-q` focus.
