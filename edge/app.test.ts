import { createHash } from "node:crypto"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import assert from "node:assert/strict"
import test from "node:test"
import type { Express } from "express"
import { parseChallenge, parsePolicy, parseSnapshot } from "../protocol/parse"
import { createApp } from "./app"
import { contentDir, FACILITATOR_URL, loadSettings, type EdgeSettings } from "./config"
import { createDomainVerifier } from "./domain"

const missingFleet = path.join(tmpdir(), "veracrawl-missing-fleet-state.json")

function quietSettings(patch: Partial<EdgeSettings> = {}): EdgeSettings {
  return {
    ...loadSettings({ fleetStatePath: missingFleet, receipts: [], feePayer: null, verifierUrl: null }),
    ...patch,
  }
}

async function withServer(app: Express, run: (url: string) => Promise<void>) {
  const server: Server = createServer(app)
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("Test server has no port.")
  try {
    await run(`http://127.0.0.1:${address.port}`)
  } finally {
    server.close()
    await once(server, "close")
  }
}

test("TC-01 returns 402 bound to the served policy bytes", async () => {
  const app = createApp(quietSettings(), { distDir: path.join(tmpdir(), "veracrawl-no-console") })
  await withServer(app, async (url) => {
    const policyResponse = await fetch(`${url}/.well-known/tdm-policy.json`)
    const policyBytes = Buffer.from(await policyResponse.arrayBuffer())
    const fileBytes = readFileSync(path.join(contentDir, "tdm-policy.json"))
    assert.equal(policyResponse.status, 200)
    assert.deepEqual(policyBytes, fileBytes)
    const policyHash = `sha256:${createHash("sha256").update(policyBytes).digest("hex")}`
    parsePolicy(JSON.parse(policyBytes.toString("utf8")))

    const article = await fetch(`${url}/articles/2026-ai-report`, {
      headers: { accept: "text/html", "user-agent": "Mozilla/5.0" },
    })
    const body: unknown = await article.json()
    assert.equal(article.status, 402)
    const challenge = parseChallenge(body)
    assert.equal(challenge.publisher.tdmPolicyHash, policyHash)
    assert.equal(challenge.x402.scheme, "exact")
    assert.equal(challenge.x402.asset, "EURR")
    assert.equal(challenge.x402.amount, "20000")
    assert.equal(challenge.x402.displayAmount, "0.02 EURR")
    assert.equal(challenge.x402.network, "ccd:4221332d34e1694168c2a0c0b3fd0f27")
    assert.equal(challenge.pass.quotaRequests, 100)
    assert.equal(challenge.pass.ttlSeconds, 900)
    assert.equal(challenge.x402.maxTimeoutSeconds, 120)
    assert.ok(challenge.zkp.challenge.startsWith("vc_chal_"))
    assert.equal(challenge.zkp.statement[0]?.type, "AttributeInSet")
    assert.equal(JSON.stringify(body).includes("<article>"), false)
    assert.equal(JSON.stringify(body).includes("super-secret-facilitator-key"), false)
  })
})

test("discovery files are public and the agent card bytes are unchanged", async () => {
  const app = createApp(quietSettings(), { distDir: path.join(tmpdir(), "veracrawl-no-console") })
  await withServer(app, async (url) => {
    const robots = await fetch(`${url}/robots.txt`)
    const llms = await fetch(`${url}/llms.txt`)
    assert.equal(robots.status, 200)
    assert.equal(await robots.text(), await llms.text())
    assert.match(await (await fetch(`${url}/llms.txt`)).text(), /X-TDM-Policy: \/\.well-known\/tdmrep\.json/)

    const reservation = await fetch(`${url}/.well-known/tdmrep.json`)
    const reservationBody = await reservation.json() as { "tdm-reservation": number; "tdm-policy": string }
    assert.equal(reservation.status, 200)
    assert.equal(reservationBody["tdm-reservation"], 1)
    assert.equal(reservationBody["tdm-policy"], `${url}/.well-known/tdm-policy.json`)

    const cardResponse = await fetch(`${url}/.well-known/agent-card.json`)
    const cardBytes = Buffer.from(await cardResponse.arrayBuffer())
    assert.equal(cardResponse.status, 200)
    assert.deepEqual(cardBytes, readFileSync(path.join(contentDir, "publisher-agent-card.json")))

    const company = await fetch(`${url}/.well-known/company-agent-card.json`)
    assert.deepEqual(Buffer.from(await company.arrayBuffer()), readFileSync(path.join(contentDir, "company-agent-card.json")))
  })
})

