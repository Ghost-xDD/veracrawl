# Product Requirements Document (PRD): VeraCrawl

| Metadata | Specification |
| --- | --- |
| **Product Name** | **VeraCrawl** |
| **Document Status** | Final Implementation Spec (`v1.0-testnet` MVP / `v2.0-mainnet` Grant Blueprint) |
| **Hackathon Deadline** | Wednesday, December 9, 2026, 23:59 UTC (~52 hours remaining) |
| **Judging Criteria Alignment** | 1. Depth of Concordium integration (Identity + Registry + Payments)<br>

<br>2. Credible path from testnet build to mainnet users |
| **Core Protocol Stack** | Concordium (`CIS-8004`, `CIS-8`, `@x402/concordium` v2.32.0, Protocol 10 Sponsored Tx, Web3 ID ZKP, `EURR`), TypeScript, Cloudflare Workers / Express, MCP |
| **Grant Program Alignment** | Concordium 75M CCD Grants Program — *Agentic Payments & Commerce* (Primary), *Guardrails & Audit Trails* (Secondary) |

---

## 1. Problem Statement & Strategic Context

### 1.1 The 2026 Web-to-AI Licensing Breakdown

Automated AI crawlers now generate the majority of non-human web traffic, creating an operational and legal breakdown across publishers and AI builders:

1. **Unenforceable Opt-Outs:** `robots.txt`, `llms.txt`, and HTTP TDM headers rely entirely on voluntary compliance. Unverified scrapers spoof user agents, ignore crawl-delay rules, and rotate residential IP proxies.
2. **Broken Publisher Unit Economics:** Publishers cannot monetize automated Retrieval-Augmented Generation (RAG) or training ingestion without blocking benign bots via human CAPTCHAs or negotiating bilateral enterprise contracts. Standard card rails (€0.85–€1.51 processing overhead) make per-crawl micro-licensing economically unviable.
3. **Statutory & Litigation Exposure for AI Builders:**
* **EU AI Act Article 53(1)(c)–(d):** General-Purpose AI (GPAI) providers must deploy technical policies that identify and respect machine-readable Text and Data Mining (TDM) opt-outs (DSM Directive Article 4(3)) and publish auditable summaries of training data sources.
* **CFAA Authorization (*Amazon v. Perplexity*, 2026):** Automated agents operating without verifiable platform authorization face direct Computer Fraud and Abuse Act liability; a user's prompt does not constitute consent from a third-party site operator.


4. **Academic Research Collateral Damage:** Blanket paywalls or invasive KYC portals lock out non-commercial university and public-interest researchers who hold statutory TDM exemptions under EU law.

### 1.2 Why Concordium Is Structurally Required

Building VeraCrawl on permissionless EVM chains or Solana fails to resolve the core market failures:

* **Zero-PII Academic Tier + Legal Corporate Accountability:** Concordium’s base-layer identity model separates off-chain Identity Provider (IdP) verification from on-chain accounts. Academic researchers prove non-commercial status via Web3 ID Zero-Knowledge Proofs without disclosing personal data to publishers, while commercial AI fleets anchor to legally accountable corporate accounts without turning publishers into PII honeypots.
* **Fleet Key Isolation (`CIS-8004` + `CIS-8`):** One corporate `CIS-8004` agent governs hundreds of distributed scraper nodes registered as individual signing keys in `CIS-8`. Compromised or abusive nodes can be revoked individually without rotating corporate identity or disrupting healthy workers.
* **Zero-Gas Agent Settlement (Protocol 10 + `@x402/concordium`):** Protocol 10 separates transaction execution from gas payment. Concordium's hosted facilitator at `https://x402-facilitator.testnet.concordium.com` pays the ~€0.01 CCD fee so the crawler payment account holds **0.00 CCD** and settles strictly in `EURR`.
* **Non-Custodial Escrow Upgrade Path:** Protocol-Level Locks (PLLs), scheduled for Q1 2027, enable AI companies to lock prepaid crawl budgets natively at the protocol layer with zero smart-contract honeypot risk.

---

## 2. Scope & Release Boundaries

| Capability | `v1.0-testnet` (Dec 9 Hackathon MVP) | `v2.0-mainnet` (Q1–Q3 2027 Grant Roadmap) |
| --- | --- | --- |
| **Identity & Registry** | Testnet mock IdP identities (confirmed valid for judging), Testnet `CIS-8004` (`<12802,0>`) & `CIS-8`, decoupled publisher `agentWallet`. | Mainnet IdP & Business IDs, Mainnet `CIS-8004` (`<10082,0>`) & `CIS-8` (`<10081,0>`). |
| **Domain Binding** | `DomainVerifierAdapter` via DNS TXT (`_concordium-tdm`) + `/.well-known/agent-card.json`. | Native Verified by Concordium Domain Control (VCDC) adapter swap. |
| **Commercial Payments** | `@x402/concordium` scheme `exact`, asset `EURR`, settled by Concordium's hosted facilitator `https://x402-facilitator.testnet.concordium.com`. `FACILITATOR_API_KEY` is verifier-only. `extra.feePayer` comes from `GET /supported`. | Mainnet `EURR` / regulated PLT settlement + Protocol-Level Locks (PLLs) via `CrawlEscrowAdapter`. |
| **Academic Access** | Live Web3 ID ZKP verification via `[web3id-verifier.testnet.concordium.com/v0/verify](https://web3id-verifier.testnet.concordium.com/v0/verify)`. | Multi-issuer academic & public-interest ZKP credential registry. |
| **Edge Deployment** | Cloudflare Worker (Wrangler) + Express/Nginx `auth_request` proxy protecting a live sample publisher site. | Production WordPress plugin, Cloudflare Marketplace app, and Nginx C/Lua module. |
| **Compliance Export** | Signed `X-Concordium-TDM-Receipt` headers + `audit-receipts.jsonl` + CLI EU AI Act Article 53 report generator. | Hosted B2B SaaS compliance dashboard with automated Merkle batch anchoring on Mainnet. |

