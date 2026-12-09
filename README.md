# VeraCrawl

**VeraCrawl** is an open `HTTP 402` content-licensing and compliance gate built on Concordium. A stateless edge proxy turns a publisher's W3C TDM reservation (`/.well-known/tdmrep.json`) into an enforceable license: commercial AI crawlers prove corporate `CIS-8004` / `CIS-8` fleet identity and settle `0.02 EURQ` per 100-request `CrawlPass` through Concordium's hosted Protocol 10 facilitator (`0.00 CCD` gas held by the crawler), academic researchers clear the same gate at `0.00 EURQ` via Concordium Web3 ID zero-knowledge proof with zero PII logged, and every `200 OK` response carries a signed `X-Concordium-TDM-Receipt` ready for EU AI Act Article 53(1)(d) export.

---

## Live Concordium Testnet Evidence

- **Company Agent (`CIS-8004` #2024):**
  - Register tx: https://ccdexplorer.io/testnet/transaction/fa87c865281b3103d59861f783c1be8b97b0ae71c899af8f59b16a4296ec04f8
  - `setAgentURI` tx: https://ccdexplorer.io/testnet/transaction/188c54f582e648e8c20b49ec71e04f51f16d5a6e11361fc49ccaab87fd756e9e
- **Publisher Agent (`CIS-8004` #2025):**
  - Register tx: https://ccdexplorer.io/testnet/transaction/db93b9cd461ea5840c9a71e9ca793fa56054dab2148133b8fa00c6bd9e088fc3
  - `setAgentWallet` (decoupled royalty wallet) tx: https://ccdexplorer.io/testnet/transaction/28d9f515b1d43b6f745eca2deaae8785d1a32099e5613e37650f20f55e990655
  - `setAgentURI` tx: https://ccdexplorer.io/testnet/transaction/8d62eb988d3ba4b13fb18949936c2297ce40cf74dff37809970d1f36915b62a7
- **`CIS-8` Worker Key Registrations:**
  - `worker-alpha`: https://ccdexplorer.io/testnet/transaction/51d6ee522130bc77b848bfbdff42f963c2388246baa40a36639794b60933f9a7
  - `worker-rogue`: https://ccdexplorer.io/testnet/transaction/73a8a0bfc35be842f38f5ab406f66082d9b0ef4c6e98a598c8068ce85db99a76
- **Sample Finalized Sponsored `EURQ` Crawl Settlements (`0.00 CCD` crawler fee):**
  - https://ccdexplorer.io/testnet/transaction/6c92bbc3913c4e42578044d20da4648b5d783a759a9c89c215145906737c53aa
  - https://ccdexplorer.io/testnet/transaction/fd4ae33bc71f0a72285fff555804b01096cc13c64044bb591c702a8cf5190f91

---

## Account Topology & Custody Boundaries

One `WALLET_SEED` controls four Concordium Testnet accounts:

| Env Variable | Role | CCD Balance | Token Balance | Boundary |
| --- | --- | --- | --- | --- |
| `PUBLISHER_OWNER_ADDRESS` | Mints publisher `CIS-8004` NFT, sets URI & `agentWallet` | Faucet CCD | — | Governance only; holds zero crawl royalties |
| `PUBLISHER_ROYALTY_ADDRESS` | Bound on-chain as publisher `agentWallet` | `0 CCD` | Receives `EURQ` | Direct recipient of all x402 crawl settlements |
| `COMPANY_OWNER_ADDRESS` | Mints corporate `CIS-8004` NFT, registers/revokes `CIS-8` keys | Faucet CCD | — | Fleet governance only |
| `CRAWLER_PAYMENT_ADDRESS` | Signs sponsored `EURQ` x402 transfers | **`0.00 CCD`** | Testnet `EURQ` | Hosted facilitator pays CCD gas via Protocol 10 |

- **`FACILITATOR_API_KEY`** is read **only by `verifier/server.ts`**. The edge proxy, crawler, and browser console never see it.
- **`WALLET_SEED`** is **never** read by `edge/server.ts` or `verifier/server.ts`. The edge holds only a rotatable Ed25519 receipt/pass operational key (`verifier-key.json`).

---

## Quick Start

### 1. Install & Configure

```bash
npm install
npm run build
cp .env.example .env
```

Fill `.env` with your values:
- `WALLET_SEED`, `PUBLISHER_OWNER_ADDRESS`, `PUBLISHER_ROYALTY_ADDRESS`, `COMPANY_OWNER_ADDRESS`, `CRAWLER_PAYMENT_ADDRESS`
- `FACILITATOR_URL=https://x402-facilitator.testnet.concordium.com` and `FACILITATOR_API_KEY`
- `VERIFIER_URL=http://127.0.0.1:8788` and `EDGE_URL=http://127.0.0.1:8787`
- `ZKP_PROOF` (optional for commercial demo; required for `TC-02` / `academic_zkp` — when empty, the academic path fails closed)

If you are provisioning fresh testnet agents from scratch:

```bash
npm run fleet:setup
```

### 2. Start Services (in order)

```bash
# Terminal 1 — 7-step Concordium verifier & hosted x402 facilitator bridge (127.0.0.1:8788)
npm run verifier

# Terminal 2 — Stateless HTTP 402 edge gate + Publisher Console at /console (127.0.0.1:8787)
npm run edge

# Terminal 3 (optional) — Standalone Meridian Dispatch human publication (127.0.0.1:8789)
npm run meridian
```

### 3. Run the End-to-End Demo

```bash
npm run demo
```

This verifies both servers are healthy, sends an unauthenticated request (`402`), clears the gate with `worker-alpha` (`0.02 EURQ` sponsored settlement, `0.00 CCD` crawler fee), fetches the remaining four Meridian resources via cached `CrawlPass` in under `2 ms`, exports `art53-compliance-summary.md` + `art53-compliance-report.json`, and prints the CCDExplorer link.

---

## CLI, MCP, Security & Test Commands

```bash
# Single or full-archive crawl with flags
npm run crawl -- --url http://127.0.0.1:8787 --worker worker-alpha --mode commercial_x402
npm run crawl -- --url http://127.0.0.1:8787/articles/2026-ai-report --worker worker-alpha --mode academic_zkp

# Start the stdio MCP server (tool: verified_crawl_fetch)
npm run mcp

# Verify 1-byte Agent Card tamper rejection (403 METADATA_HASH_MISMATCH) and restore file safely
npm run tamper:check

# Revoke worker-rogue on CIS-8 + notify edge (403 for worker-rogue, 200 for worker-alpha)
npm run revoke:rogue

# Re-bind worker-rogue on CIS-8 and clear edge revocation before another take or test run
npm run rebind:rogue

# Export EU AI Act Article 53(1)(d) compliance dossier from audit-receipts.jsonl
npm run export:art53
```

### Test Suites

```bash
# Fast offline unit tests (edge gate, Article 53 exporter, MCP stdio tool)
npm run test:unit

# Full testnet suite: unit tests + TC-01 through TC-06 against running verifier & edge
# Note: TC-02 fails closed if ZKP_PROOF is empty. TC-05 spends worker-rogue's CIS-8 binding;
# run `npm run rebind:rogue` afterward to restore it.
npm test
```

### MCP Client Configuration (`claude_desktop_config.json` / Cursor)

```json
{
  "mcpServers": {
    "veracrawl": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/veracrawl/crawler/mcp.ts"]
    }
  }
}
```

---

## Roadmap & MVP Boundaries

The live testnet MVP settles in **`EURQ`**. Mainnet `CIS-8004`/`CIS-8` migration, native **Protocol-Level Locks (PLLs)** (`ProtocolLevelLockEscrow`), and native **Verified by Concordium Domain Control (VCDC)** (`VcdcDomainVerifier`) are part of the Q1–Q3 2027 Grant Roadmap in [prdv2.md](prdv2.md) (§12) and deliberately throw explicit `"not in the testnet MVP"` errors in this build.
