import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import assert from "node:assert/strict"
import test from "node:test"
import { ed25519 } from "@noble/curves/ed25519.js"
import { sha256Prefixed } from "../edge/hash.js"
import type { TdmReceipt } from "../protocol/types.js"
import { buildReceipt } from "../verifier/receipt.js"
import { buildArticle53Bundle } from "./export-art53.js"

const seed = ed25519.utils.randomSecretKey()
const publicKey = ed25519.getPublicKey(seed)
const article = Buffer.from("<article>Q4 margin 57.4%</article>")
const policy = Buffer.from('{"protocol":"veracrawl/1.0","asset":"EURQ"}\n')

function withArticle(bytes: Buffer): string {
  const root = mkdtempSync(path.join(tmpdir(), "veracrawl-art53-"))
  mkdirSync(path.join(root, "articles"))
  writeFileSync(path.join(root, "articles", "2026-ai-report.html"), bytes)
  return root
}

function receiptFor(bytes: Buffer, settlement: string | null, issuedAt: string): TdmReceipt {
  return buildReceipt(seed, {
    url: "http://127.0.0.1:8787/articles/2026-ai-report",
    contentType: "text/html; charset=utf-8",
    contentSha256: sha256Prefixed(bytes),
    publisherDid: "did:ccd:testnet:publisher",
    publisherRoyaltyWallet: "royalty",
    tdmPolicyHash: sha256Prefixed(policy),
    crawlerAgentId: "2024",
    workerKeyId: "worker-alpha",
    clearanceMode: settlement ? "x402_sponsored_eurq" : "web3id_zkp",
    settlementTxHash: settlement,
  })
}

test("keeps the latest URL and policy pair and links the settlement", () => {
  const root = withArticle(article)
  try {
    const older = receiptFor(article, "a".repeat(64), "2026-12-08T13:08:41.640Z")
    const later = receiptFor(article, "b".repeat(64), "2026-12-08T13:12:35.783Z")
    const { report, markdown } = buildArticle53Bundle([older, later], publicKey, policy, null, "2026-12-09T10:00:00.000Z", root)
    assert.equal(report.sources.length, 1)
    assert.equal(report.duplicatesDropped, 1)
    assert.equal(report.sources[0]?.settlementTxHash, "b".repeat(64))
    assert.equal(report.sources[0]?.explorerUrl, `https://ccdexplorer.io/testnet/transaction/${"b".repeat(64)}`)
    assert.match(markdown, /Q4 2026 European Sovereign AI & Cloud Margin Report/)
    assert.match(markdown, new RegExp(`https://ccdexplorer.io/testnet/transaction/${"b".repeat(64)}`))
    assert.doesNotMatch(markdown, new RegExp(`transaction/${"a".repeat(64)}`))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("an academic proof leaves the settlement cell empty", () => {
  const root = withArticle(article)
  try {
    const proof = receiptFor(article, null, "2026-12-08T13:20:00.000Z")
    const { report, markdown } = buildArticle53Bundle([proof], publicKey, policy, null, "2026-12-09T10:00:00.000Z", root)
    assert.equal(report.sources[0]?.settlementTxHash, null)
    assert.equal(report.sources[0]?.explorerUrl, null)
    assert.match(markdown, /Academic proof \|  \|/)
    assert.doesNotMatch(markdown, /ccdexplorer/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a changed article fails the content hash", () => {
  const root = withArticle(Buffer.from("<article>Q4 margin 57.5%</article>"))
  try {
    const receipt = receiptFor(article, "c".repeat(64), "2026-12-08T13:12:35.783Z")
    assert.throws(() => buildArticle53Bundle([receipt], publicKey, policy, null, "2026-12-09T10:00:00.000Z", root), /content hash does not match/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test("a bad publisher signature is rejected", () => {
  const root = withArticle(article)
  try {
    const receipt = receiptFor(article, "d".repeat(64), "2026-12-08T13:12:35.783Z")
    receipt.publisherSignature = `ed25519:${"ab".repeat(64)}`
    assert.throws(() => buildArticle53Bundle([receipt], publicKey, policy, null, "2026-12-09T10:00:00.000Z", root), /publisher signature does not verify/)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