---

## 3. System Actors, Accounts & Custody Topology

VeraCrawl requires four Concordium accounts plus two external worker keys on Testnet. The CCD fee sponsor is Concordium's hosted facilitator, not an account this project creates.

| Logical Actor | Account / Key Type | Initial Testnet Funding | Role & Custody Boundary |
| --- | --- | --- | --- |
| **Publisher Owner** | Concordium Testnet Account | 2,000 CCD (Faucet) | Mints Publisher `CIS-8004` NFT, sets `metadata_hash`, and binds the decoupled `agentWallet`. Holds zero royalty funds. |
| **Publisher Royalty Wallet** | Separate Concordium Testnet Account | 0 CCD (receives `EURR`) | Bound as Publisher's `agentWallet` in `CIS-8004`. Receives all `x402` crawl royalties directly. |
| **AI Company Owner** | Concordium Testnet Account | 2,000 CCD (Faucet) | Owns corporate `CIS-8004` agent NFT, binds/revokes worker keys in `CIS-8`, holds `metadata_hash` of TDM compliance policy. |
| **Crawler Payment Account** | Concordium Testnet Account | **0.00 CCD** + testnet `EURR` | Signs the `@x402/concordium` sponsored transfer. CCD stays at `0.00` so CCDExplorer shows the hosted sponsor paid the fee. |
| **Worker Keys (`worker-alpha`, `worker-rogue`)** | 2x Ethereum (`eip155:1`) or Solana keypairs | None (signing keys only) | Registered in `CIS-8` under AI Company Owner. Used to sign per-request HTTP headers. Standard EVM/Solana chains only (avoid unlisted chains). |
| **Hosted Facilitator** | `https://x402-facilitator.testnet.concordium.com` | Concordium's sponsor pays CCD. This project holds no sponsor key. | `verifier-service` authenticates with `FACILITATOR_API_KEY` and calls `/supported`, `/verify`, and `/settle`. The crawler and the edge never see the key. |

---

## 4. Technical Architecture & Component Breakdown

VeraCrawl separates **heavy cryptographic clearance** (executed once per session/batch) from **lightweight edge enforcement** (executed on every page fetch) to preserve web-scale latency.

### 4.1 Repository Layout

The repo is one Node project. Folders are roles, not publishable packages.

1. **`fleet/`**: On-chain onboarding and lifecycle management scripts (`setup-fleet.ts`, `revoke-worker.ts`, `verify-chain.ts`) built on `@concordium/web-sdk` and Concordium's Hosted Agent Registry MCP (`[https://agent-registry-mcp.concordium.com](https://agent-registry-mcp.concordium.com)`).
2. **`verifier/`**: Node/TypeScript backend hosting:
* The **7-Step Trustless Counterparty Verifier** (`ConcordiumGRPCWebClient`).
* The **Web3 ID ZKP Verifier Bridge** (`[https://web3id-verifier.testnet.concordium.com/v0/verify](https://web3id-verifier.testnet.concordium.com/v0/verify)`).
* The **`CrawlEscrowAdapter`** (calls `https://x402-facilitator.testnet.concordium.com` with `FACILITATOR_API_KEY` on `/supported`, `/verify`, and `/settle`. `GET /supported` supplies `extra.feePayer`. The adapter holds no sponsor private key).
* The **`CrawlPass` JWT Issuer** and **`X-Concordium-TDM-Receipt` Signer** (Ed25519).


3. **`edge/`**: Deployable **Cloudflare Worker** (and Express/Nginx `auth_request` mirror) sitting in front of a sample publisher origin (`/articles/*`, `/docs/*`, `/datasets/*`). Serves `robots.txt`, `llms.txt`, and `/.well-known/tdmrep.json`, returns `HTTP 402` challenges, validates cached `CrawlPass` tokens + per-request worker signatures locally in less than 2 ms, and attaches signed compliance receipts to every `200 OK` response. Also serves the built console from `web/`.
4. **`crawler/`**: Headless crawler SDK, CLI demo harness, **MCP Server** exposing `verified_crawl_fetch` (for Claude, Cursor, or LangChain), and the **EU AI Act Article 53 Exporter** (`export-art53.ts`).
5. **`protocol/`**: Shared HTTP types and client (`402` body, receipts, snapshot, error codes). Imported as `@protocol`.
6. **`web/`**: The console. Reusable screen components (`Paywall`, `ReceiptCard`) live in `web/src/ui` and are composed by the pages in `web/src/pages`. The browser talks only to the edge's public routes.

