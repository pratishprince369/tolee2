# Harness² (`google-research/harness2`) Mapping Report for Tolee AI Managers

**Reference:** `https://github.com/google-research/harness2` | Paper: `arXiv:2610.14224` (Apache 2.0)  
**Branch:** `feat/harness2-ai-managers`  
**Date:** 2026-12-08

---

## 1. Study Summary (Repo, Paper & Local Demo)

- **What Harness² is:** A recursive agent-harnessing framework around a **fixed model** (no weight changes, no inference/serving speedup). It optimizes the surrounding **harness** across two levels:
  1. **Task-level recursion (`Propose–Probe–Compose`):** Proposes candidate edits (parallel general/domain or sequential steps), probes them on the same task without ground-truth rubrics, and composes a refined harness from behavioral contrasts.
  2. **Harnessing-level recursion (`improvement harness`):** Stores adopted harnesses and evidence-backed lessons in a persistent library so each solved task informs future tasks.
- **Local Demo Check (`harness2-demo`):** Cloned `google-research/harness2` into scratch and inspected `README.md`, `docs/EXPERIMENTS.md`, `harness2/demo.py`, and `harness2/core/prompts.py`. Running `python -m harness2.cli.demo --k 2` on Windows initialized the base harness tree (`systemprompt.md`, `guardrails`, `tool_definitions`, `scripts/summarize.py`, `LongTermMemory`) and failed at execution lock due to Linux-only `fcntl` (`ModuleNotFoundError: No module named 'fcntl'`), matching the repo's Linux/Python 3.12 requirement.

---

## 2. Mapping the 8 Harness² Components to Tolee Code

| # | Harness² Component | Tolee AI Manager (`/ai-manager`) | Retail AI Manager (`RetailerAiManagerDrawer`) | Current Status / Gaps |
|---|---|---|---|---|
| **1** | **System Prompt** | `SYSTEM_PROMPT` in `apps/web/src/app/api/ai-manager/stream/route.ts` and JSON prompt in `apps/web/src/app/api/ai-manager/route.ts` | Inline `systemPrompt` in `apps/web/src/app/api/expo/retailer/ai-manager/route.ts` | Exists in both, but Retail prompt allows Hinglish default conflicts & lacks explicit tool-batching / concise-schema guidance; General prompt lacks explicit briefing/stop-shoot/rewrite-preview rules. |
| **2** | **Guardrails** | `enforceNoUnverifiedClaim()` in `apps/web/src/lib/ai-gateway/factualGuardrail.ts` (Rule 1.6 Anti-Lie), `reality-validator.ts`, `apiRateLimiter`, `checkAndConsumeDailyCap()` | `verifyExpoListingAccess(listingId)` + `MUTATING_TOOLS` Confirmation Card gate + pre-checks (`whatsappConnected`, `gstin`) in `apps/web/src/app/api/expo/retailer/ai-manager/route.ts` | General has `factualGuardrail.ts` (only runs on streaming fallback when `toolExecuted: false`); Retail lacks `enforceNoUnverifiedClaim` on free-text replies & lacks explicit disconnect-honesty guardrail wording. |
| **3** | **Memory** | `ToleeMem0Engine` in `apps/web/src/lib/ai-gateway/mem0-service.ts` + `prisma.aIMemory` (8 keys injected) + raw `history.slice(-12)` | Raw `prisma.retailerAiMessage.findMany({ take: 12 })` in `apps/web/src/app/api/expo/retailer/ai-manager/route.ts` | **Gap:** Full raw recent messages passed instead of short summarized memory; `ToleeMem0Engine` heuristic extraction runs on General but is not connected to Retail AI Manager and Mem0 Cloud is not live. |
| **4** | **Tool Guidance** | Deterministic regex routers (`handleToleeOrAmbiguousInbox`, `handleAIManagerWhatsAppCommand`, `needsToolExecution` -> `CentralAIEngine`) in `stream/route.ts`, `aiManagerWhatsapp.ts` | `RETAILER_AI_TOOL_DEFINITIONS` + `executeRetailerAiTool()` in `apps/web/src/lib/retailerAiTools.ts` | Retail has clean JSON tool schemas (`READ_ONLY_TOOLS` vs `MUTATING_TOOLS`), but sequential tool round-trips (`for round < 4`) lack parallel-call guidance & discount/today-customer clarity. General relies on regex gates before LLM, causing brittle intent matching. |
| **5** | **Subagents** | `CentralAIEngine` (`apps/web/src/lib/ai-gateway/central-engine.ts`), `OpenWorkEngine`, `background-engine.ts`, `pooled-engine.ts` | None (single-agent tool loop in `ai-manager/route.ts`) | Exists only as internal routing engines in General; no Harness²-style isolated subagent delegation needed for Retail's 1-shop scope. |
| **6** | **Skills** | `OPENWORK_SKILL_REGISTRY` in `apps/web/src/modules/tolee-ai-manager/Core/openwork-skills.ts` | None (tools + `formatPendingSummary`/`formatReceiptText`) | Skills exist for creative/social/research in General, not used by Retail or WhatsApp workflows. |
| **7** | **Scripts** | `whatsappAiRewrite.ts`, `whatsappInboxService.ts`, `toleeChatInboxService.ts`, `briefing/route.ts` | `gstBillingEngine.ts`, `whatsappConnection.ts`, `retailerAiTools.ts` | Deterministic backend scripts exist and work reliably when routed properly. |
| **8** | **Plugins** | `muse-config.ts` (NVIDIA NIM provider router: `super-vl-120b`, `lightning-30b`, `kimi-k3.1-pro`), `web-search.ts` | Uses `callNimWithTools()` in `retailer/ai-manager/route.ts` (always hits `primaryModel` Super VL 120B first!) | **Speed Gap:** Retail `callNimWithTools()` always calls `primaryModel` (`super-vl-120b`) even for simple text/tool queries without images, instead of routing text-only tool calls to `fastModel` (`lightning-30b`)! |

