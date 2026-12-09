import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import path from "node:path"
import test from "node:test"
import { TransactionHash } from "@concordium/web-sdk"
import { accountEurqBalance, verifiedCrawlFetch } from "../crawler/client.js"
import { createClient } from "../fleet/chain.js"
import { fleetStatePath, loadProjectEnv, repoRoot, requireEnv } from "../fleet/env.js"
import { revokeWorker } from "../fleet/worker-ops.js"
import { DEMO_RESOURCES, parseChallenge, resourcePath, WireError } from "../protocol/index.js"
import { runTamperCheck } from "../scripts/tamper-card.js"

loadProjectEnv()

const edgeOrigin = (process.env.EDGE_URL || "http://127.0.0.1:8787").replace(/\/$/, "")
const verifierOrigin = (process.env.VERIFIER_URL || "http://127.0.0.1:8788").replace(/\/$/, "")

let tc03TxHash: string | null = null
let tc03FeePayer: string | null = null
let beforeRoyaltyEurq: bigint | null = null
let royaltyWallet: string | null = null

async function ensureRunning() {
  const [verifierRes, edgeRes] = await Promise.all([
    fetch(`${verifierOrigin}/health`, { signal: AbortSignal.timeout(5_000) }),
    fetch(`${edgeOrigin}/console/snapshot`, { signal: AbortSignal.timeout(5_000) }),
  ])
  assert.equal(verifierRes.ok, true, "Verifier must be running on VERIFIER_URL.")
  assert.equal(edgeRes.ok, true, "Edge must be running on EDGE_URL.")
}

test("TC-01 unauthenticated GET returns 402 with EURQ terms and ZKP challenge", async () => {
  await ensureRunning()
  const target = `${edgeOrigin}${resourcePath(DEMO_RESOURCES[0]!)}`
  const res = await fetch(target, { signal: AbortSignal.timeout(10_000) })
  const text = await res.text()
  assert.equal(res.status, 402)
  assert.equal(text.includes("<article>"), false)
  const challenge = parseChallenge(JSON.parse(text))
  assert.equal(challenge.x402.asset, "EURQ")
  assert.equal(challenge.x402.amount, "20000")
  assert.ok(challenge.publisher.tdmPolicyHash.startsWith("sha256:"))
  assert.ok(challenge.x402.extra.feePayer.length >= 40)
  assert.ok(challenge.zkp.challenge.startsWith("vc_chal_"))
  tc03FeePayer = challenge.x402.extra.feePayer
  royaltyWallet = challenge.x402.payTo
})

test("TC-02 academic ZKP clears with 0 EURQ or fails closed when ZKP_PROOF is empty", async () => {
  await ensureRunning()
  const proof = process.env.ZKP_PROOF?.trim() ?? ""
  if (!proof) {
    console.error("TC-02: ZKP_PROOF is empty in .env. Failing closed as required.")
    assert.fail("ZKP_PROOF is empty; TC-02 fails closed.")
  }
  const result = await verifiedCrawlFetch({
    url: `${edgeOrigin}${resourcePath(DEMO_RESOURCES[0]!)}`,
    workerAlias: "worker-alpha",
    mode: "academic_zkp",
    fresh: true,
  })
  assert.equal(result.status, 200)
  assert.equal(result.clearanceMode, "web3id_zkp")
  assert.equal(result.receipt.authorization.settlementTxHash, null)
  assert.equal(result.receipt.authorization.explorerUrl, null)
})