### 4.2 End-to-End Request Lifecycle

1. **Discovery:** Crawler reads `GET /robots.txt` or `GET /.well-known/tdmrep.json` and detects `tdm-reservation: 1` with the VeraCrawl `402` policy URI.
2. **Initial Request:** Crawler worker (`worker-alpha`) sends `GET /articles/2026-ai-report` without a `CrawlPass`.
3. **Challenge:** Edge Proxy returns `HTTP 402 Payment Required` containing publisher `did:ccd`, decoupled `agentWallet`, `tdm_policy_hash`, the `EURR` price (`0.02 EURR` per 100 requests), `extra.feePayer` from the hosted facilitator, and academic ZKP parameters.
4. **Clearance Submission:**
* *Commercial Path:* Crawler retries with `PAYMENT-SIGNATURE` (sender-signed `@x402/concordium` version-1 sponsored `EURR` transfer, sponsor slot empty), `X-VERACRAWL-AGENT-ID`, `X-VERACRAWL-WORKER-KEY`, and `X-VERACRAWL-SIG`.
* *Academic Path:* Researcher retries with `X-ZKP-PROOF` (Web3 ID presentation) and does not call the facilitator.


5. **7-Step On-Chain Verification & Settlement:** Edge Proxy calls `POST /internal/clear` on `verifier-service`. The verifier runs all 7 trustless on-chain checks, validates live `CIS-8` worker key status, then sends the payment to the hosted facilitator (`POST /verify`, then `POST /settle`) so the `EURR` transfer lands on the publisher's decoupled `agentWallet`. The academic path validates the ZKP instead. The verifier returns a signed `CrawlPass` JWT plus `settlementTxHash` (null on the ZKP path).
6. **Edge Caching & Fast Path:** Edge Proxy returns `200 OK` with `X-VERACRAWL-PASS` and `X-Concordium-TDM-Receipt`. For the next 99 requests (or 15 minutes), `worker-alpha` sends `X-VERACRAWL-PASS` + per-request worker signature; Edge Proxy verifies locally in less than 2 ms and checks an in-memory/KV revocation list synced against `CIS-8`.
7. **Live Revocation:** When `revoke-worker.ts` revokes `worker-rogue` in `CIS-8`, the revocation webhook/poller flags `worker-rogue` in the edge revocation cache (and any fresh clearance fails step 5 on-chain), causing `worker-rogue` to receive `HTTP 403 Forbidden` immediately while `worker-alpha` remains unaffected.

---

## 5. Detailed Functional Requirements

### 5.1 Fleet Identity & Sequential On-Chain Provisioning (`FR-1`)

* **FR-1.1 Sequential Finalization Discipline:** Concordium requires strictly monotonic account nonces and on-chain validation of `CIS-8` entries before `CIS-8004` minting. `setup-fleet.ts` must execute sequentially with block-finalization polling (`waitForFinalization(txHash)`) between every step:
1. Register `worker-alpha` external key in `CIS-8` -> wait for finalization.
2. Register `worker-rogue` external key in `CIS-8` -> wait for finalization.
3. Mint AI Company `CIS-8004` agent NFT referencing `CIS-8` -> wait for finalization.
4. Call `setAgentURI` committing the Agent Card URL and its exact SHA-256 `metadata_hash` -> wait for finalization.
5. Mint Publisher `CIS-8004` agent NFT -> wait for finalization -> call `setAgentWallet` binding the separate `Publisher-Royalty` account -> wait for finalization.


* **FR-1.2 Agent Card Compliance:** Both Publisher and AI Company Agent Cards must adhere to the A2A/ERC-8004 schema and include the v1 Verified by Concordium Badge extension (`[https://docs.concordium.com/a2a-extensions/concordium-badge/v1](https://docs.concordium.com/a2a-extensions/concordium-badge/v1)`) with CAIP-19 `tokenAddress`, CAIP-10 `owner.account`, and `contracts`.
* **FR-1.3 Deterministic Revocation Script:** `revoke-worker.ts --key <worker-rogue-id>` must submit a `CIS-8` revoke transaction, wait for finalization, print the CCDExplorer URL, and notify the edge proxy's revocation endpoint (or trigger immediate cache invalidation).

### 5.2 Machine-Readable Discovery & Domain Verification (`FR-2`)