---

## 3. What Does NOT Apply from `google-research/harness2`

- **Vertex AI & `gcloud` Auth:** Harness²'s `harness2/substrate` and `.env.example` target Google Cloud Vertex AI / Gemini models. Tolee uses **NVIDIA NIM** (`nvidia/nemotron-3.5-super-vl-120b-a12b`, `nvidia/nemotron-3.5-lightning-30b-a3b`, `moonshotai/kimi-k3.1-pro`). Do **not** set up Vertex AI or `gcloud`.
- **OpenCode / Codex CLI Executors:** Tolee AI Managers are Next.js App Router API routes with DB-backed tools (`prisma`), not local coding-CLI workspaces.
- **Benchmark Datasets (JobBench, LAB, WorkBuddy-Bench) & Docker/Poppler/Pandoc:** Do not apply; replaced by Tolee's own 16-task offline + live evaluation suite (§3).
- **Direct npm/runtime drop-in:** Harness² is a Python 3.12 research loop (with Linux `fcntl` locking), not a Next.js runtime dependency.

---

## 4. Next Steps (Offline Eval -> Propose-Probe-Compose -> Port)

1. Build `scripts/harness2-eval.ts` (offline eval harness calling our **actual** NVIDIA NIM models via `muse-config.ts` + mocked/in-memory DB fixtures or local tool dry-runs) for the **16 fixed tasks** (8 Retail + 8 General) and record the **Baseline Table** (`task | pass/fail | tool calls | first-token ms | total ms`).
2. Run **k=1 Propose–Probe–Compose** on failing/slow tasks and maintain `HARNESS2_IMPROVEMENT_LESSONS.md`.
3. Port only adopted, evidence-backed edits into `feat/harness2-ai-managers` (keeping `factualGuardrail.ts`, `listingId` isolation, English default, and all §8 rules intact), measure before/after, and live-verify on `tolee.in`.
