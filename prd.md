# Product Requirements Document (PRD): VeraCrawl

| Field | Specification |
| --- | --- |
| **Product Name** | **VeraCrawl** |
| **Version** | `v1.0.0-testnet` (Hackathon MVP) / `v2.0.0-mainnet` (Grant Production Target) |
| **Target Release** | Wednesday, December 9, 2026, 23:59 UTC (Concordium Trusted Agents Hackathon Lock) |
| **Primary Stack** | Concordium (`CIS-8004`, `CIS-8`, `@x402/concordium`, Protocol 10 Sponsored Tx, Web3 ID ZKP), TypeScript, Cloudflare Workers / Express, MCP |
| **Grant Alignment** | Concordium 75M CCD Grants Program — *Agentic Payments & Commerce* (Primary), *Guardrails & Audit Trails* (Secondary) |

---

## 1. Executive Summary & Problem Statement

### 1.1 Market Breakdown

Three operational and legal failures have converged at the boundary between web publishers and automated AI crawlers:

1. **Toothless Opt-Out Standards:** Passive `robots.txt` and `llms.txt` exclusions rely entirely on voluntary compliance. Unverified AI scrapers routinely spoof user agents and rotate residential proxies to harvest content without permission.
2. **Unmonetizable Crawler Traffic:** Publishers lack an automated, low-friction settlement rail to license content per request or per batch to commercial Retrieval-Augmented Generation (RAG) and foundation-model pipelines without erecting human-only CAPTCHAs or managing custodial billing accounts.
3. **Statutory & Litigation Exposure for AI Builders:** Under **EU AI Act Article 53**, General-Purpose AI (GPAI) providers must implement technical policies to identify and respect machine-readable Text and Data Mining (TDM) rights reservations under DSM Directive Article 4(3) and publish detailed summaries of content used for training. Simultaneously, U.S. litigation (*Amazon v. Perplexity*) has underscored that automated agents require tamper-evident proof of platform authorization to mitigate Computer Fraud and Abuse Act (CFAA) liability.

### 1.2 Solution Overview

**VeraCrawl** is a drop-in edge proxy (deployable as a Cloudflare Worker, Nginx `auth_request` sidecar, or Express/WordPress middleware) that upgrades passive `robots.txt` directives into a cryptographically enforced **HTTP 402** licensing gate on Concordium.

* **Zero-PII Dual-Tier Access:** Commercial AI crawlers settle gas-sponsored `EURR` micro-fees via `@x402/concordium` directly to the publisher's decoupled `agentWallet`, while verified non-commercial academic researchers unlock free access via Web3 ID Zero-Knowledge Proofs (ZKPs) without exposing personal data.
* **Fleet Key Governance (`CIS-8004` + `CIS-8`):** AI operators register one verified corporate identity on `CIS-8004` while binding individual signing keys per scraper worker in `CIS-8`—enabling publishers to revoke a single compromised or abusive worker key in real time without disrupting the rest of the fleet.
* **EU AI Act Article 53 & CFAA Receipts:** Every authorized `200 OK` response returns a signed, hash-anchored `X-Concordium-TDM-Receipt` proving licensed crawl scope and providing audit-ready documentation for EU AI Act Article 53 compliance.

---

## 2. Target Personas & User Stories

| Persona | Core Goal | Key User Stories |
| --- | --- | --- |
| **Publisher / Rightsholder** | Monetize commercial AI scraping and enforce TDM opt-outs without building payment or KYC infrastructure. | • As a publisher, I want to publish machine-readable TDM pricing and license terms so unauthorized bots receive `HTTP 402` instead of harvesting raw HTML.<br>

<br>• As a publisher, I want royalties routed to a dedicated `agentWallet` separate from my admin identity key.<br>

<br>• As a publisher, I want to block a single rogue scraper node immediately when its `CIS-8` key is revoked. |
| **Commercial AI Lab / RAG Operator** | Ingest licensed web data autonomously without managing native gas tokens (`CCD`) or risking EU AI Act / CFAA non-compliance. | • As an AI engineer, I want my crawler workers to authenticate with lightweight `CIS-8` keys and hold zero `CCD` while settling `EURR` fees via a sponsor facilitator.<br>