* **FR-2.1 Discovery Endpoints:** Edge Proxy must serve:
* `GET /robots.txt`: Standard crawler instructions with `X-TDM-Policy: /.well-known/tdmrep.json`.
* `GET /.well-known/tdmrep.json`: W3C TDM Reservation Protocol JSON (`tdm-reservation: 1`, `tdm-policy: https://<host>/.well-known/tdm-policy.json`).
* `GET /.well-known/tdm-policy.json`: Canonical machine-readable license specifying permitted uses (RAG, training, citation), rate limits, `EURR` pricing, academic ZKP exemption, and CFAA authorization terms. Its SHA-256 digest is `tdmPolicyHash`.
* `GET /.well-known/agent-card.json`: Publisher's signed A2A Agent Card.


* **FR-2.2 `DomainVerifierAdapter`:** Because VCDC is still rolling out on testnet, domain binding must sit behind a clean adapter interface:
* `DnsWellKnownDomainVerifier` (Active for MVP): Resolves DNS TXT `_concordium-tdm.<domain>` or fetches `/.well-known/agent-card.json` and verifies that the `did:ccd` and `CIS-8004` token ID match the on-chain Publisher owner.
* `VcdcDomainVerifier` (Post-Hackathon Stub): Interfaces with Concordium VCDC attestations once live.



### 5.3 `HTTP 402` Challenge & Dual-Track Clearance (`FR-3`)

* **FR-3.1 Protected Route Gating:** Any request to configured protected prefixes (`/articles/*`, `/docs/*`, `/datasets/*`) lacking a valid `X-VERACRAWL-PASS` header (unless matching a whitelisted human browser bypass toggle for demo visibility) receives `HTTP 402 Payment Required` with `Content-Type: application/json`. The commercial requirement is the `x402` object in that body (`scheme: exact`, `extra.feePayer` from the hosted facilitator). The crawler answers it with `PAYMENT-SIGNATURE`.
* **FR-3.2 Commercial Track (`@x402/concordium` + hosted facilitator):**
* Scheme `exact` on network `ccd:4221332d34e1694168c2a0c0b3fd0f27`, asset `EURR` (6 decimals; `20000` atomic units = `0.02 EURR` per 100-request pass). `payTo` is the publisher `agentWallet`. `maxTimeoutSeconds` is 120. CrawlPass quota and the 15-minute TTL are VeraCrawl fields, not the payment expiry.
* `FACILITATOR_URL` is `https://x402-facilitator.testnet.concordium.com`. `FACILITATOR_API_KEY` lives in `.env` on `verifier-service` and is attached with `createAuthHeaders` for `/supported`, `/verify`, and `/settle`. The edge and the crawler do not receive the key, and the `402` body does not contain it.
* On startup the verifier calls `GET /supported` and copies that sponsor account into `extra.feePayer`. The hosted facilitator co-signs and pays the CCD fee. This project does not hold a sponsor private key. The facilitator HTTP timeout is at least 60 seconds because `/settle` waits for finality. The academic path does not call the facilitator.


* **FR-3.3 Academic Research Track (Web3 ID ZKP):**
* Accepts `X-ZKP-PROOF` (base64url-encoded Web3 ID presentation).
* Verifies cryptographically via `POST [https://web3id-verifier.testnet.concordium.com/v0/verify](https://web3id-verifier.testnet.concordium.com/v0/verify)` confirming the required attribute/membership statement (e.g., eligible non-sanctioned jurisdiction / academic credential) without extracting, storing, or logging any PII.
* Issues a `CrawlPass` tagged `clearanceMode: "web3id_zkp"` at `0 EURR` cost.



### 5.4 Full 7-Step Trustless Verification (`FR-4`)

Every commercial clearance call MUST pass all seven live checks against Concordium Testnet via `ConcordiumGRPCWebClient` before settling funds or minting a `CrawlPass`:

| Step | Verification Check | Failure HTTP Status & Error Code |
| --- | --- | --- |
| **1. Contract Integrity** | Confirm `CIS-8004` contract index (`<12802,0>`) and expected deployed Wasm module reference. | `500` `REGISTRY_CONTRACT_MISMATCH` |
| **2. Agent Lifecycle Status** | Read on-chain agent record and require `status === "Active"`. | `403` `AGENT_NOT_ACTIVE` |
| **3. Live NFT Ownership** | Execute live `CIS-2 balanceOf` query confirming the claimed corporate owner account currently holds `balance === 1` for the agent token ID. | `403` `OWNERSHIP_VERIFICATION_FAILED` |
| **4. Agent Card Integrity** | Fetch off-chain `agentURI`, compute raw byte SHA-256 digest, and verify exact match with on-chain `metadata_hash`. | `403` `METADATA_HASH_MISMATCH` |
| **5. Live `CIS-8` Worker Check** | Query `CIS-8` directly for `(ownerAccount, workerKeyId)`. Require active binding (`revoked === false`). Verify HTTP request signature (`X-VERACRAWL-SIG`) matches `workerKeyId`. | `403` `WORKER_KEY_REVOKED_OR_UNBOUND` |
| **6. Decoupled Royalty Routing** | Read Publisher's `CIS-8004` `agentWallet` on-chain and verify that the `@x402/concordium` payment recipient equals `agentWallet` (not the Publisher Owner governance key). | `400` `ROYALTY_WALLET_MISMATCH` |
| **7. Settlement / ZKP Finality** | Confirm `@x402/concordium` sponsored settlement transaction hash via facilitator (or Web3 ID ZKP `valid: true` response). | `402` `PAYMENT_SETTLEMENT_FAILED` / `403` `ZKP_VERIFICATION_FAILED` |