test("TC-03 worker-alpha settles once, caches <2ms for pages 2-5, and exports Article 53 dossier", async () => {
  await ensureRunning()
  const client = createClient()
  const fleet = JSON.parse(readFileSync(process.env.FLEET_STATE?.trim() || fleetStatePath, "utf8")) as {
    publisher: { royaltyWallet: string }
  }
  royaltyWallet = fleet.publisher.royaltyWallet
  beforeRoyaltyEurq = (await accountEurqBalance(client, royaltyWallet)).eurqAtomic

  const results = []
  for (let index = 0; index < DEMO_RESOURCES.length; index += 1) {
    const res = await verifiedCrawlFetch({
      url: `${edgeOrigin}${resourcePath(DEMO_RESOURCES[index]!)}`,
      workerAlias: "worker-alpha",
      mode: "commercial_x402",
      fresh: index === 0,
    })
    results.push(res)
  }

  const first = results[0]!
  assert.equal(first.status, 200)
  assert.equal(first.cachedPassUsed, false)
  assert.ok(first.receipt.authorization.settlementTxHash)
  tc03TxHash = first.receipt.authorization.settlementTxHash

  for (const cached of results.slice(1)) {
    assert.equal(cached.status, 200)
    assert.equal(cached.cachedPassUsed, true)
    assert.ok(cached.checkMs !== null && cached.checkMs < 2, `Expected <2ms edge check, got ${cached.checkMs}ms`)
  }

  const tsxBin = path.join(repoRoot, "node_modules", ".bin", "tsx")
  execFileSync(tsxBin, ["crawler/export-art53.ts"], { cwd: repoRoot, stdio: "inherit" })
  const summary = readFileSync(path.join(repoRoot, "art53-compliance-summary.md"), "utf8")
  for (const resource of DEMO_RESOURCES) {
    assert.ok(summary.includes(resourcePath(resource)), `Summary missing ${resourcePath(resource)}`)
  }
  assert.ok(summary.includes(`https://ccdexplorer.io/testnet/transaction/${tc03TxHash}`))
})

test("TC-04 mutating one byte in company-agent-card.json triggers 403 METADATA_HASH_MISMATCH", async () => {
  await ensureRunning()
  const rejected = await runTamperCheck(edgeOrigin)
  assert.equal(rejected.status, 403)
  assert.equal(rejected.code, "METADATA_HASH_MISMATCH")
})

test("TC-06 on-chain gRPC verification confirms 0 CCD crawler, sponsor fee, and royalty EURQ credit", async () => {
  await ensureRunning()
  assert.ok(tc03TxHash, "TC-03 settlement tx hash is required for TC-06.")
  assert.ok(royaltyWallet, "Royalty wallet is required for TC-06.")
  assert.ok(beforeRoyaltyEurq !== null, "Before royalty balance is required for TC-06.")

  const client = createClient()
  const crawlerAddress = requireEnv("CRAWLER_PAYMENT_ADDRESS")
  const crawlerBalance = await accountEurqBalance(client, crawlerAddress)
  const afterRoyalty = await accountEurqBalance(client, royaltyWallet)
  assert.equal(crawlerBalance.ccdMicro, 0n, "Crawler CCD balance must remain 0.")
  assert.equal(afterRoyalty.eurqAtomic - beforeRoyaltyEurq, 20000n, "Royalty wallet EURQ must increase by 20000.")

  const itemStatus = await client.getBlockItemStatus(TransactionHash.fromHexString(tc03TxHash))
  assert.equal(itemStatus.status, "finalized")
  if (itemStatus.status !== "finalized") return
  const summary = itemStatus.outcome.summary as {
    cost?: bigint
    sender?: { address?: string }
    sponsor?: { sponsor?: { address?: string }; cost?: { microCcdAmount?: bigint } }
  }
  assert.equal(summary.cost, 0n, "Crawler sender must pay 0 CCD fee.")
  if (tc03FeePayer) {
    assert.equal(summary.sponsor?.sponsor?.address, tc03FeePayer)
  }
  assert.ok((summary.sponsor?.cost?.microCcdAmount ?? 0n) > 0n, "Facilitator sponsor must pay the CCD fee.")
})

test("TC-05 revoking worker-rogue returns 403 while worker-alpha continues receiving 200", async () => {
  await ensureRunning()
  const revoked = await revokeWorker("worker-rogue")
  assert.equal(revoked.edgeNotified, true)

  await assert.rejects(
    () => verifiedCrawlFetch({
      url: `${edgeOrigin}${resourcePath(DEMO_RESOURCES[0]!)}`,
      workerAlias: "worker-rogue",
      mode: "commercial_x402",
      fresh: true,
    }),
    (error: unknown) => error instanceof WireError && error.status === 403 && error.code === "WORKER_KEY_REVOKED_OR_UNBOUND",
  )

  const alpha = await verifiedCrawlFetch({
    url: `${edgeOrigin}${resourcePath(DEMO_RESOURCES[1]!)}`,
    workerAlias: "worker-alpha",
    mode: "commercial_x402",
  })
  assert.equal(alpha.status, 200)
  console.log("TC-05 complete: worker-rogue spent its CIS-8 binding. Run `npm run rebind:rogue` before another test run or demo take.")
})