<br>• As a compliance officer, I want every scraped document paired with a signed cryptographic receipt ready for EU AI Act Article 53 reporting. |
| **Academic / Non-Commercial Researcher** | Access public research corpora for non-commercial TDM (protected under DSM Directive Article 4 exemptions) without handing over passports or institutional PII. | • As a researcher, I want to present a Web3 ID ZKP attestation at the `HTTP 402` gate to gain free access without revealing my identity to the site operator. |

---

## 3. System Architecture & Protocol Stack

VeraCrawl uses a **two-phase edge architecture** so blockchain verification never bottlenecks per-page crawl throughput:

1. **Clearance Phase (Once per Session/Batch):** An unauthenticated crawler hits a protected route and receives `HTTP 402 Payment Required`. The crawler retries with either a sender-signed `@x402/concordium` `EURR` payment (`PAYMENT-SIGNATURE`) or a Web3 ID ZKP presentation. On the commercial path the verifier calls `https://x402-facilitator.testnet.concordium.com` with `FACILITATOR_API_KEY`, which co-signs and submits the sponsored transaction. The verifier then mints a short-lived, worker-key-bound **`CrawlPass`** token (valid for 15 minutes or 100 requests).
2. **Execution Phase (Every Page Fetch):** Subsequent `GET` requests include the `CrawlPass` token and a per-request HTTP signature from the worker's `CIS-8` key. The edge proxy validates both locally in **less than 2 milliseconds** and attaches an `X-Concordium-TDM-Receipt` header to every `200 OK` response.

### 3.1 Verified Concordium Testnet Endpoints & Dependencies

| Component | Identifier / Endpoint | Architectural Role |
| --- | --- | --- |
| **Agent Registry** | `CIS-8004` (`<12802,0>` on Testnet; `<10082,0>` on Mainnet) | Stores corporate/publisher agent NFTs, `Active`/`Revoked` status, Agent Card URI, SHA-256 `metadata_hash`, and decoupled `agentWallet`. |
| **External Key Registry** | `CIS-8` (resolve Testnet index via Hosted MCP; `<10081,0>` Mainnet) | Binds individual crawler worker keys (`worker-alpha`, `worker-rogue`) to the parent AI company's Concordium account. |
| **Hosted Registry MCP** | `[https://agent-registry-mcp.concordium.com](https://agent-registry-mcp.concordium.com)` | Generates canonical `CIS-8` signing payloads and resolves contract references. |
| **x402 Payment SDK** | `@x402/concordium` (`v2.32.0`, scheme `exact`) | Builds the `HTTP 402` payment requirement and the crawler's sender-signed sponsored transaction. The crawler sends it in `PAYMENT-SIGNATURE`. |
| **x402 Facilitator** | `https://x402-facilitator.testnet.concordium.com` | Concordium's hosted testnet facilitator. `verifier-service` calls `GET /supported`, `POST /verify`, and `POST /settle` with `FACILITATOR_API_KEY`. `GET /supported` returns the sponsor account copied into `extra.feePayer`. That sponsor pays the CCD fee. The key stays in `.env` on the verifier and is never sent to the crawler or written into the `402` body. |
| **ZKP Verifier** | `[https://web3id-verifier.testnet.concordium.com/v0/verify](https://web3id-verifier.testnet.concordium.com/v0/verify)` | Verifies zero-PII Web3 ID membership/attribute proofs for non-commercial research access. |
| **Core Node SDK** | `@concordium/web-sdk` (`ConcordiumGRPCWebClient`) | Queries live `CIS-2 balanceOf`, `metadata_hash`, `agentWallet`, and `CIS-8` revocation state. |

---

## 4. Functional Requirements

### FR-1: Fleet Identity, Custody Separation & Sequential Onboarding