### 5.5 `CrawlPass` Lifecycle & Edge Revocation Enforcement (`FR-5`)

* **FR-5.1 Token Issuance:** Upon passing `FR-4`, `verifier-service` mints an Ed25519-signed `CrawlPass` JWT bound to `workerKeyId`, `crawlerAgentId`, `publisherDid`, `tdmPolicyHash`, `settlementTxHash`, `quotaMax: 100`, and `exp` (15 minutes).
* **FR-5.2 Sub-2ms Local Validation:** On subsequent requests, Edge Proxy verifies:
1. `CrawlPass` Ed25519 signature and expiration.
2. Remaining quota in edge KV/memory (`used < quotaMax`).
3. Per-request HTTP signature (`X-VERACRAWL-SIG` over `METHOD + PATH + TIMESTAMP + NONCE`, replay window of 60 seconds) signed by the `workerKeyId` embedded in the `CrawlPass`.
4. `workerKeyId` is NOT present in the edge revocation set.


* **FR-5.3 Revocation Sync:** Edge Proxy syncs revoked `CIS-8` keys via (a) an immediate invalidation webhook called by `revoke-worker.ts` / event watcher and (b) a background 10-second `CIS-8` polling check for active session keys—guaranteeing revoked worker keys fail even if holding an unexpired `CrawlPass`.

### 5.6 EU AI Act Article 53 & CFAA Compliance Receipts (`FR-6`)

