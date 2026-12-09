import { keccak_256 } from "@noble/hashes/sha3.js"
import { secp256k1 } from "@noble/curves/secp256k1.js"
import { WireError } from "../protocol/errors.js"
import { requestSignaturePayload } from "../protocol/format.js"

const SKEW_MS = 60_000

export function publicKeyFromWorker(workerKeyId: string): string | null {
  const parts = workerKeyId.split(":")
  if (parts.length !== 4) return null
  const [namespace, chainId, keyType, publicKeyHex] = parts
  if (namespace !== "eip155" || chainId !== "1" || keyType !== "secp256k1-uncompressed") return null
  if (!publicKeyHex || !/^04[0-9a-fA-F]{128}$/.test(publicKeyHex)) return null
  return publicKeyHex.toLowerCase()
}

export function workerSignatureValid(
  workerKeyId: string,
  method: string,
  pathname: string,
  timestamp: string,
  nonce: string,
  signatureHex: string,
): boolean {
  const publicKeyHex = publicKeyFromWorker(workerKeyId)
  if (!publicKeyHex || !/^[0-9a-fA-F]{130}$/.test(signatureHex)) return false
  try {
    const signature = Buffer.from(signatureHex, "hex").subarray(0, 64)
    const message = Buffer.from(requestSignaturePayload(method, pathname, timestamp, nonce), "utf8")
    const prefix = Buffer.from(`\u0019Ethereum Signed Message:\n${message.length}`, "utf8")
    const hash = keccak_256(Buffer.concat([prefix, message]))
    return secp256k1.verify(signature, hash, Buffer.from(publicKeyHex, "hex"), { prehash: false, lowS: false, format: "compact" })
  } catch {
    return false
  }
}

export function assertRequestFresh(timestamp: string, nonce: string, seen: Map<string, number>, now = Date.now()) {
  if (!/^\d{10}$/.test(timestamp) || nonce.length < 8 || nonce.length > 128) {
    throw new WireError("The request signature is missing a timestamp or nonce.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  const millis = Number(timestamp) * 1000
  if (!Number.isFinite(millis) || Math.abs(now - millis) > SKEW_MS) {
    throw new WireError("The request timestamp is outside the 60 second window.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  const expiry = seen.get(nonce)
  if (expiry !== undefined && expiry > now) {
    throw new WireError("This request nonce was already used.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  seen.set(nonce, now + SKEW_MS)
  if (seen.size > 1000) {
    for (const [key, exp] of seen) {
      if (exp <= now) seen.delete(key)
    }
  }
}