test("unknown protected paths 404 and clearance headers fail closed", async () => {
  const previous = process.env.FACILITATOR_API_KEY
  process.env.FACILITATOR_API_KEY = "super-secret-facilitator-key"
  try {
    const app = createApp(quietSettings(), { distDir: path.join(tmpdir(), "veracrawl-no-console") })
    await withServer(app, async (url) => {
      const missing = await fetch(`${url}/articles/missing`)
      assert.equal(missing.status, 404)
      assert.deepEqual(await missing.json(), { error: "NOT_FOUND", message: "No fixture for this path." })

      const docs = await fetch(`${url}/docs/overview`)
      assert.equal(docs.status, 404)

      const dataset = await fetch(`${url}/datasets/concordance`)
      assert.equal(dataset.status, 402)
      assert.equal(parseChallenge(await dataset.json()).x402.amount, "20000")

      const clearanceHeaders: Record<string, string>[] = [
        { "payment-signature": "not-a-real-payment" },
        { "x-zkp-proof": "not-a-real-proof" },
        { "x-veracrawl-pass": "not-a-real-pass" },
      ]
      for (const headers of clearanceHeaders) {
        const refused = await fetch(`${url}/articles/2026-ai-report`, { headers })
        const refusedBody = await refused.json() as { error: string; message: string }
        assert.equal(refused.status, 503)
        assert.equal(refusedBody.error, "VERIFIER_UNAVAILABLE")
        assert.equal(JSON.stringify(refusedBody).includes("super-secret-facilitator-key"), false)
        assert.equal(JSON.stringify(refusedBody).includes("<article>"), false)
      }

      const snapshotResponse = await fetch(`${url}/console/snapshot`)
      const snapshot = parseSnapshot(await snapshotResponse.json())
      assert.equal(snapshot.source, "edge")
      assert.equal(snapshot.workers.length, 0)
      assert.equal(snapshot.receipts.length, 0)
      assert.equal(snapshot.publisher.domainVerified, false)
      assert.equal(snapshot.health.grpc, "unknown")
      assert.equal(snapshot.health.facilitatorUrl, process.env.FACILITATOR_URL || FACILITATOR_URL)
      assert.equal(snapshot.health.feePayer, null)
      assert.equal(JSON.stringify(snapshot).includes("super-secret-facilitator-key"), false)

      const consolePage = await fetch(`${url}/console`)
      assert.equal(consolePage.status, 404)
      assert.match(await consolePage.text(), /npm run build/)
    })
  } finally {
    if (previous === undefined) delete process.env.FACILITATOR_API_KEY
    else process.env.FACILITATOR_API_KEY = previous
  }
})

test("a loopback revocation marks only that worker", async () => {
  const alpha = "eip155:1:secp256k1-uncompressed:04alpha"
  const rogue = "eip155:1:secp256k1-uncompressed:04rogue"
  const app = createApp(quietSettings({
    workers: [
      { alias: "worker-alpha", workerKeyId: alpha, status: "active" },
      { alias: "worker-rogue", workerKeyId: rogue, status: "active" },
    ],
  }), { distDir: path.join(tmpdir(), "veracrawl-no-console") })
  await withServer(app, async (url) => {
    const revoked = await fetch(`${url}/internal/revocations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workerKeyId: rogue }),
    })
    assert.equal(revoked.status, 200)
    const snapshot = parseSnapshot(await (await fetch(`${url}/console/snapshot`)).json())
    assert.equal(snapshot.workers.find((worker) => worker.alias === "worker-rogue")?.status, "revoked")
    assert.equal(snapshot.workers.find((worker) => worker.alias === "worker-alpha")?.status, "active")

    const unknown = await fetch(`${url}/internal/revocations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workerKeyId: "missing" }),
    })
    assert.equal(unknown.status, 404)
  })
})

test("fleet state must match the publisher card", () => {
  assert.throws(() => createDomainVerifier("concordium_vcdc"), /not in the testnet MVP/)
  assert.throws(
    () => loadSettings({ fleetStatePath: missingFleet, receipts: [], domainMode: "concordium_vcdc" }),
    /not in the testnet MVP/,
  )

  const dir = mkdtempSync(path.join(tmpdir(), "veracrawl-fleet-"))
  try {
    const fleetPath = path.join(dir, "fleet-state.json")
    writeFileSync(fleetPath, JSON.stringify({
      publisher: { did: "did:ccd:testnet:other", agentId: "999" },
    }))
    assert.throws(() => loadSettings({ fleetStatePath: fleetPath, receipts: [] }), /do not match/)

    const publisherCard = JSON.parse(readFileSync(path.join(contentDir, "publisher-agent-card.json"), "utf8")) as { did?: string; agentId?: string }
    writeFileSync(fleetPath, JSON.stringify({
      publisher: {
        did: publisherCard.did,
        agentId: publisherCard.agentId,
        royaltyWallet: "royalty-from-fleet",
      },
      feePayer: "sponsor-from-fleet",
      workers: [{ alias: "worker-alpha", workerKeyId: "eip155:1:secp256k1-uncompressed:04alpha", status: "active" }],
    }))
    const matched = loadSettings({ fleetStatePath: fleetPath, receipts: [] })
    assert.equal(matched.publisher.domainVerified, true)
    assert.equal(matched.publisher.royaltyWallet, "royalty-from-fleet")
    assert.equal(matched.feePayer, "sponsor-from-fleet")
    assert.equal(matched.workers.length, 1)

    const receiptsPath = path.join(dir, "audit-receipts.jsonl")
    writeFileSync(receiptsPath, [
      "not json",
      JSON.stringify({
        receiptId: "vc_rcpt_test",
        issuedAt: "2026-12-07T20:00:00Z",
        authorization: { clearanceMode: "x402_sponsored_eurq" },
      }),
      "",
    ].join("\n"))
    const withReceipts = loadSettings({ fleetStatePath: missingFleet, receiptsPath, feePayer: null })
    assert.equal(withReceipts.receipts.length, 1)
    assert.equal(withReceipts.receipts[0]?.receiptId, "vc_rcpt_test")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