* **FR-6.1 Per-Request Receipt Header:** Every `200 OK` response includes `X-Concordium-TDM-Receipt` (base64url JSON + detached Ed25519 signature from the Publisher's operational signing key) binding:
* Exact `url` and `contentSha256` of the response body served.
* `publisherDid` and `tdmPolicyHash` (proving explicit CFAA authorization and TDM license version).
* `crawlerAgentId`, `workerKeyId`, `clearanceMode`, and `settlementTxHash`.


* **FR-6.2 Article 53(1)(d) Exporter (`export-art53.ts`):** Reads `audit-receipts.jsonl`, verifies every receipt's publisher signature and `contentSha256`, deduplicates by domain and license hash, and outputs:
* `art53-compliance-report.json` (machine-readable audit bundle)
* `art53-compliance-summary.md` (human-readable EU AI Act Article 53(1)(d) training/RAG summary table with direct `[https://testnet.ccdexplorer.io/transaction/](https://testnet.ccdexplorer.io/transaction/)<hash>` links).



### 5.7 Crawler MCP Server (`FR-7`)

* Exposes an MCP tool named **`verified_crawl_fetch`** over stdio/HTTP SSE for Claude, Cursor, and LangChain agents:
* **Input Parameters:** `url` (string, required), `workerAlias` (`"worker-alpha" | "worker-rogue"`, default `"worker-alpha"`), `mode` (`"commercial_x402" | "academic_zkp"`, default `"commercial_x402"`).
* **Behavior:** Checks local `CrawlPass` cache for target host -> executes signed `GET` -> on `HTTP 402`, automatically negotiates `@x402/concordium` `EURR` settlement or attaches ZKP proof -> caches returned `CrawlPass` -> appends `X-Concordium-TDM-Receipt` to `audit-receipts.jsonl` -> returns cleaned page content + receipt metadata + CCDExplorer link to the LLM context.



---

## 6. Complete API & Wire Protocol Specifications

### 6.1 Public Edge Proxy Endpoints

| Method | Path | Auth Required | Purpose |
| --- | --- | --- | --- |
| `GET` | `/robots.txt` | None | Declares TDM reservation and points to `tdmrep.json`. |
| `GET` | `/.well-known/tdmrep.json` | None | W3C TDM reservation manifest. |
| `GET` | `/.well-known/tdm-policy.json` | None | Canonical TDM license text (source of `tdmPolicyHash`). |
| `GET` | `/.well-known/agent-card.json` | None | Publisher A2A/ERC-8004 Agent Card with Concordium Badge v1. |
| `GET` | `/articles/:slug` | `CrawlPass` or Clearance Header | Protected publisher content gated by `HTTP 402`. |
| `GET` | `/datasets/:id` | `CrawlPass` or Clearance Header | Protected structured JSON/CSV dataset gated by `HTTP 402`. |
| `GET` | `/console` | None | Built console from `web/`. Client routes stay under this path so they do not collide with crawler routes. |
| `GET` | `/console/snapshot` | None | Public read model for the console: publisher, workers, cached health, recent receipts. No facilitator key and no account private keys. |

### 6.2 Required Crawler Request Headers

```http
GET /articles/2026-ai-report HTTP/1.1
Host: publisher.veracrawl.local
X-VERACRAWL-AGENT-ID: 1405
X-VERACRAWL-WORKER-KEY: eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F
X-VERACRAWL-TIMESTAMP: 1765203730
X-VERACRAWL-NONCE: 9f4e2a1b-8c3d-4e5f-a6b7-c8d9e0f1a2b3
X-VERACRAWL-SIG: <hex signature over "GET\n/articles/2026-ai-report\n1765203730\n9f4e2a1b-8c3d-4e5f-a6b7-c8d9e0f1a2b3">
# Either cached session token:
X-VERACRAWL-PASS: <JWT>
# Or initial clearance header (commercial OR academic):
PAYMENT-SIGNATURE: <base64url @x402/concordium exact payload>
# OR
X-ZKP-PROOF: <base64url Web3 ID ZKP presentation>

```

### 6.3 `HTTP 402 Payment Required` Response Schema

```json
{
  "error": "payment_or_zkp_required",
  "protocol": "veracrawl/1.0",
  "publisher": {
    "did": "did:ccd:testnet:42xPublisherOwner...",
    "agentId": "1402",
    "royaltyWallet": "3k9PublisherRoyalty...",
    "tdmPolicyUrl": "https://publisher.veracrawl.local/.well-known/tdm-policy.json",
    "tdmPolicyHash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  },
  "x402": {
    "scheme": "exact",
    "network": "ccd:4221332d34e1694168c2a0c0b3fd0f27",
    "asset": "EURR",
    "amount": "20000",
    "displayAmount": "0.02 EURR",
    "payTo": "3k9PublisherRoyalty...",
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
    "challenge": "vc_chal_7f2b91e0",
    "statement": [
      {
        "type": "AttributeInSet",
        "attributeTag": "countryOfResidence",
        "set": ["DE", "FR", "NL", "DK", "SE", "GB", "US", "CA", "NG", "KE"]
      }
    ],
    "quotaRequests": 100,
    "ttlSeconds": 900
  }
}

```

### 6.4 Internal Verifier & Facilitator Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/internal/clear` | Runs the 7-step on-chain check, calls the hosted facilitator or the ZKP verifier, and mints the `CrawlPass` JWT. |
| `POST` | `/internal/revocations/sync` | Forces immediate refresh of a `workerKeyId` against on-chain `CIS-8` and updates the edge revocation list. |
| `GET` | `https://x402-facilitator.testnet.concordium.com/supported` | Outbound. Returns the sponsor account used as `extra.feePayer`. Requires `FACILITATOR_API_KEY`. |
| `POST` | `https://x402-facilitator.testnet.concordium.com/verify` | Outbound. Checks the sender-signed sponsored transfer against amount, `payTo`, and `feePayer`. |
| `POST` | `https://x402-facilitator.testnet.concordium.com/settle` | Outbound. Hosted sponsor co-signs, submits, waits for finality, and returns `txHash`. |
| `GET` | `/health` | Returns testnet gRPC status, `CIS-8004`/`CIS-8` indexes, `FACILITATOR_URL`, and the `feePayer` from the last successful `/supported`. |

### 6.5 Standardized Error Code Registry

| HTTP Status | Error Code | Trigger Condition |
| --- | --- | --- |
| `400` | `INVALID_SIGNATURE_FORMAT` | Malformed `X-VERACRAWL-SIG`, expired timestamp (greater than 60s skew), or reused nonce. |
| `402` | `PAYMENT_OR_ZKP_REQUIRED` | Missing `CrawlPass`, `PAYMENT-SIGNATURE`, and `X-ZKP-PROOF`, or `CrawlPass` quota exhausted (`100/100`). |
| `402` | `PAYMENT_SETTLEMENT_FAILED` | Facilitator rejected or failed to broadcast the `@x402/concordium` transaction. |
| `403` | `AGENT_NOT_ACTIVE` | Corporate `CIS-8004` agent status is `Revoked` or `Suspended`. |
| `403` | `OWNERSHIP_VERIFICATION_FAILED` | Live `CIS-2 balanceOf` returned `0` for the claimed owner account. |
| `403` | `METADATA_HASH_MISMATCH` | SHA-256 of fetched off-chain Agent Card does not match on-chain `metadata_hash`. |
| `403` | `WORKER_KEY_REVOKED_OR_UNBOUND` | `workerKeyId` is revoked in `CIS-8` or not bound to the corporate `CIS-8004` owner. |
| `403` | `ZKP_VERIFICATION_FAILED` | Web3 ID ZKP presentation failed verification at `web3id-verifier.testnet.concordium.com`. |

---

## 7. Data Models & Adapter Interfaces

### 7.1 `CrawlPass` JWT Claims

```json
{
  "iss": "did:ccd:testnet:42xPublisherOwner...",
  "sub": "eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
  "jti": "cp_01JEG9W4A8N2",
  "agentId": "1405",
  "ownerAccount": "3a7AICompanyOwner...",
  "clearanceMode": "x402_sponsored_eurq",
  "settlementTxHash": "8a3f9c71d2e4...",
  "tdmPolicyHash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
  "quotaMax": 100,
  "iat": 1765203730,
  "exp": 1765204630
}

```

### 7.2 `X-Concordium-TDM-Receipt` & `audit-receipts.jsonl` Record

```json
{
  "receiptId": "vc_rcpt_01JEG9X7M2K8",
  "issuedAt": "2026-12-08T14:22:10Z",
  "resource": {
    "url": "https://publisher.veracrawl.local/articles/2026-ai-report",
    "httpStatus": 200,
    "contentType": "text/html; charset=utf-8",
    "contentSha256": "sha256:4b227777d4dd1fc61c6f884f48641d02b4d121d3fd328cb08b5531fcacdabf8a"
  },
  "authorization": {
    "publisherDid": "did:ccd:testnet:42xPublisherOwner...",
    "publisherRoyaltyWallet": "3k9PublisherRoyalty...",
    "tdmPolicyHash": "sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08",
    "crawlerAgentId": "1405",
    "workerKeyId": "eip155:1:0x71C7656EC7ab88b098defB751B7401B5f6d8976F",
    "clearanceMode": "x402_sponsored_eurq",
    "settlementTxHash": "8a3f9c71d2e4...",
    "explorerUrl": "https://testnet.ccdexplorer.io/transaction/8a3f9c71d2e4..."
  },
  "publisherSignature": "ed25519:a4c8f1..."
}

```

### 7.3 Forward-Compatible Adapter Interfaces (Q1 2027 Readiness)

```typescript
// Swaps testnet x402 batch settlement onto Q1 2027 Protocol-Level Locks (PLLs)
export interface CrawlEscrowAdapter {
  mode: "x402_sponsored_batch" | "protocol_level_lock_v1";
  verifyPaymentProof(payload: string, expectedPayTo: string, minAmountAtomic: bigint): Promise<VerificationResult>;
  settleOrClaim(payload: string, sponsorAccount: string): Promise<{ txHash: string; settledAtomic: bigint }>;
}

// Swaps DNS TXT / .well-known verification onto Concordium VCDC once live
export interface DomainVerifierAdapter {
  mode: "dns_well_known" | "concordium_vcdc";
  verifyDomainBinding(domain: string, expectedDid: string, expectedAgentId: string): Promise<boolean>;
}

```

---

## 8. Security, Privacy & Threat Model

| Attack Vector | Risk | Mitigation Enforced in VeraCrawl |
| --- | --- | --- |
| **Dangling Revoked Worker Key** | Compromised scraper node continues crawling because corporate `CIS-8004` NFT is still `Active`. | Step 5 queries `CIS-8` directly on clearance; revocation webhook + 10s edge poller invalidates unexpired `CrawlPass` tokens immediately. |
| **Off-Chain Agent Card Tampering** | AI operator modifies its off-chain TDM compliance claims after minting its `CIS-8004` NFT. | Step 4 computes live SHA-256 of raw Agent Card bytes and rejects (`403`) on any single-byte mismatch against on-chain `metadata_hash`. |
| **Signature / Pass Replay** | Eavesdropper replays a captured `X-VERACRAWL-PASS` header from another server. | Every request requires a fresh `X-VERACRAWL-SIG` signed by the private key corresponding to `CrawlPass.sub` (`workerKeyId`), with a 60-second timestamp window and single-use nonce cache. |
| **Facilitator key leakage** | A leaked `FACILITATOR_API_KEY` can ask Concordium's sponsor to co-sign payments. | The key is read from `.env` inside `verifier-service` only. The edge, the crawler, and the `402` body never receive it. `/verify` still has to pass before `/settle` co-signs. |
| **Academic Researcher PII Leakage** | Publisher logs could deanonymize researchers using the free tier. | Web3 ID ZKP verifier returns a boolean validity proof only; proxy logs `clearanceMode: "web3id_zkp"` without storing IP addresses, names, or institutional emails. |
| **Custody Compromise at Edge** | Compromise of the web edge server steals publisher identity or royalty funds. | Edge server holds only a rotatable Ed25519 receipt-signing key—never the `Publisher-Owner` governance key or the `Publisher-Royalty` `agentWallet` private key. |

---

## 9. Non-Functional Requirements

* **Edge Fast-Path Latency:** Cached `CrawlPass` verification at the edge must complete in **less than 2 ms** (p95) with zero blockchain RPC calls.
* **Clearance Latency:** Initial commercial clearance includes hosted `/settle`, which waits for Concordium finality (about 10 seconds). The verifier's facilitator timeout is at least 60 seconds. Cached `CrawlPass` requests stay on the sub-2ms edge path.
* **Zero-CCD Crawler Operation:** Commercial crawler accounts must execute 100% of licensing transactions with a verified on-chain balance of **0.00 CCD**.
* **Reproducibility:** A judge running `npm install`, populating `.env`, and executing `npm run demo` must reproduce the full commercial, academic, tamper-rejection, and revocation flows cleanly.

---

## 10. Automated Verification & Judging Test Matrix

All six integration tests (`npm test`) must pass before submission:

| Test ID | Scenario | Expected Outcome | Proves Judging Pillar |
| --- | --- | --- | --- |
| **`TC-01`** | Raw `GET /articles/2026-ai-report` without credentials. | `HTTP 402` with valid `tdmPolicyHash`, `EURR` price, and ZKP challenge. | Real-world edge gating. |
| **`TC-02`** | Academic crawler submits valid Web3 ID ZKP presentation. | `HTTP 200`, `0 EURR` charged, zero PII logged, valid `X-Concordium-TDM-Receipt`. | Concordium Identity (ZKP). |
| **`TC-03`** | `worker-alpha` (0.00 CCD, funded `EURR`) completes `402` challenge and fetches 5 pages sequentially. | Page 1 settles sponsored `EURR` tx to `Publisher-Royalty` `agentWallet`; Pages 2–5 validate via `CrawlPass` in less than 2 ms; `export-art53.ts` generates valid Markdown/JSON report. | Agent Payments + Protocol 10 + EU AI Act utility. |
| **`TC-04`** | Mutate 1 byte of the AI Company's hosted Agent Card JSON and attempt clearance. | `HTTP 403` `METADATA_HASH_MISMATCH`. | Trustless 7-step verification. |
| **`TC-05`** | Run `revoke-worker.ts` on `worker-rogue`; immediately crawl with both `worker-rogue` and `worker-alpha`. | `worker-rogue` receives `HTTP 403` `WORKER_KEY_REVOKED_OR_UNBOUND`; `worker-alpha` continues receiving `HTTP 200`. | Deep `CIS-8004` + `CIS-8` fleet governance. |
| **`TC-06`** | Inspect `settlementTxHash` on Testnet CCDExplorer. | Sponsor paid ~€0.01 CCD fee; Crawler account remains `0.00 CCD`; `EURR` credited to `Publisher-Royalty` `agentWallet` (distinct from `Publisher-Owner`). | Custody separation & verifiable on-chain proof. |

---

## 11. 52-Hour Execution Plan (Dec 7, 20:32 WAT -> Dec 9, 23:59 UTC)

Build order, exit checks, and frozen wire decisions live in `plans/00-overview.md` and the four plans beside it. The blocks below are only the clock.

### Block 1: Hours 0–10 (Tonight & Early Dec 8) — [Plan 01](plans/01-skeleton-and-fleet.md)

* Workspace, wire types, accounts, worker keys, `setup-fleet.ts`, and `fleet-state.json`.

### Block 2: Hours 10–26 (Dec 8) — [Plan 02](plans/02-verifier.md) and [Plan 03](plans/03-edge.md)

* Verifier settles through the hosted facilitator. Express edge serves the `402` and the cached pass. The static `402` starts before settlement is finished.

### Block 3: Hours 26–38 (Dec 8 Night – Dec 9 Morning) — [Plan 04](plans/04-crawler-and-judging.md)

* CLI crawler, Article 53 export, and TC-01 through TC-06. MCP `verified_crawl_fetch` follows the green CLI.

### Block 4: Hours 38–49 (Dec 9 Afternoon) — Demo and submit

* Record an under-3-minute demo video covering:
1. Unauthenticated `curl` hitting `HTTP 402` (15s).
2. Academic ZKP zero-PII `200 OK` pass (25s).
3. Commercial `worker-alpha` (`0.00 CCD`) settling sponsored `EURR`, sub-2ms cached fetches, and EU AI Act Article 53 report generation (45s).
4. Live `CIS-8` revocation of `worker-rogue` (`403`) while `worker-alpha` stays live (`200`) + Agent Card tamper rejection (`403`) (45s).
5. Live CCDExplorer walkthrough showing decoupled `agentWallet` royalties and sponsored fee payment (30s).


* Finalize README, live CCDExplorer links, and 75M CCD Grant go-live note.
* Submit to Encode/Concordium at least **3 hours before Wednesday, December 9, 23:59 UTC**.

---

## 12. Post-Hackathon Mainnet & 75M CCD Grant Roadmap

1. **Q1 2027 — Mainnet Launch & Pilot Publishers (Milestone 1):** Switch configuration to Mainnet `CIS-8004` (`<10082,0>`) and `CIS-8` (`<10081,0>`), ship one-click Cloudflare Worker and WordPress plugins, and onboard 5–10 technical documentation hubs or independent news publishers. KPIs: registered mainnet crawler fleets, active publisher `agentWallet` endpoints, and live sponsored `EURR` crawl settlements.
2. **Q1–Q2 2027 — Protocol-Level Locks & VCDC Migration (Milestone 2):** Swap `CrawlEscrowAdapter` onto native Concordium **Protocol-Level Locks (PLLs)** so AI labs lock capped monthly crawl budgets per fleet with bounded worker blast radius, and swap `DomainVerifierAdapter` onto native **VCDC** domain attestations.
3. **Q2–Q3 2027 — Enterprise EU AI Act Article 53 Compliance SaaS (Milestone 3):** Launch a paid B2B compliance dashboard compiling verified `X-Concordium-TDM-Receipt` logs into regulator-ready EU AI Act Article 53(1)(c)–(d) audit dossiers anchored to Concordium mainnet timestamps ahead of December 2027 enforcement deadlines.