* **FR-1.1 Custody Separation:** The Publisher entity must separate identity governance (`Publisher-Owner` account holding the `CIS-8004` NFT) from payment receipt (`Publisher-Royalty` account bound as the agent's `agentWallet`).
* **FR-1.2 Fleet-on-One-Account Topology:** An AI company must register one parent `CIS-8004` agent whose `metadata_hash` commits to its SHA-256 EU AI Act Article 53 TDM compliance policy, while binding multiple worker signing keys (Ethereum `eip155:1` or Solana keys) in `CIS-8`.
* **FR-1.3 Sequential Finalization Polling:** Because Concordium enforces strict per-account sequence numbers and `CIS-8004` validates `CIS-8` bindings on-chain during minting, the onboarding CLI (`setup-fleet.ts`) must poll for block finalization after each step (`CIS-8 bind` -> finalize -> `CIS-8004 mint` -> finalize -> `setAgentURI` / `setAgentWallet`).
* **FR-1.4 Live Worker Revocation:** Running `revoke-worker.ts` must execute an on-chain `CIS-8` revocation for a targeted worker key (`worker-rogue`) and invalidate any active `CrawlPass` bound to that key on its next request.

### FR-2: Machine-Readable TDM Discovery & `HTTP 402` Edge Gate

* **FR-2.1 Standard Discovery Manifests:** The proxy must serve `/robots.txt`, `/llms.txt`, and `/.well-known/tdmrep.json` declaring `tdm-reservation: 1` and pointing crawlers to the VeraCrawl `402` licensing gateway.
* **FR-2.2 Domain Ownership Adapter:** Until Verified by Concordium Domain Control (VCDC) is live on testnet, the proxy must verify publisher domain binding via a `DomainVerifierAdapter` checking a DNS TXT record (`_concordium-tdm.<domain>`) or `/.well-known/agent-card.json` matching the publisher's `did:ccd` and `CIS-8004` token ID.
* **FR-2.3 `HTTP 402` Challenge Response:** Unauthenticated requests to protected content paths (`/docs/*`, `/articles/*`, `/datasets/*`) must return `HTTP 402 Payment Required` containing:
* Publisher `did:ccd`, decoupled `agentWallet`, and `tdm_policy_hash`.
* Commercial price (`0.02 EURR` per 100-request `CrawlPass`), network `ccd:4221332d34e1694168c2a0c0b3fd0f27`, scheme `exact`, and `extra.feePayer` taken from the hosted facilitator's `GET /supported`.
* Academic ZKP challenge specification (`non_commercial_research` / eligible jurisdiction credential).



### FR-3: Dual-Track Clearance & Protocol 10 Gas Sponsorship

* **FR-3.1 Commercial Track (`@x402/concordium` + hosted facilitator):**
* `FACILITATOR_URL` is `https://x402-facilitator.testnet.concordium.com`. `FACILITATOR_API_KEY` is set in `.env` and attached by `verifier-service` through the x402 client's `createAuthHeaders` on `/supported`, `/verify`, and `/settle`.
* On startup the verifier calls `GET /supported` and copies the returned sponsor account into every commercial challenge as `extra.feePayer`. `payTo` is the publisher `agentWallet`. The payment asset is the registered testnet PLT symbol (`EURR` in the SDK, 6 decimals; `20000` atomic units = `0.02`). Network is `ccd:4221332d34e1694168c2a0c0b3fd0f27`. Scheme is `exact`. `maxTimeoutSeconds` on the payment is 120. The 15-minute CrawlPass TTL is separate from that payment expiry.
* The crawler retries with `PAYMENT-SIGNATURE`: a version-1 sponsored transfer, signed by the crawler payment account, sponsor signature left empty.
* The verifier runs the seven trustless checks, then `POST /verify` and `POST /settle`. The hosted facilitator co-signs, pays the CCD fee from Concordium's sponsor account, and returns the finalized transaction hash. The crawler account operates at **0.00 CCD**. Settle waits for finality, so the verifier's facilitator timeout is at least 60 seconds.
* The academic ZKP path does not call the facilitator.


* **FR-3.2 Academic Research Track (Web3 ID ZKP):**
* The crawler retries with an `X-ZKP-PROOF` header containing a Web3 ID presentation.
* The proxy validates the proof against `[https://web3id-verifier.testnet.concordium.com/v0/verify](https://web3id-verifier.testnet.concordium.com/v0/verify)` without storing or logging any personally identifiable attributes.



### FR-4: 7-Step Trustless Counterparty Verification & `CrawlPass` Minting

Before issuing a `CrawlPass` or serving content, the proxy must execute all seven trustless checks on-chain:

1. Verify `CIS-8004` contract index (`<12802,0>`) and deployed module reference.
2. Verify corporate agent `status == Active`.
3. Query live `CIS-2 balanceOf` on-chain to confirm the corporate account still holds the agent NFT.
4. Fetch the crawler's off-chain Agent Card, compute its SHA-256 digest, and verify an exact match against the on-chain `metadata_hash` (rejecting tampered cards with `HTTP 403`).
5. Query `CIS-8` directly to verify that the specific worker key signing the request is actively bound to the corporate owner account and has **not** been revoked (rejecting dangling keys with `HTTP 403`).
6. Verify the publisher's decoupled `agentWallet` destination prior to settlement.
7. Confirm finalization/acceptance of the `@x402/concordium` payment or Web3 ID ZKP proof, then return a signed `CrawlPass` JWT (15-minute TTL, 100-request quota, bound to `worker_pubkey`).

### FR-5: EU AI Act Article 53 & CFAA Compliance Receipts

* **FR-5.1 Per-Request Receipt Header:** Every `200 OK` response must include an `X-Concordium-TDM-Receipt` header signed by the publisher proxy, encoding:
* `receipt_id`, `timestamp_utc`, `content_uri`, `content_sha256`
* `publisher_did`, `tdm_policy_hash` (CFAA explicit authorization proof)
* `crawler_agent_id`, `worker_key_id`, `clearance_type` (`x402_eurq` or `web3id_zkp`)
* `settlement_tx_hash` (on-chain anchor)


* **FR-5.2 Article 53(1)(d) Training Data Summary Exporter:** A CLI utility (`export-art53.ts`) must aggregate logged receipts from `audit-receipts.jsonl` into a structured JSON/Markdown compliance report mapping ingested URLs, license hashes, and CCDExplorer transaction proofs to satisfy EU AI Act Article 53 public summary obligations.

### FR-6: Crawler Client & MCP Tool (`verified_crawl_fetch`)

* **FR-6.1 MCP Server Integration:** Expose `verified_crawl_fetch(url, worker_key_alias)` over Model Context Protocol so Claude, Cursor, or LangChain agents can autonomously fetch gated URLs.
* **FR-6.2 Automatic `402` Negotiation:** The tool must automatically catch `HTTP 402`, sign the challenge using the specified `CIS-8` worker key, attach the `@x402/concordium` `EURR` authorization (or ZKP proof), cache the resulting `CrawlPass` across subsequent URLs on the same domain, and append every `X-Concordium-TDM-Receipt` to `audit-receipts.jsonl`.

---

## 5. Non-Functional Requirements

| Category | Requirement |
| --- | --- |
| **Edge Latency** | Cached `CrawlPass` requests must verify local JWT + worker HTTP signature in **less than 2 ms** at the edge without making per-request gRPC calls to Concordium nodes. |
| **Privacy & Zero-PII** | The proxy must never collect, log, or persist names, emails, passport data, or IP-linked identity profiles for academic ZKP users. |
| **Non-Custodial Adapter** | All payment escrow/batch logic must sit behind a `CrawlEscrowAdapter` interface so testnet `x402` batch settlement can swap directly onto Concordium **Protocol-Level Locks (PLLs)** upon their Q1 2027 release. |
| **Testability** | Automated integration tests (`npm test`) must deterministically prove rejection (`HTTP 403`) of (a) a modified Agent Card (`metadata_hash` mismatch) and (b) a worker key revoked in `CIS-8`. |

---

## 6. Wire Protocol & Receipt Schema

### 6.1 `HTTP 402` Challenge Payload (`GET /articles/2026-ai-report` without `CrawlPass`)

```json
{
  "error": "payment_or_zkp_required",
  "protocol": "veracrawl/1.0",
  "publisher": {
    "did": "did:ccd:testnet:42x...",
    "agentId": "1402",
    "royaltyWallet": "3k9...",
    "tdmPolicyHash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  },
  "x402": {
    "scheme": "exact",
    "network": "ccd:4221332d34e1694168c2a0c0b3fd0f27",
    "asset": "EURR",
    "amount": "20000",
    "payTo": "3k9...",
    "maxTimeoutSeconds": 120,
    "extra": {
      "feePayer": "<sponsor account from GET /supported>"
    }
  },
  "pass": {
    "quotaRequests": 100,
    "ttlSeconds": 900
  },
  "zkp": {
    "verifierUrl": "https://web3id-verifier.testnet.concordium.com/v0/verify",
    "requiredStatement": "non_commercial_academic_research"
  }
}

```

### 6.2 `X-Concordium-TDM-Receipt` Payload (Returned on `200 OK`)

```json
{
  "receiptId": "vc_rcpt_01JEG9X7M2K8",
  "issuedAt": "2026-12-08T14:22:10Z",
  "resource": {
    "url": "https://publisher.example/articles/2026-ai-report",
    "contentSha256": "sha256:4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a"
  },
  "authorization": {
    "publisherDid": "did:ccd:testnet:42x...",
    "tdmPolicyHash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "crawlerAgentId": "1405",
    "workerKeyId": "eip155:1:0x71C...89A",
    "clearanceMode": "x402_sponsored_eurq",
    "settlementTxHash": "8a3f9c...e41b"
  },
  "signature": "ed25519:..."
}

```

---

## 7. Hackathon Demo Acceptance Criteria (Due Dec 9, 2026, 23:59 UTC)

To pass judging evaluation and qualify for a top-3 slot, the repository and under-3-minute video must verify six concrete behaviors on Concordium Testnet:

1. **Unauthenticated Block:** Raw `curl` without credentials receives `HTTP 402` with machine-readable TDM policy hash and pricing.
2. **Academic Zero-PII Pass:** Researcher agent presents a Web3 ID ZKP proof and receives `200 OK` + signed `X-Concordium-TDM-Receipt` at zero cost and zero PII disclosure.
3. **Gasless Commercial Fleet Pass:** `worker-alpha` (holding **0.00 CCD**) settles `EURR` through `https://x402-facilitator.testnet.concordium.com`, receives a `CrawlPass`, fetches multiple pages at sub-2ms edge latency, and exports an EU AI Act Article 53 compliance summary. The CCD fee is paid by the sponsor account from `GET /supported`.
4. **Live `CIS-8` Single-Worker Revocation:** `worker-rogue` is revoked on-chain in `CIS-8` and is immediately blocked (`HTTP 403`) on its next request while `worker-alpha` continues operating under the same corporate `CIS-8004` agent.
5. **Metadata Tamper Rejection:** Modifying a single byte in the off-chain Agent Card triggers a SHA-256 `metadata_hash` mismatch rejection (`HTTP 403`).
6. **Custody Separation on CCDExplorer:** Live testnet explorer links prove that `EURR` royalties landed in the publisher's decoupled `agentWallet` rather than the `Publisher-Owner` account.

---

## 8. Post-Hackathon Mainnet Roadmap (75M CCD Grants Program)

* **Milestone 1 (Q1 2027 — Mainnet Launch & Pilot Publishers):** Migrate from testnet to Mainnet `CIS-8004` (`<10082,0>`) and `CIS-8` (`<10081,0>`), publish the one-click Cloudflare Worker and WordPress plugins, and onboard 5–10 technical documentation portals or independent publishers.
* **Milestone 2 (Q1–Q2 2027 — Protocol-Level Locks Migration):** Upgrade `CrawlEscrowAdapter` from facilitator-settled batches onto native Concordium **Protocol-Level Locks (PLLs)** so AI labs lock capped monthly crawl budgets at the protocol layer with a bounded blast radius per `CIS-8` worker.
* **Milestone 3 (Q2–Q3 2027 — EU AI Act Enterprise Compliance SaaS):** Launch a hosted compliance portal generating audit-ready EU AI Act Article 53(1)(c) rights-reservation logs and Article 53(1)(d) training data summaries anchored to Concordium mainnet receipts.