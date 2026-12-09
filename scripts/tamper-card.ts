import { readFileSync, writeFileSync } from "node:fs"
import { companyCardPath, loadProjectEnv } from "../fleet/env.js"
import { WireError } from "../protocol/index.js"
import { verifiedCrawlFetch } from "../crawler/client.js"

export async function runTamperCheck(origin: string): Promise<{ status: number; code: string; message: string }> {
  const original = readFileSync(companyCardPath)
  const text = original.toString("utf8")
  const mutated = text.includes("CrawlPass.")
    ? text.replace("CrawlPass.", "CrawlPass!")
    : `${text.slice(0, -1)} `
  if (Buffer.from(mutated, "utf8").equals(original)) {
    throw new Error("Could not flip one byte in company-agent-card.json.")
  }

  writeFileSync(companyCardPath, mutated, "utf8")
  try {
    try {
      await verifiedCrawlFetch({
        url: `${origin.replace(/\/$/, "")}/articles/2026-ai-report`,
        workerAlias: "worker-alpha",
        mode: "commercial_x402",
        fresh: true,
      })
      throw new Error("Expected 403 METADATA_HASH_MISMATCH, but clearance succeeded.")
    } catch (error) {
      if (error instanceof WireError && error.status === 403 && error.code === "METADATA_HASH_MISMATCH") {
        return { status: error.status, code: error.code, message: error.message }
      }
      throw error
    }
  } finally {
    writeFileSync(companyCardPath, original)
  }
}

async function main() {
  loadProjectEnv()
  const origin = (process.env.EDGE_URL || "http://127.0.0.1:8787").trim()
  const result = await runTamperCheck(origin)
  console.log(`tamper rejected as expected: ${result.status} ${result.code}`)
  console.log("company-agent-card.json restored to original bytes")
}

if (process.argv[1]?.endsWith("tamper-card.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Tamper check failed.")
      process.exit(1)
    })
}
