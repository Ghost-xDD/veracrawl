import { execFileSync } from "node:child_process"
import path from "node:path"
import { accountLine, verifiedCrawlFetch } from "../crawler/client.js"
import { createClient } from "../fleet/chain.js"
import { loadProjectEnv, repoRoot, requireEnv } from "../fleet/env.js"
import { DEMO_RESOURCES, parseChallenge, resourcePath } from "../protocol/index.js"

async function assertServerUp(url: string, label: string) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(5_000) })
    if (!response.ok) throw new Error(`${label} returned HTTP ${response.status}.`)
  } catch (error) {
    const detail = error instanceof Error ? error.message : "unreachable"
    throw new Error(`${label} is not reachable at ${url} (${detail}). Start verifier and edge first.`)
  }
}

async function main() {
  loadProjectEnv()
  const edgeOrigin = (process.env.EDGE_URL || "http://127.0.0.1:8787").replace(/\/$/, "")
  const verifierOrigin = (process.env.VERIFIER_URL || "http://127.0.0.1:8788").replace(/\/$/, "")

  await assertServerUp(`${verifierOrigin}/health`, "Verifier")
  await assertServerUp(`${edgeOrigin}/console/snapshot`, "Edge")

  const firstPath = resourcePath(DEMO_RESOURCES[0]!)
  const firstUrl = `${edgeOrigin}${firstPath}`

  console.log("\n=== 1. Unauthenticated request (TC-01) ===")
  const unpaid = await fetch(firstUrl, { signal: AbortSignal.timeout(10_000) })
  const challenge = parseChallenge(await unpaid.json())
  console.log(`GET ${firstPath} -> HTTP ${unpaid.status}`)
  console.log(`price: ${challenge.x402.displayAmount} (${challenge.x402.amount} ${challenge.x402.asset})`)
  console.log(`payTo: ${challenge.x402.payTo}`)
  console.log(`sponsor: ${challenge.x402.extra.feePayer}`)
  console.log(`tdmPolicyHash: ${challenge.publisher.tdmPolicyHash}`)

  console.log("\n=== 2. Commercial crawl with sponsored EURQ + <2ms edge fast path (TC-03) ===")
  const client = createClient()
  const crawlerAddress = requireEnv("CRAWLER_PAYMENT_ADDRESS")
  const royaltyAddress = challenge.x402.payTo
  console.log(`before crawler: ${await accountLine(client, crawlerAddress)}`)
  console.log(`before royalty: ${await accountLine(client, royaltyAddress)}`)

  let settlementExplorerUrl: string | null = null
  for (let index = 0; index < DEMO_RESOURCES.length; index += 1) {
    const resource = DEMO_RESOURCES[index]!
    const targetUrl = `${edgeOrigin}${resourcePath(resource)}`
    const res = await verifiedCrawlFetch({
      url: targetUrl,
      workerAlias: "worker-alpha",
      mode: "commercial_x402",
      fresh: index === 0,
    })
    if (!settlementExplorerUrl && res.receipt.authorization.explorerUrl) {
      settlementExplorerUrl = res.receipt.authorization.explorerUrl
    }
    const check = res.checkMs !== null ? ` check=${res.checkMs.toFixed(2)}ms` : " (on-chain clear)"
    console.log(`${resourcePath(resource)} -> ${res.status} pass=${res.passId} receipt=${res.receipt.receiptId}${check}`)
  }

  console.log(`after crawler:  ${await accountLine(client, crawlerAddress)}`)
  console.log(`after royalty:  ${await accountLine(client, royaltyAddress)}`)

  console.log("\n=== 3. Export EU AI Act Article 53(1)(d) compliance dossier ===")
  const tsxBin = path.join(repoRoot, "node_modules", ".bin", "tsx")
  const out = execFileSync(tsxBin, ["crawler/export-art53.ts"], { cwd: repoRoot, encoding: "utf8" }).trim()
  console.log(out)
  console.log(`Summary: ${path.join(repoRoot, "art53-compliance-summary.md")}`)
  if (settlementExplorerUrl) console.log(`Settlement: ${settlementExplorerUrl}`)
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Demo failed.")
    process.exit(1)
  })
