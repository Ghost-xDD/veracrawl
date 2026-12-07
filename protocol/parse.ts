import { WireError } from "./errors"
import type { ConsoleSnapshot, PaymentRequired, TdmPolicy, TdmReceipt } from "./types"

function decodeBase64Url(value: string): string {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4)
  const binary = globalThis.atob(padded)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value !== "string" || value.length === 0) {
    throw new WireError(`Missing ${key}.`, 502, "MALFORMED_RESPONSE")
  }
  return value
}

export function parseChallenge(value: unknown): PaymentRequired {
  if (!isRecord(value) || value.error !== "payment_or_zkp_required" || value.protocol !== "veracrawl/1.0") {
    throw new WireError("The 402 body is not a VeraCrawl challenge.", 502, "MALFORMED_RESPONSE")
  }
  if (!isRecord(value.publisher) || !isRecord(value.x402) || !isRecord(value.pass) || !isRecord(value.zkp)) {
    throw new WireError("The 402 body is missing publisher, x402, pass, or zkp.", 502, "MALFORMED_RESPONSE")
  }
  const extra = value.x402.extra
  if (!isRecord(extra)) {
    throw new WireError("The 402 body is missing extra.feePayer.", 502, "MALFORMED_RESPONSE")
  }
  return value as PaymentRequired
}

export function parseSnapshot(value: unknown): ConsoleSnapshot {
  if (!isRecord(value) || (value.source !== "edge" && value.source !== "dev-stub") || !isRecord(value.publisher)) {
    throw new WireError("Console snapshot is missing source or publisher.", 502, "MALFORMED_RESPONSE")
  }
  stringField(value.publisher, "royaltyWallet")
  return value as ConsoleSnapshot
}

export function parsePolicy(value: unknown): TdmPolicy {
  if (!isRecord(value) || value.protocol !== "veracrawl/1.0" || !Array.isArray(value.permittedUses)) {
    throw new WireError("TDM policy JSON is not a VeraCrawl policy.", 502, "MALFORMED_RESPONSE")
  }
  return value as TdmPolicy
}

export function decodeReceiptHeader(header: string | null): TdmReceipt | null {
  if (!header) return null
  try {
    const json = header.trim().startsWith("{") ? header : decodeBase64Url(header)
    const value: unknown = JSON.parse(json)
    if (!isRecord(value) || typeof value.receiptId !== "string" || !isRecord(value.authorization)) return null
    return value as TdmReceipt
  } catch {
    return null
  }
}
