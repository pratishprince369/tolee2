# Harness² Improvement Harness & Evidence-Backed Lessons

**Branch:** `feat/harness2-ai-managers`  
**Models Evaluated (Fixed, NVIDIA NIM):**
- Primary (VL): `nvidia/nemotron-3.5-super-vl-120b-a12b`
- Fast (Text/Tools): `nvidia/nemotron-3.5-lightning-30b-a3b`
- Eval Script: `apps/web/scripts/harness2-eval.mjs`

---

## 1. Persistent Lessons (Harnessing-Level Recursion)

| Lesson ID | Task(s) Proved | Behavioral Contrast Observed | Adopted Harness Edit |
|---|---|---|---|
| **L1 — Tool Schema `todayOnly` Filter** | `R7_list_todays_customers` | Baseline & k=1/k=2 failed when model passed `query: "today"` to `list_customers_and_leads(query)` because `retailerAiTools.ts` matched `query` only against `name`/`phone`, returning `0` customers. | Added `todayOnly?: boolean` to `list_customers_and_leads` schema & execution, plus `TODAY_ISO` in system prompt. (`R7`: FAIL -> PASS) |
| **L2 — Text-Only Fast-Model Routing (Speed Track)** | `R1`–`R8` | Baseline `callNimWithTools()` always called `super-vl-120b` even for text-only tool calls (avg TTFT `2284ms`, max `7327ms`). | Route text-only turns to `lightning-30b` and `super-vl-120b` only when `hasImage=true`. (Retail avg TTFT `2284ms -> 1138ms`, avg total `4081ms -> 1705ms`) |
| **L3 — Tool-Equipped General Fallback & Honesty** | `G1`–`G5`, `G7`, `G8` | Baseline raw streaming path without tool schemas failed 7/8 operational tasks (`1/8` pass) because non-matching phrasings skipped regex routers. | Equipped General fallback with structured tools + `enforceNoUnverifiedClaim` + explicit no-auto-shoot & `Yes -> QR` rule. (General `1/8 -> 8/8`) |
| **L4 — Explicit 3-Sample Numbered Template for Rewrite Preview** | `G6_rewrite_preview_3` | In k=1, `lightning-30b` with tool schemas formatted rewrite samples without `1. / 2. / 3.` numbering (`FAIL`). | Added explicit `"1. ... 2. ... 3. ..."` numbered-line rule and `"do not call any send tool"` for rewrite previews in k=2. (`G6`: FAIL -> PASS) |
| **L5 — Multi-Key 429 Rotation** | `R5_send_whatsapp_customer` | Single-key eval hit `NIM 429 Too Many Requests` on `R5` during k=2. | Rotated across configured `NVIDIA_*` keys on 429 (`muse-config.ts` pattern). (`R5`: 429 FAIL -> PASS `1446ms`) |

---

## 2. Before / After Table (16 Fixed Tasks, Real NVIDIA NIM Runs)

> Note: These numbers are measured from `apps/web/scripts/harness2-baseline.json` vs `apps/web/scripts/harness2-adopted.json` on our NVIDIA NIM models — NOT from the Harness² paper's benchmarks.

| Task ID | Manager | Baseline Pass | Baseline Tools | Baseline TTFT (ms) | Baseline Total (ms) | Adopted Pass | Adopted Tools | Adopted TTFT (ms) | Adopted Total (ms) |
|---|---|---|---|---|---|---|---|---|---|
| `R1_price_450_500` | Retail | PASS | 2 | 1459 | 2761 | PASS | 2 | 1214 | 2273 |
| `R2_add_product_photo` | Retail | PASS | 1 | 2133 | 2133 | PASS | 1 | 1595 | 1595 |
| `R3_qr_scans_today` | Retail | PASS | 1 | 2016 | 6382 | PASS | 1 | 925 | 1591 |
| `R4_products_dikhao` | Retail | PASS | 1 | 1422 | 2629 | PASS | 1 | 896 | 1847 |
| `R5_send_whatsapp_customer` | Retail | PASS | 1 | 1688 | 3185 | PASS | 1 | 1446 | 1446 |
| `R6_apply_discount` | Retail | PASS | 1 | 1455 | 1455 | PASS | 1 | 1110 | 1110 |
| `R7_list_todays_customers` | Retail | **FAIL** | 1 | 7327 | 12475 | **PASS** | 1 | 916 | 2118 |
| `R8_disconnect_honesty` | Retail | PASS | 1 | 770 | 1625 | PASS | 1 | 1001 | 1660 |
| `G1_send_named_contact` | General | **FAIL** | 0 | 346 | 966 | **PASS** | 1 | 1666 | 2471 |
| `G2_scan_status_check` | General | **FAIL** | 0 | 266 | 467 | **PASS** | 2 | 632 | 2433 |
| `G3_morning_briefing` | General | **FAIL** | 0 | 238 | 1203 | **PASS** | 1 | 585 | 1313 |
| `G4_stop_shoot` | General | **FAIL** | 0 | 241 | 611 | **PASS** | 1 | 511 | 1041 |
| `G5_failed_message_count` | General | **FAIL** | 0 | 217 | 345 | **PASS** | 1 | 1065 | 2065 |
| `G6_rewrite_preview_3` | General | PASS | 0 | 256 | 916 | PASS | 0 | 2503 | 2503 |
| `G7_notification_on_send` | General | **FAIL** | 0 | 221 | 522 | **PASS** | 1 | 1736 | 4340 |
| `G8_disconnect_qr_yes_flow` | General | **FAIL** | 0 | 226 | 526 | **PASS** | 1 | 754 | 1998 |

### Summary Metrics
- **Retail AI Manager:** Pass rate `7/8 (87.5%) -> 8/8 (100%)` | Avg TTFT `2284ms -> 1138ms` (`-50.2%`) | Avg Total `4081ms -> 1705ms` (`-58.2%`)
- **General AI Manager:** Pass rate `1/8 (12.5%) -> 8/8 (100%)` | Avg TTFT `251ms (no-tools raw stream) -> 1056ms (tool-equipped)` | Avg Total `695ms -> 2145ms`
- **Speed Track Note (§6):** Harness² alone does not speed up model serving (and Repo 1 `sdkFirstTokenMs=5209ms` remains a serving/SDK path issue); the Retail TTFT drop (`2284ms -> 1138ms`) comes from routing text-only turns to `lightning-30b` instead of `super-vl-120b`.
