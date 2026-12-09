# VeraCrawl

**VeraCrawl is an open, CDN-agnostic alternative to Cloudflare’s Pay-Per-Crawl—turning passive `robots.txt` rules on any site into a non-custodial `HTTP 402` gate on Concordium with zero-gas `EURQ` settlement, free Web3 ID academic access, and signed EU AI Act compliance receipts.**

**[Read the Documentation →](https://veracrawl.vercel.app/docs)** · **[Open Publisher Console →](https://veracrawl.vercel.app/console)** · **[Meridian Sample Publication →](https://veracrawl.vercel.app/meridian)**

Cloudflare's Pay-Per-Crawl validated that AI content licensing is moving to **`HTTP 402 Payment Required`**, yet closed, invite-only rollouts lock publishers into a single CDN and custodial fiat broker, lose micro-payment margin to card fees, lack portable legal proof for **EU AI Act Article 53**, and shut out university researchers. VeraCrawl brings open `HTTP 402` rails to any CDN, Worker, or origin server:

- **Zero-Gas Commercial Settlement (`0.00 CCD`):** AI fleets prove corporate `CIS-8004` / `CIS-8` worker identity and settle **`0.02 EURQ`** per 100-request `CrawlPass` through Concordium's hosted Protocol 10 `@x402` facilitator—landing directly in the publisher's decoupled `agentWallet` with zero `CCD` held by the crawler.
- **Zero-PII Academic Exemption (`0.00 EURQ`):** University researchers clear the exact same gate for free via Concordium **Web3 ID** zero-knowledge proofs (`countryOfResidence` / institutional attributes) with zero personal data logged.
- **Sub-2ms Edge Fast Path:** After initial 7-step on-chain clearance (`1×` per 100 requests), subsequent fetches validate locally at the edge in **`< 2 ms`** (`0` RPC calls) using an Ed25519 `CrawlPass` JWT, per-request secp256k1 worker signatures, and a live `CIS-8` revocation cache.
- **EU AI Act Article 53(1)(d) Receipts:** Every `200 OK` response carries a publisher-signed `X-Concordium-TDM-Receipt` binding content SHA-256, policy SHA-256, worker key, and L1 settlement hash—exportable in one command as an auditable compliance dossier.
- **Concordium Wallet Publisher Console:** Non-custodial publisher workspace (`/console`) gated by off-chain Concordium Browser Wallet `signMessage` authentication (`0 CCD`).

---

## Live Deployments

| Surface | URL | Purpose |
| --- | --- | --- |
| **VeraCrawl Overview** | [https://veracrawl.vercel.app](https://veracrawl.vercel.app) | Protocol overview, architecture & drop-in integration snippet |
| **Documentation** | [https://veracrawl.vercel.app/docs](https://veracrawl.vercel.app/docs) | Full `veracrawl/1.0` protocol spec, HTTP headers, 7-step verifier & MCP guide |
| **Publisher Console** | [https://veracrawl.vercel.app/console](https://veracrawl.vercel.app/console) | Concordium Wallet-authenticated desk for live receipts, fleet status & 402 challenges |
| **Meridian Dispatch** | [https://veracrawl.vercel.app/meridian](https://veracrawl.vercel.app/meridian) | Sample publication whose full reports & datasets route through the live `HTTP 402` edge |
| **Live `HTTP 402` Edge** | [`https://edge-production-d34da735.up.railway.app/articles/2026-ai-report`](https://edge-production-d34da735.up.railway.app/articles/2026-ai-report) | Stateless Express edge gate enforcing `veracrawl/1.0` against Concordium Testnet |

Try hitting a protected resource directly:

```bash
curl -s -i https://edge-production-d34da735.up.railway.app/articles/2026-ai-report | head -n 20
```

---

## How It Works

```mermaid
sequenceDiagram
    autonumber
    participant C as AI Crawler / MCP Tool
    participant E as Stateless Edge Gate
    participant V as 7-Step Verifier (Private)
    participant L1 as Concordium Testnet & Facilitator

    C->>E: GET /articles/2026-ai-report
    E-->>C: 402 Payment Required (0.02 EURQ + tdmPolicyHash + ZKP Challenge)

    alt First request in batch (1x per 100 requests)
        C->>E: Signed Worker Headers + x402 EURQ Signature (or Web3ID ZKP)
        E->>V: Verify clearance payload
        V->>L1: 7-Step gRPC check (CIS-8004, CIS-2, Agent Card SHA-256, CIS-8, agentWallet)
        V->>L1: Sponsored Protocol 10 EURQ transfer (0.00 CCD crawler fee) -> Royalty Wallet
        V-->>E: Ed25519 CrawlPass (100 req / 15m) + Signed TDM Receipt
        E-->>C: 200 OK + Content + X-VERACRAWL-PASS + X-Concordium-TDM-Receipt
    else Subsequent 99 requests (< 2 ms fast path, 0 RPC)
        C->>E: Signed Worker Headers + X-VERACRAWL-PASS
        E->>E: Verify Ed25519 JWT + worker sig + 60s replay window + CIS-8 revocation set
        E-->>C: 200 OK + Content + Signed TDM Receipt (< 2 ms)
    end
```

### The 7-Step Trustless Verification (`verifier/checks.ts`)

On initial pass issuance, the private verifier executes seven live checks against Concordium Testnet:

1. **Registry Integrity:** Confirms `CIS-8004` (`<12802,0>`) and `CIS-8` (`<12801,0>`) contract instances on-chain.
2. **Active Agent Status:** Verifies both company and publisher `CIS-8004` agents are active and unrevoked.
3. **Live `CIS-2` Ownership:** Confirms current NFT ownership of both agent identities.
4. **Byte-Exact Metadata Hash:** Fetches the hosted `agent-card.json` and matches its SHA-256 against the on-chain `metadata_hash` (a 1-byte tamper triggers `403 METADATA_HASH_MISMATCH`).
5. **Per-Worker `CIS-8` Authorization:** Verifies the signing worker key (`worker-alpha`, etc.) is actively bound to the corporate agent and not revoked.
6. **Decoupled Royalty Routing:** Confirms `payTo` equals the publisher's on-chain `agentWallet` (`royaltyWallet`), separate from the governance `ownerAccount`.
7. **Finalized Settlement or ZKP:** Settles the sponsored `@x402/concordium` `EURQ` payment on-chain (or validates the Web3 ID zero-knowledge presentation).

---

## Why Concordium

| Requirement | Cloudflare Pay-Per-Crawl / Cards | EVM / Solana | Concordium + VeraCrawl |
| --- | --- | --- | --- |
| **Access & Custody** | Invite-only CDN lock-in; custodial fiat pools | Smart-contract escrow risk | Open `HTTP 402` + decoupled `agentWallet` + Q1 2027 PLLs |
| **Gas & Micro-Economics** | €0.85–€1.51 card fee drag | Bots must hold volatile native gas tokens | Protocol 10 + `@x402`: sponsored gas, **`0.00 CCD`** on crawler |
| **Academic Exemption** | Blanket block or manual KYC | No protocol-level identity layer | Native **Web3 ID ZKP**: `0.00 EURQ`, zero PII stored |
| **Fleet Governance** | Shared static API keys | Flat EOAs; full key rotation on leak | **`CIS-8004` + `CIS-8`**: revoke 1 rogue worker live in seconds |
| **Compliance Proof** | Proprietary vendor CSVs | Raw tx hashes without policy binding | Signed `X-Concordium-TDM-Receipt` + EU AI Act Art. 53 exporter |

---

## Live Concordium Testnet Evidence

- **Company Agent (`CIS-8004` #2024):**
  - Register tx: [`fa87c865...96ec04f8`](https://ccdexplorer.io/testnet/transaction/fa87c865281b3103d59861f783c1be8b97b0ae71c899af8f59b16a4296ec04f8)
  - `setAgentURI` tx: [`188c54f5...fd756e9e`](https://ccdexplorer.io/testnet/transaction/188c54f582e648e8c20b49ec71e04f51f16d5a6e11361fc49ccaab87fd756e9e)
- **Publisher Agent (`CIS-8004` #2025):**
  - Register tx: [`db93b9cd...9e088fc3`](https://ccdexplorer.io/testnet/transaction/db93b9cd461ea5840c9a71e9ca793fa56054dab2148133b8fa00c6bd9e088fc3)
  - `setAgentWallet` (decoupled royalty wallet) tx: [`28d9f515...5e990655`](https://ccdexplorer.io/testnet/transaction/28d9f515b1d43b6f745eca2deaae8785d1a32099e5613e37650f20f55e990655)
  - `setAgentURI` tx: [`8d62eb98...915b62a7`](https://ccdexplorer.io/testnet/transaction/8d62eb988d3ba4b13fb18949936c2297ce40cf74dff37809970d1f36915b62a7)
- **`CIS-8` Worker Key Registrations:**
  - `worker-alpha`: [`51d6ee52...933f9a7`](https://ccdexplorer.io/testnet/transaction/51d6ee522130bc77b848bfbdff42f963c2388246baa40a36639794b60933f9a7)
  - `worker-rogue`: [`73a8a0bf...5db99a76`](https://ccdexplorer.io/testnet/transaction/73a8a0bfc35be842f38f5ab406f66082d9b0ef4c6e98a598c8068ce85db99a76)
- **Finalized Sponsored `EURQ` Crawl Settlements (`0.00 CCD` crawler fee):**
  - [`a894d0e9...0d2f69c4`](https://ccdexplorer.io/testnet/transaction/a894d0e94a8368de88ad9f2451499cd2f70344e2c566f7bc247aa8ad0d2f69c4)
  - [`6c92bbc3...6737c53aa`](https://ccdexplorer.io/testnet/transaction/6c92bbc3913c4e42578044d20da4648b5d783a759a9c89c215145906737c53aa)
  - [`fd4ae33b...8cf5190f91`](https://ccdexplorer.io/testnet/transaction/fd4ae33bc71f0a72285fff555804b01096cc13c64044bb591c702a8cf5190f91)

---

## Repository Structure

```text
veracrawl/
├── edge/          # Stateless HTTP 402 Express gate, <2ms CrawlPass validator & Concordium Wallet auth
├── verifier/      # Private 7-step Concordium gRPC verifier, @x402 bridge, ZKP check & receipt signer
├── crawler/       # Autonomous crawler client, stdio MCP server (verified_crawl_fetch) & Art. 53 exporter
├── fleet/         # On-chain CIS-8004 / CIS-8 provisioning, worker key revocation & rebinding scripts
├── protocol/      # Shared wire types, parsers, error codes & typed VeraCrawl HTTP client
├── web/           # React Publisher Console (/console) with Concordium Browser Wallet sign-in
├── meridian/      # Meridian Dispatch sample publication routing full articles/datasets to the edge
├── docs/          # Technical documentation site (/docs)
├── landing/       # Public product & integration overview page
└── tests/         # End-to-end Concordium Testnet verification suite (TC-01 through TC-06)
```

---

## Account Topology & Custody Boundaries

One `WALLET_SEED` derives four isolated Concordium Testnet roles:

| Env Variable | Role | CCD Balance | Token Balance | Security Boundary |
| --- | --- | --- | --- | --- |
| `PUBLISHER_OWNER_ADDRESS` | Mints publisher `CIS-8004` NFT, sets URI & `agentWallet`, signs into `/console` | Faucet CCD | — | Governance & console auth only; holds zero crawl royalties |
| `PUBLISHER_ROYALTY_ADDRESS` | Bound on-chain as publisher `agentWallet` | `0 CCD` | Receives `EURQ` | Direct non-custodial recipient of all `x402` settlements |
| `COMPANY_OWNER_ADDRESS` | Mints corporate `CIS-8004` NFT, registers/revokes `CIS-8` worker keys | Faucet CCD | — | Fleet governance only |
| `CRAWLER_PAYMENT_ADDRESS` | Signs sponsored `EURQ` `x402` transfers | **`0.00 CCD`** | Testnet `EURQ` | Hosted facilitator sponsors CCD gas via Protocol 10 |

- **`FACILITATOR_API_KEY`** is read **exclusively by `verifier/server.ts`**. Neither the public edge proxy, the crawler, nor the browser console ever holds it.
- **`WALLET_SEED`** is **never** loaded by `edge/server.ts` or `verifier/server.ts`. The edge holds only a rotatable Ed25519 operational key (`verifier-key.json`) for pass/receipt verification.

---

## Quick Start

### 1. Install & Configure

```bash
npm install
npm run build
cp .env.example .env
```

Populate `.env`:
- `WALLET_SEED`, `PUBLISHER_OWNER_ADDRESS`, `PUBLISHER_ROYALTY_ADDRESS`, `COMPANY_OWNER_ADDRESS`, `CRAWLER_PAYMENT_ADDRESS`
- `FACILITATOR_URL=https://x402-facilitator.testnet.concordium.com` and `FACILITATOR_API_KEY`
- `VERIFIER_URL=http://127.0.0.1:8788` and `EDGE_URL=http://127.0.0.1:8787`
- Optional on `edge`: `PUBLISHER_AUTH=required`, `SESSION_SECRET=<random-secret>`, and `PUBLISHER_AUTH_ACCOUNTS=<extra-addresses>`
- Optional for academic ZKP (`TC-02`): `ZKP_PROOF` (when omitted, the academic track fails closed)

*(Optional)* Provision fresh testnet `CIS-8004` agents and `CIS-8` worker keys from scratch:

```bash
npm run fleet:setup
```

### 2. Start Services

```bash
# Terminal 1 — Private 7-step Concordium verifier & x402 facilitator bridge (:8788)
npm run verifier

# Terminal 2 — Stateless HTTP 402 edge gate + Publisher Console at /console (:8787)
npm run edge

# Terminal 3 (optional) — Standalone Meridian Dispatch publication (:8789)
npm run meridian
```

### 3. Run the End-to-End Demo

```bash
npm run demo
```

Checks service health, confirms unauthenticated `402` enforcement, settles `0.02 EURQ` on-chain with `worker-alpha` (`0.00 CCD` crawler gas), fetches four additional Meridian resources via cached `CrawlPass` in `< 2 ms`, writes `art53-compliance-summary.md` + `art53-compliance-report.json`, and prints the Testnet CCDExplorer link.

---

## MCP Integration (Cursor & Claude Desktop)

VeraCrawl ships a ready-to-use Model Context Protocol server (`crawler/mcp.ts`) exposing `verified_crawl_fetch`, allowing any AI agent to autonomously negotiate `HTTP 402` gates, reuse cached `CrawlPass` tokens, and log EU AI Act receipts.

Add to `.cursor/mcp.json` or `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "veracrawl": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/veracrawl/crawler/mcp.ts"],
      "env": {
        "EDGE_URL": "https://edge-production-d34da735.up.railway.app"
      }
    }
  }
}
```

---

## CLI, Security & Compliance Commands

```bash
# Commercial x402 crawl (single URL or full demo archive)
npm run crawl -- --url http://127.0.0.1:8787/articles/2026-ai-report --worker worker-alpha --mode commercial_x402

# Academic Web3 ID ZKP crawl (0.00 EURQ, zero PII)
npm run crawl -- --url http://127.0.0.1:8787/articles/2026-ai-report --worker worker-alpha --mode academic_zkp

# Verify 1-byte Agent Card tamper rejection (403 METADATA_HASH_MISMATCH) and restore safely
npm run tamper:check

# Revoke worker-rogue on CIS-8 + notify edge (403 for worker-rogue, 200 for worker-alpha)
npm run revoke:rogue

# Re-bind worker-rogue on CIS-8 and clear edge revocation cache
npm run rebind:rogue

# Export EU AI Act Article 53(1)(d) Markdown + JSON compliance dossier from audit-receipts.jsonl
npm run export:art53
```

### Verification & Test Suites

```bash
# Fast offline unit suite (edge gate, Concordium Wallet auth, Art. 53 exporter, MCP server, Meridian)
npm run test:unit

# Full testnet integration suite (unit tests + TC-01..TC-06 against live verifier & edge)
# Note: TC-02 requires ZKP_PROOF; run `npm run rebind:rogue` after TC-05 to restore worker-rogue.
npm test
```

---

## Production Deployment

VeraCrawl deploys cleanly as **two backend services on Railway** (`verifier` on private `.railway.internal` networking; `edge` on public HTTPS) plus **static frontends on Vercel** (`/`, `/console`, `/meridian`). See [RAILWAY.md](RAILWAY.md) for the step-by-step topology and environment variable setup.

---

## Roadmap & MVP Boundaries

The live Concordium Testnet MVP settles in **`EURQ`**. Mainnet `CIS-8004` / `CIS-8` migration, native **Protocol-Level Locks (PLLs)** (`ProtocolLevelLockEscrow`), and native **Verified by Concordium Domain Control (VCDC)** (`VcdcDomainVerifier`) are modularly isolated behind adapter interfaces for Q1–Q3 2027 (see [prdv2.md](prdv2.md) §12) and intentionally throw explicit `"not in the testnet MVP"` errors in this build.
