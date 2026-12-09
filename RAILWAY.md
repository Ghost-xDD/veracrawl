# Railway + Vercel Deployment Architecture

Optimal production split: **2 stateful/compute backend services on Railway** + **pure static frontends on Vercel**.

---

## Topology & Custody Boundaries

| Platform | Service / Project | Public? | Build / Start | Secrets Held |
| --- | --- | --- | --- | --- |
| **Railway** | **`verifier`** | **Private only** (`.railway.internal`) | Start: `npm run verifier` | `FACILITATOR_API_KEY`, `PASS_SIGNING_JWK`, `FLEET_STATE_JSON` |
| **Railway** | **`edge`** | **Public HTTPS** (`https://<edge>.up.railway.app`) | Start: `npm run edge` | `PASS_SIGNING_JWK`, `FLEET_STATE_JSON` *(zero wallet or facilitator keys)* |
| **Vercel** | **`veracrawl`** (root `vercel.json`) | **Public CDN** (`https://veracrawl.vercel.app`) | Build: `npm run build:vercel` (`dist/vercel`) | **None** (`VITE_EDGE_URL` public origin only) |
| **Vercel** *(optional 2nd domain)* | **`meridian-dispatch`** | **Public CDN** (`https://meridian-dispatch.vercel.app`) | Build: `npm run build:meridian` (`dist/meridian`) | **None** (`VITE_EDGE_URL` public origin only; zero gated files deployed) |
| **Your Laptop** | **Claude / Cursor MCP** (`crawler/mcp.ts`) | Local only | `EDGE_URL=https://<edge>.up.railway.app` | `WALLET_SEED` (`0.00 CCD` crawler), `fleet-keys.json` |

> Note: The single `veracrawl` Vercel deployment already serves `/` (VeraCrawl Landing), `/console` (Live React Publisher Console), **and** `/meridian` (Meridian Dispatch front page with article links pointing to Railway `edge`). Add the second Vercel project only if you want a standalone `meridian-*.vercel.app` domain in the browser bar.

---

## Step 1 — Export Shared Config Locally

Run on your laptop (do **not** commit the output):

```bash
# 1. Single-line PASS_SIGNING_JWK
node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync("verifier-key.json","utf8"))))'

# 2. Single-line FLEET_STATE_JSON
node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync("fleet-state.json","utf8"))))'
```

---

## Step 2 — Deploy the 2 Backend Services on Railway

Create **one Railway project** connected to this GitHub repo with **two services**:

### Service A: `verifier` (Keep Private — Do NOT Generate a Public Domain)
- **Start Command:** `npm run verifier`
- **Variables:**
  - `PORT=8788`
  - `HOST=::`
  - `FACILITATOR_URL=https://x402-facilitator.testnet.concordium.com`
  - `FACILITATOR_API_KEY=<your facilitator API key>`
  - `PASS_SIGNING_JWK=<output #1 from Step 1>`
  - `FLEET_STATE_JSON=<output #2 from Step 1>`

### Service B: `edge` (Generate Public HTTPS Domain)
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm run edge`
- **Variables:**
  - `PORT=8787`
  - `HOST=::`
  - `VERIFIER_URL=http://${{verifier.RAILWAY_PRIVATE_DOMAIN}}:8788`
  - `FACILITATOR_URL=https://x402-facilitator.testnet.concordium.com`
  - `PASS_SIGNING_JWK=${{verifier.PASS_SIGNING_JWK}}`
  - `FLEET_STATE_JSON=${{verifier.FLEET_STATE_JSON}}`
  - `CORS_ORIGIN=*` *(or your Vercel domain)*

Copy the generated public domain (for example `https://veracrawl-edge-production.up.railway.app`).

---

## Step 3 — Re-Pin On-Chain Agent Cards to Railway `edge`

Because `CIS-8004` verifies the exact SHA-256 bytes of `company-agent-card.json`, update both cards to the public Railway `edge` origin and submit `set_agent_uri` for agents `2024` and `2025`:

```bash
EDGE_ORIGIN=https://<your-railway-edge-domain> npm run fleet:setup
git add edge/content/company-agent-card.json edge/content/publisher-agent-card.json
git commit -m "Pin agent cards to public Railway edge origin"
git push
```

---

## Step 4 — Deploy Frontend(s) on Vercel

### Main Vercel Project (`veracrawl`)
Import the GitHub repo in Vercel. [vercel.json](vercel.json) configures everything automatically (`buildCommand: "npm run build:vercel"`, `outputDirectory: "dist/vercel"`).
- **Environment Variable:**
  - `VITE_EDGE_URL=https://<your-railway-edge-domain>`
- **Routes served:**
  - `/` → VeraCrawl Landing Page
  - `/console` (and `/console/*`) → Live Publisher Console (auto-polls `/console/snapshot` every 4s)
  - `/meridian` → Meridian Dispatch front page (links point straight to Railway `edge`; zero gated files in static bundle)

### Optional Dedicated Meridian Vercel Project (`meridian-dispatch`)
If you want a separate `meridian-dispatch.vercel.app` URL in the browser bar:
- Import the same repo in Vercel
- Override **Build Command** → `npm run build:meridian`
- Override **Output Directory** → `dist/meridian`
- **Environment Variable:** `VITE_EDGE_URL=https://<your-railway-edge-domain>`

---

## Step 5 — Point Local Claude Desktop MCP at Railway `edge`

In `~/Library/Application Support/Claude/claude_desktop_config.json` (or `.env`), set `EDGE_URL=https://<your-railway-edge-domain>`:

```json
{
  "mcpServers": {
    "veracrawl": {
      "command": "/Users/ghostxd/.nvm/versions/node/v20.19.3/bin/node",
      "args": [
        "/Users/ghostxd/Desktop/veracrawl/node_modules/tsx/dist/cli.mjs",
        "/Users/ghostxd/Desktop/veracrawl/crawler/mcp.ts"
      ],
      "env": {
        "EDGE_URL": "https://<your-railway-edge-domain>"
      }
    }
  }
}
```
