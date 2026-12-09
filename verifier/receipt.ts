import { randomBytes } from "node:crypto"
import { ed25519 } from "@noble/curves/ed25519.js"
import { testnetTransactionUrl } from "../protocol/format.js"
import type { ClearanceMode, TdmReceipt } from "../protocol/types.js"

export type ReceiptDraft = {
  url: string
  contentType: string
  contentSha256: string
  publisherDid: string
  publisherRoyaltyWallet: string
  tdmPolicyHash: string
  crawlerAgentId: string
  workerKeyId: string
  clearanceMode: ClearanceMode
  settlementTxHash: string | null
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null"
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`
  const record = value as Record<string, unknown>
  const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort()
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(",")}}`
}

export function buildReceipt(seed: Uint8Array, draft: ReceiptDraft): TdmReceipt {
  const unsigned = {
    receiptId: `vc_rcpt_${randomBytes(8).toString("hex")}`,
    issuedAt: new Date().toISOString(),
    resource: {
      url: draft.url,
      httpStatus: 200,
      contentType: draft.contentType,
      contentSha256: draft.contentSha256,
    },
    authorization: {
      publisherDid: draft.publisherDid,
      publisherRoyaltyWallet: draft.publisherRoyaltyWallet,
      tdmPolicyHash: draft.tdmPolicyHash,
      crawlerAgentId: draft.crawlerAgentId,
      workerKeyId: draft.workerKeyId,
      clearanceMode: draft.clearanceMode,
      settlementTxHash: draft.settlementTxHash,
      explorerUrl: draft.settlementTxHash ? testnetTransactionUrl(draft.settlementTxHash) : null,
    },
  }
  const signature = ed25519.sign(new TextEncoder().encode(canonicalJson(unsigned)), seed)
  return { ...unsigned, publisherSignature: `ed25519:${Buffer.from(signature).toString("hex")}` }
}

export function verifyPublisherSignature(receipt: TdmReceipt, publicKey: Uint8Array): boolean {
  const match = /^ed25519:([0-9a-fA-F]{128})$/.exec(receipt.publisherSignature)
  const hex = match?.[1]
  if (!hex) return false
  const { publisherSignature, ...unsigned } = receipt
  if (!publisherSignature.startsWith("ed25519:")) return false
  try {
    return ed25519.verify(Buffer.from(hex, "hex"), new TextEncoder().encode(canonicalJson(unsigned)), publicKey, { zip215: false })
  } catch {
    return false
  }
}
