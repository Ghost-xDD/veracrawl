import { createHash, randomBytes } from "node:crypto"
import { once } from "node:events"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import type { IncomingMessage } from "node:http"
import { createServer, type Server } from "node:http"
import { tmpdir } from "node:os"
import path from "node:path"
import assert from "node:assert/strict"
import test from "node:test"
import { AccountAddress } from "@concordium/web-sdk"
import { secp256k1 } from "@noble/curves/secp256k1.js"
import { exportJWK, generateKeyPair } from "jose"
import type { Express } from "express"
import { personalSign } from "../fleet/workers"
import { requestSignaturePayload } from "../protocol/format"
import { decodeReceiptHeader, parseChallenge, parsePolicy, parseSnapshot } from "../protocol/parse"
import { workerSignatureValid } from "../shared/worker"
import { openPassKeys } from "../verifier/keys"
import { signPass } from "../verifier/pass"
import { buildReceipt } from "../verifier/receipt"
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
    assert.equal(article.headers.get("access-control-allow-origin"), "*")
    assert.match(article.headers.get("access-control-expose-headers") ?? "", /X-Concordium-TDM-Receipt/)
    const preflight = await fetch(`${url}/console/snapshot`, { method: "OPTIONS" })
    assert.equal(preflight.status, 204)
    assert.equal(preflight.headers.get("access-control-allow-origin"), "*")
    const challenge = parseChallenge(body)
    assert.equal(challenge.publisher.tdmPolicyHash, policyHash)
    assert.equal(challenge.x402.scheme, "exact")
    assert.equal(challenge.x402.asset, "EURQ")
    assert.equal(challenge.x402.amount, "20000")
    assert.equal(challenge.x402.displayAmount, "0.02 EURQ")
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

    const reactivated = await fetch(`${url}/internal/revocations`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ workerKeyId: rogue, status: "active" }),
    })
    assert.equal(reactivated.status, 200)
    const afterRestore = parseSnapshot(await (await fetch(`${url}/console/snapshot`)).json())
    assert.equal(afterRestore.workers.find((worker) => worker.alias === "worker-rogue")?.status, "active")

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

test("worker signatures cover the method, path, timestamp, and nonce", () => {
  const privateKey = secp256k1.utils.randomSecretKey()
  const publicKeyHex = Buffer.from(secp256k1.getPublicKey(privateKey, false)).toString("hex")
  const workerKeyId = `eip155:1:secp256k1-uncompressed:${publicKeyHex}`
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = "nonce-once-1"
  const pathname = "/articles/2026-ai-report"
  const signature = personalSign(
    Buffer.from(privateKey).toString("hex"),
    Buffer.from(requestSignaturePayload("GET", pathname, timestamp, nonce)),
  )
  assert.equal(workerSignatureValid(workerKeyId, "GET", pathname, timestamp, nonce, signature), true)
  assert.equal(workerSignatureValid(workerKeyId, "GET", "/articles/citation-rules", timestamp, nonce, signature), false)
})

function readIncoming(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer) => chunks.push(chunk))
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")))
    req.on("error", reject)
  })
}

function workerHeaders(privateKey: Uint8Array, workerKeyId: string, pathname: string, agentId: string) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = randomBytes(8).toString("hex")
  const signature = personalSign(
    Buffer.from(privateKey).toString("hex"),
    Buffer.from(requestSignaturePayload("GET", pathname, timestamp, nonce)),
  )
  return {
    "x-veracrawl-agent-id": agentId,
    "x-veracrawl-worker-key": workerKeyId,
    "x-veracrawl-timestamp": timestamp,
    "x-veracrawl-nonce": nonce,
    "x-veracrawl-sig": signature,
  }
}

