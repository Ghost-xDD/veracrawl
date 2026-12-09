import { readFileSync } from "node:fs"
import { createClient } from "../fleet/chain.js"
import { fleetStatePath, loadProjectEnv, requireEnv } from "../fleet/env.js"
import { DEMO_RESOURCES, resourcePath } from "../protocol/index.js"
import { accountLine, scrubSecrets, verifiedCrawlFetch, type CrawlMode, type WorkerAlias } from "./client.js"

type CliArgs = {
  url: string
  worker: WorkerAlias
  mode: CrawlMode
  fresh: boolean
}

function parseArgs(argv: string[]): CliArgs {
  loadProjectEnv()
  let url = (process.env.EDGE_URL || "http://127.0.0.1:8787").trim()
  let worker: WorkerAlias = "worker-alpha"
  let mode: CrawlMode = "commercial_x402"
  let fresh = false

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (!arg) continue
    const next = argv[index + 1]
    if (arg === "--url" && next) {
      url = next.trim()
      index += 1
    } else if (arg.startsWith("--url=")) {
      url = arg.slice("--url=".length).trim()
    } else if (arg === "--worker" && next) {
      if (next !== "worker-alpha" && next !== "worker-rogue") {
        throw new Error(`Invalid --worker ${next}. Expected worker-alpha or worker-rogue.`)
      }
      worker = next
      index += 1
    } else if (arg.startsWith("--worker=")) {
      const value = arg.slice("--worker=".length)
      if (value !== "worker-alpha" && value !== "worker-rogue") {
        throw new Error(`Invalid --worker ${value}. Expected worker-alpha or worker-rogue.`)
      }
      worker = value
    } else if (arg === "--mode" && next) {
      if (next !== "commercial_x402" && next !== "academic_zkp") {
        throw new Error(`Invalid --mode ${next}. Expected commercial_x402 or academic_zkp.`)
      }
      mode = next
      index += 1
    } else if (arg.startsWith("--mode=")) {
      const value = arg.slice("--mode=".length)
      if (value !== "commercial_x402" && value !== "academic_zkp") {
        throw new Error(`Invalid --mode ${value}. Expected commercial_x402 or academic_zkp.`)
      }
      mode = value
    } else if (arg === "--fresh") {
      fresh = true
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: npm run crawl -- [--url <origin-or-resource-url>] [--worker worker-alpha|worker-rogue] [--mode commercial_x402|academic_zkp] [--fresh]")
      process.exit(0)
    }
  }

  return { url, worker, mode, fresh }
}

function targetUrls(rawUrl: string): string[] {
  const parsed = new URL(rawUrl)
  if (parsed.pathname === "/" || parsed.pathname === "") {
    const origin = parsed.origin
    return DEMO_RESOURCES.map((resource) => `${origin}${resourcePath(resource)}`)
  }
  return [parsed.toString()]
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const urls = targetUrls(args.url)
  const fleet = JSON.parse(readFileSync(process.env.FLEET_STATE?.trim() || fleetStatePath, "utf8")) as {
    publisher?: { royaltyWallet?: string }
  }
  const royaltyAddress = fleet.publisher?.royaltyWallet

  const client = args.mode === "commercial_x402" ? createClient() : null
  const crawlerAddress = args.mode === "commercial_x402" ? requireEnv("CRAWLER_PAYMENT_ADDRESS") : null

  if (client && crawlerAddress && royaltyAddress) {
    console.log(`before crawler ${await accountLine(client, crawlerAddress)}`)
    console.log(`before royalty ${await accountLine(client, royaltyAddress)}`)
  }

  for (let index = 0; index < urls.length; index += 1) {
    const targetUrl = urls[index]!
    const result = await verifiedCrawlFetch({
      url: targetUrl,
      workerAlias: args.worker,
      mode: args.mode,
      fresh: args.fresh && index === 0,
    })
    const pathname = new URL(result.url).pathname
    const checkText = result.checkMs !== null ? ` check ${result.checkMs.toFixed(2)}ms` : ""
    const explorerText = result.receipt.authorization.explorerUrl
      ? ` explorer ${result.receipt.authorization.explorerUrl}`
      : " explorer none (academic_zkp)"
    console.log(
      `${pathname} ${result.status} mode=${result.clearanceMode} worker=${args.worker} pass=${result.passId} receipt=${result.receipt.receiptId} roundtrip=${result.roundtripMs.toFixed(1)}ms${checkText}${explorerText}`,
    )
  }

  if (client && crawlerAddress && royaltyAddress) {
    console.log(`after crawler ${await accountLine(client, crawlerAddress)}`)
    console.log(`after royalty ${await accountLine(client, royaltyAddress)}`)
  }
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(scrubSecrets(error instanceof Error ? error.message : "Crawl failed."))
    process.exit(1)
  })
