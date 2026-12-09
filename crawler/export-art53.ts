import { readFileSync, writeFileSync, existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { contentDir } from "../edge/config.js"
import { sha256Prefixed } from "../edge/hash.js"
import { fleetStatePath, repoRoot } from "../fleet/env.js"
import { testnetTransactionUrl } from "../protocol/format.js"
import { DEMO_RESOURCES, findDemoResource, resourcePath, type ClearanceMode, type TdmReceipt } from "../protocol/types.js"
import { readPassKey } from "../verifier/keys.js"
import { verifyPublisherSignature } from "../verifier/receipt.js"

const receiptsPath = process.env.AUDIT_RECEIPTS?.trim() || path.join(repoRoot, "audit-receipts.jsonl")
const reportPath = path.join(repoRoot, "art53-compliance-report.json")
const summaryPath = path.join(repoRoot, "art53-compliance-summary.md")

export type Article53Source = {
  receiptId: string
  issuedAt: string
  title: string
  url: string
  contentType: string
  contentSha256: string
  tdmPolicyHash: string
  publisherDid: string
  publisherRoyaltyWallet: string
  crawlerAgentId: string
  workerKeyId: string
  clearanceMode: ClearanceMode
  settlementTxHash: string | null
  explorerUrl: string | null
}

export type Article53Report = {
  generatedAt: string
  standard: "EU AI Act Article 53(1)(d)"
  publisherDid: string
  royaltyWallet: string
  tdmPolicyHash: string
  receiptsRead: number
  duplicatesDropped: number
  sources: Article53Source[]
}

type PublisherExpectation = {
  did: string
  royaltyWallet: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function isReceipt(value: unknown): value is TdmReceipt {
  if (!isRecord(value) || !isRecord(value.resource) || !isRecord(value.authorization)) return false
  const mode = value.authorization.clearanceMode
  return typeof value.receiptId === "string"
    && typeof value.issuedAt === "string"
    && typeof value.publisherSignature === "string"
    && typeof value.resource.url === "string"
    && value.resource.httpStatus === 200
    && typeof value.resource.contentType === "string"
    && typeof value.resource.contentSha256 === "string"
    && typeof value.authorization.publisherDid === "string"
    && typeof value.authorization.publisherRoyaltyWallet === "string"
    && typeof value.authorization.tdmPolicyHash === "string"
    && typeof value.authorization.crawlerAgentId === "string"
    && typeof value.authorization.workerKeyId === "string"
    && (mode === "x402_sponsored_eurq" || mode === "web3id_zkp")
    && (value.authorization.settlementTxHash === null || typeof value.authorization.settlementTxHash === "string")
    && (value.authorization.explorerUrl === null || typeof value.authorization.explorerUrl === "string")
}

function contentFile(url: string, root: string): string {
  const resource = findDemoResource(new URL(url).pathname)
  if (!resource) throw new Error(`no local file for ${url}`)
  return resource.kind === "article"
    ? path.join(root, "articles", `${resource.slug}.html`)
    : path.join(root, "datasets", `${resource.slug}.json`)
}

function titleFor(url: string): string {
  return findDemoResource(new URL(url).pathname)?.title ?? url
}

function checkReceipt(receipt: TdmReceipt, publicKey: Uint8Array, policyHash: string, expected: PublisherExpectation | null, contentRoot: string): string | null {
  if (!verifyPublisherSignature(receipt, publicKey)) return "publisher signature does not verify"
  if (receipt.authorization.tdmPolicyHash !== policyHash) return "TDM policy hash does not match tdm-policy.json"
  if (expected && (receipt.authorization.publisherDid !== expected.did || receipt.authorization.publisherRoyaltyWallet !== expected.royaltyWallet)) {
    return "publisher does not match fleet-state.json"
  }
  let file = ""
  try {
    file = contentFile(receipt.resource.url, contentRoot)
  } catch (error) {
    return error instanceof Error ? error.message : "no local file"
  }
  if (!existsSync(file)) return `missing ${path.relative(repoRoot, file)}`
  const actual = sha256Prefixed(readFileSync(file))
  if (actual !== receipt.resource.contentSha256) return `content hash does not match ${path.relative(repoRoot, file)}`
  const kind = findDemoResource(new URL(receipt.resource.url).pathname)?.kind
  const expectedType = kind === "dataset" ? "application/json" : "text/html; charset=utf-8"
  if (receipt.resource.contentType !== expectedType) return `content type is ${receipt.resource.contentType}`
  if (receipt.authorization.clearanceMode === "web3id_zkp") {
    if (receipt.authorization.settlementTxHash !== null || receipt.authorization.explorerUrl !== null) {
      return "an academic proof row has a settlement"
    }
    return null
  }
  const hash = receipt.authorization.settlementTxHash
  if (!hash || !/^[0-9a-fA-F]{64}$/.test(hash)) return "commercial settlement hash is missing"
  const explorer = testnetTransactionUrl(hash)
  if (receipt.authorization.explorerUrl !== explorer) return "explorer link does not match the settlement hash"
  return null
}

function sourceFrom(receipt: TdmReceipt): Article53Source {
  const commercial = receipt.authorization.clearanceMode === "x402_sponsored_eurq"
  const hash = commercial ? receipt.authorization.settlementTxHash : null
  return {
    receiptId: receipt.receiptId,
    issuedAt: receipt.issuedAt,
    title: titleFor(receipt.resource.url),
    url: receipt.resource.url,
    contentType: receipt.resource.contentType,
    contentSha256: receipt.resource.contentSha256,
    tdmPolicyHash: receipt.authorization.tdmPolicyHash,
    publisherDid: receipt.authorization.publisherDid,
    publisherRoyaltyWallet: receipt.authorization.publisherRoyaltyWallet,
    crawlerAgentId: receipt.authorization.crawlerAgentId,
    workerKeyId: receipt.authorization.workerKeyId,
    clearanceMode: receipt.authorization.clearanceMode,
    settlementTxHash: hash,
    explorerUrl: hash ? testnetTransactionUrl(hash) : null,
  }
}

export function buildArticle53Bundle(receipts: TdmReceipt[], publicKey: Uint8Array, policyBytes: Buffer, expected: PublisherExpectation | null, generatedAt = new Date().toISOString(), contentRoot = contentDir): { report: Article53Report; markdown: string } {
  const policyHash = sha256Prefixed(policyBytes)
  const problems: string[] = []
  const valid: TdmReceipt[] = []
  receipts.forEach((receipt, index) => {
    const problem = checkReceipt(receipt, publicKey, policyHash, expected, contentRoot)
    if (problem) problems.push(`${receipt.receiptId || `row ${index + 1}`}: ${problem}`)
    else valid.push(receipt)
  })
  if (problems.length > 0) throw new Error(problems.join("\n"))
  if (valid.length === 0) throw new Error("The audit log has no receipts.")

  const kept = new Map<string, TdmReceipt>()
  let duplicatesDropped = 0
  for (const receipt of valid) {
    const key = `${receipt.resource.url}\n${receipt.authorization.tdmPolicyHash}`
    const previous = kept.get(key)
    if (!previous) {
      kept.set(key, receipt)
      continue
    }
    duplicatesDropped += 1
    if (Date.parse(receipt.issuedAt) >= Date.parse(previous.issuedAt)) kept.set(key, receipt)
  }

  const sources = [...kept.values()]
    .map(sourceFrom)
    .sort((left, right) => resourceOrder(left.url) - resourceOrder(right.url) || left.issuedAt.localeCompare(right.issuedAt))
  const first = sources[0]
  if (!first) throw new Error("The audit log has no receipts.")
  const publisherDid = sources.every((source) => source.publisherDid === first.publisherDid) ? first.publisherDid : "multiple"
  const royaltyWallet = sources.every((source) => source.publisherRoyaltyWallet === first.publisherRoyaltyWallet) ? first.publisherRoyaltyWallet : "multiple"
  const tdmPolicyHash = sources.every((source) => source.tdmPolicyHash === first.tdmPolicyHash) ? first.tdmPolicyHash : "multiple"
  const report: Article53Report = {
    generatedAt,
    standard: "EU AI Act Article 53(1)(d)",
    publisherDid,
    royaltyWallet,
    tdmPolicyHash,
    receiptsRead: receipts.length,
    duplicatesDropped,
    sources,
  }
  return { report, markdown: renderSummary(report) }
}

function resourceOrder(url: string): number {
  const pathname = new URL(url).pathname
  const index = DEMO_RESOURCES.findIndex((resource) => resourcePath(resource) === pathname)
  return index === -1 ? DEMO_RESOURCES.length : index
}

function clearanceLabel(mode: ClearanceMode): string {
  return mode === "web3id_zkp" ? "Academic proof" : "Sponsored EURQ"
}

function renderSummary(report: Article53Report): string {
  const dropped = report.duplicatesDropped === 0
    ? "No duplicate URL and policy pairs were dropped."
    : `${report.duplicatesDropped} duplicate URL and policy ${report.duplicatesDropped === 1 ? "pair was" : "pairs were"} dropped. The latest receipt for each pair is kept.`
  const rows = report.sources.map((source) => {
    const settlement = source.explorerUrl && source.settlementTxHash ? `[${source.settlementTxHash}](${source.explorerUrl})` : ""
    return `| ${source.title} | ${source.url} | \`${source.contentSha256}\` | \`${source.tdmPolicyHash}\` | ${clearanceLabel(source.clearanceMode)} | ${settlement} |`
  })
  return [
    "# EU AI Act Article 53(1)(d) source summary",
    "",
    `Generated ${report.generatedAt} from the verified crawl receipts.`,
    `Publisher \`${report.publisherDid}\`. Royalty wallet \`${report.royaltyWallet}\`. TDM policy \`${report.tdmPolicyHash}\`.`,
    "Each publisher signature was checked, and each content hash matches the file on disk.",
    dropped,
    "",
    "| Title | URL | Content SHA-256 | TDM policy | Clearance | Settlement |",
    "| --- | --- | --- | --- | --- | --- |",
    ...rows,
    "",
    ...report.sources.map((source) => `Receipt \`${source.receiptId}\` · ${source.issuedAt} · worker \`${source.workerKeyId}\`.`),
    "",
  ].join("\n")
}

function loadReceipts(file: string): TdmReceipt[] {
  if (!existsSync(file)) throw new Error(`${path.relative(repoRoot, file) || file} is missing.`)
  const receipts: TdmReceipt[] = []
  const problems: string[] = []
  readFileSync(file, "utf8").split("\n").forEach((line, index) => {
    if (!line.trim()) return
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      problems.push(`line ${index + 1}: not JSON`)
      return
    }
    if (!isReceipt(parsed)) problems.push(`line ${index + 1}: not a TDM receipt`)
    else receipts.push(parsed)
  })
  if (problems.length > 0) throw new Error(problems.join("\n"))
  return receipts
}

function publisherPublicKey(): Uint8Array {
  const stored = readPassKey()
  if (!stored?.publicJwk.x) throw new Error("verifier-key.json is missing. The exporter cannot check publisher signatures.")
  const raw = Buffer.from(stored.publicJwk.x, "base64url")
  if (raw.length !== 32) throw new Error("The publisher public key is not 32 bytes.")
  return raw
}

function expectedPublisher(): PublisherExpectation | null {
  if (!existsSync(fleetStatePath)) return null
  const parsed: unknown = JSON.parse(readFileSync(fleetStatePath, "utf8"))
  if (!isRecord(parsed) || !isRecord(parsed.publisher)) throw new Error("fleet-state.json has no publisher.")
  const { did, royaltyWallet } = parsed.publisher
  if (typeof did !== "string" || typeof royaltyWallet !== "string" || !did || !royaltyWallet) {
    throw new Error("fleet-state.json has no publisher.")
  }
  return { did, royaltyWallet }
}

function main() {
  const receipts = loadReceipts(receiptsPath)
  const policyBytes = readFileSync(path.join(contentDir, "tdm-policy.json"))
  const { report, markdown } = buildArticle53Bundle(receipts, publisherPublicKey(), policyBytes, expectedPublisher())
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(summaryPath, markdown)
  console.log(`wrote ${path.relative(repoRoot, summaryPath)} (${report.sources.length} sources, ${report.duplicatesDropped} duplicates dropped)`)
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Article 53 export failed.")
    process.exit(1)
  }
}