test("a verifier rejection does not serve the article", async () => {
  let hits = 0
  const verifier = createServer((req, res) => {
    hits += 1
    req.resume()
    res.writeHead(403, { "content-type": "application/json" })
    res.end(JSON.stringify({ error: "METADATA_HASH_MISMATCH", message: "Card hash does not match." }))
  })
  verifier.listen(0, "127.0.0.1")
  await once(verifier, "listening")
  const address = verifier.address()
  if (!address || typeof address === "string") throw new Error("Verifier test server has no port.")
  try {
    const app = createApp(quietSettings({ verifierUrl: `http://127.0.0.1:${address.port}` }), {
      distDir: path.join(tmpdir(), "veracrawl-no-console"),
    })
    await withServer(app, async (url) => {
      const refused = await fetch(`${url}/articles/2026-ai-report`, { headers: { "payment-signature": "not-a-real-payment" } })
      const body = await refused.json() as { error: string }
      assert.equal(refused.status, 403)
      assert.equal(body.error, "METADATA_HASH_MISMATCH")
      assert.equal(JSON.stringify(body).includes("<article>"), false)
      assert.equal(hits, 1)
    })
  } finally {
    verifier.close()
    await once(verifier, "close")
  }
})

test("a cleared pass serves the body and the next request stays on the edge", async () => {
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true })
  const publicJwk = await exportJWK(publicKey)
  const privateJwk = await exportJWK(privateKey)
  const keys = await openPassKeys(publicJwk, privateJwk)
  const signingKey = secp256k1.utils.randomSecretKey()
  const publicKeyHex = Buffer.from(secp256k1.getPublicKey(signingKey, false)).toString("hex")
  const workerKeyId = `eip155:1:secp256k1-uncompressed:${publicKeyHex}`
  const dir = mkdtempSync(path.join(tmpdir(), "veracrawl-pass-"))
  const settings = quietSettings({
    passPublicJwk: publicJwk,
    passPrivateJwk: privateJwk,
    receiptsPath: path.join(dir, "audit.jsonl"),
    receipts: [],
  })
  const settlementTxHash = "ab".repeat(32)
  let hits = 0
  const verifier = createServer((req, res) => {
    void (async () => {
      hits += 1
      const parsed = JSON.parse(await readIncoming(req)) as {
        url: string
        contentSha256: string
        contentType: string
        policyHash: string
        headers: Record<string, string>
      }
      const signed = await signPass(keys, {
        publisherDid: settings.publisher.did,
        workerKeyId,
        agentId: settings.company.agentId,
        ownerAccount: settings.company.ownerAccount,
        clearanceMode: "x402_sponsored_eurq",
        settlementTxHash,
        tdmPolicyHash: parsed.policyHash,
        quotaMax: 100,
        ttlSeconds: 900,
      })
      const receipt = buildReceipt(keys.seed, {
        url: parsed.url,
        contentType: parsed.contentType,
        contentSha256: parsed.contentSha256,
        publisherDid: settings.publisher.did,
        publisherRoyaltyWallet: settings.publisher.royaltyWallet,
        tdmPolicyHash: parsed.policyHash,
        crawlerAgentId: settings.company.agentId,
        workerKeyId,
        clearanceMode: "x402_sponsored_eurq",
        settlementTxHash,
      })
      res.writeHead(200, { "content-type": "application/json" })
      res.end(JSON.stringify({ pass: signed.token, receipt }))
    })().catch(() => {
      res.writeHead(500, { "content-type": "application/json" })
      res.end(JSON.stringify({ error: "VERIFIER_UNAVAILABLE", message: "Test verifier failed." }))
    })
  })
  verifier.listen(0, "127.0.0.1")
  await once(verifier, "listening")
  const address = verifier.address()
  if (!address || typeof address === "string") throw new Error("Verifier test server has no port.")
  settings.verifierUrl = `http://127.0.0.1:${address.port}`
  try {
    const app = createApp(settings, { distDir: path.join(tmpdir(), "veracrawl-no-console") })
    await withServer(app, async (url) => {
      const pathname = "/articles/2026-ai-report"
      const cleared = await fetch(`${url}${pathname}`, {
        headers: { ...workerHeaders(signingKey, workerKeyId, pathname, settings.company.agentId), "payment-signature": "test-payment" },
      })
      const article = Buffer.from(await cleared.arrayBuffer())
      assert.equal(cleared.status, 200)
      assert.deepEqual(article, readFileSync(path.join(contentDir, "articles", "2026-ai-report.html")))
      const pass = cleared.headers.get("x-veracrawl-pass")
      const receipt = decodeReceiptHeader(cleared.headers.get("x-concordium-tdm-receipt"))
      assert.ok(pass)
      assert.equal(receipt?.authorization.settlementTxHash, settlementTxHash)
      assert.equal(hits, 1)

      const again = workerHeaders(signingKey, workerKeyId, pathname, settings.company.agentId)
      const cached = await fetch(`${url}${pathname}`, { headers: { ...again, "x-veracrawl-pass": pass } })
      assert.equal(cached.status, 200)
      assert.deepEqual(Buffer.from(await cached.arrayBuffer()), article)
      const checkMs = Number(cached.headers.get("x-veracrawl-check-ms"))
      assert.equal(Number.isFinite(checkMs), true)
      assert.ok(checkMs < 2, `local check took ${checkMs}ms`)
      assert.equal(hits, 1)

      const replay = await fetch(`${url}${pathname}`, { headers: { ...again, "x-veracrawl-pass": pass } })
      assert.equal(replay.status, 400)
      assert.equal((await replay.json() as { error: string }).error, "INVALID_SIGNATURE_FORMAT")
      assert.equal(hits, 1)
    })
  } finally {
    verifier.close()
    await once(verifier, "close")
    rmSync(dir, { recursive: true, force: true })
  }
})

test("Concordium wallet challenge-response authenticates the publisher owner and gates /console/snapshot when required", async () => {
  const ownerAddress = AccountAddress.fromBuffer(new Uint8Array(32).fill(1).buffer).address
  const strangerAddress = AccountAddress.fromBuffer(new Uint8Array(32).fill(2).buffer).address
  const settings = loadSettings({ receipts: [], domainMode: "dns_well_known" })
  settings.publisher.ownerAccount = ownerAddress

  const app = createApp(settings, {
    distDir: path.join(tmpdir(), "veracrawl-no-console"),
    requirePublisherAuth: true,
    auth: {
      sessionSecret: "test-session-secret-for-concordium-auth",
      verifySignature: async ({ address, signature }) => {
        const sig = signature as { valid?: boolean } | undefined
        return address === ownerAddress && sig?.valid === true
      },
    },
  })

  await withServer(app, async (url) => {
    const unauthSnapshot = await fetch(`${url}/console/snapshot`)
    assert.equal(unauthSnapshot.status, 401)

    const unauthSession = await fetch(`${url}/auth/session`)
    assert.equal(unauthSession.status, 401)

    const badAddr = await fetch(`${url}/auth/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: "not-a-concordium-address" }),
    })
    assert.equal(badAddr.status, 400)

    const forbidden = await fetch(`${url}/auth/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: strangerAddress }),
    })
    assert.equal(forbidden.status, 403)

    const challengeRes = await fetch(`${url}/auth/challenge`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: ownerAddress }),
    })
    assert.equal(challengeRes.status, 200)
    const challenge = (await challengeRes.json()) as { nonce: string; message: string; expiresAt: string }
    assert.ok(challenge.nonce)
    assert.match(challenge.message, new RegExp(ownerAddress))

    const badSig = await fetch(`${url}/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: ownerAddress, nonce: challenge.nonce, signature: { valid: false } }),
    })
    assert.equal(badSig.status, 401)

    // Nonce is single-use, so replaying it after a failed attempt must fail.
    const replay = await fetch(`${url}/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: ownerAddress, nonce: challenge.nonce, signature: { valid: true } }),
    })
    assert.equal(replay.status, 401)

    const freshChallenge = (await (
      await fetch(`${url}/auth/challenge`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address: ownerAddress }),
      })
    ).json()) as { nonce: string }

    const verifiedRes = await fetch(`${url}/auth/verify`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: ownerAddress, nonce: freshChallenge.nonce, signature: { valid: true } }),
    })
    assert.equal(verifiedRes.status, 200)
    const verified = (await verifiedRes.json()) as { token: string; session: { address: string; role: string } }
    assert.equal(verified.session.address, ownerAddress)
    assert.equal(verified.session.role, "publisher")

    const sessionRes = await fetch(`${url}/auth/session`, {
      headers: { authorization: `Bearer ${verified.token}` },
    })
    assert.equal(sessionRes.status, 200)
    assert.equal(((await sessionRes.json()) as { address: string }).address, ownerAddress)

    const authSnapshot = await fetch(`${url}/console/snapshot`, {
      headers: { authorization: `Bearer ${verified.token}` },
    })
    assert.equal(authSnapshot.status, 200)
    assert.equal(parseSnapshot(await authSnapshot.json()).publisher.ownerAccount, ownerAddress)
  })
})
