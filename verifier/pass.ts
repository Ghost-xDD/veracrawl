import { randomBytes, verify as cryptoVerify } from "node:crypto"
import { SignJWT, type JWTPayload } from "jose"
import { WireError } from "../protocol/errors.js"
import type { ClearanceMode } from "../protocol/types.js"
import type { PassKeys } from "./keys.js"

export type PassInput = {
  publisherDid: string
  workerKeyId: string
  agentId: string
  ownerAccount: string
  clearanceMode: ClearanceMode
  settlementTxHash: string | null
  tdmPolicyHash: string
  quotaMax: number
  ttlSeconds: number
}

export type CrawlPassClaims = {
  iss: string
  sub: string
  jti: string
  agentId: string
  ownerAccount: string
  clearanceMode: ClearanceMode
  settlementTxHash: string | null
  tdmPolicyHash: string
  quotaMax: number
}

function stringClaim(payload: JWTPayload, key: string): string {
  const value = payload[key]
  if (typeof value !== "string" || value.length === 0) {
    throw new WireError("The CrawlPass is missing a claim.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  return value
}

function claimsFrom(payload: JWTPayload): CrawlPassClaims {
  if (typeof payload.iss !== "string" || typeof payload.sub !== "string" || typeof payload.jti !== "string") {
    throw new WireError("The CrawlPass is missing iss, sub, or jti.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (typeof payload.iat !== "number" || typeof payload.exp !== "number" || payload.exp - payload.iat > 900) {
    throw new WireError("The CrawlPass lifetime is longer than 15 minutes.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (payload.exp * 1000 <= Date.now()) {
    throw new WireError("The CrawlPass expired.", 402, "PAYMENT_OR_ZKP_REQUIRED")
  }
  const clearanceMode = stringClaim(payload, "clearanceMode")
  if (clearanceMode !== "x402_sponsored_eurq" && clearanceMode !== "web3id_zkp") {
    throw new WireError("The CrawlPass clearance mode is unknown.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  const settlement = payload.settlementTxHash
  const settlementTxHash = settlement == null || settlement === "" ? null : settlement
  if (settlementTxHash !== null && (typeof settlementTxHash !== "string" || !/^[0-9a-fA-F]{64}$/.test(settlementTxHash))) {
    throw new WireError("The CrawlPass settlement hash is malformed.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (clearanceMode === "x402_sponsored_eurq" && !settlementTxHash) {
    throw new WireError("The CrawlPass has no settlement.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  const quotaMax = payload.quotaMax
  if (quotaMax !== 100) {
    throw new WireError("The CrawlPass quota is not 100.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  return {
    iss: payload.iss,
    sub: payload.sub,
    jti: payload.jti,
    agentId: stringClaim(payload, "agentId"),
    ownerAccount: stringClaim(payload, "ownerAccount"),
    clearanceMode,
    settlementTxHash,
    tdmPolicyHash: stringClaim(payload, "tdmPolicyHash"),
    quotaMax,
  }
}

export async function signPass(keys: PassKeys, input: PassInput): Promise<{ token: string; jti: string }> {
  const jti = `cp_${randomBytes(8).toString("hex")}`
  const token = await new SignJWT({
    agentId: input.agentId,
    ownerAccount: input.ownerAccount,
    clearanceMode: input.clearanceMode,
    settlementTxHash: input.settlementTxHash,
    tdmPolicyHash: input.tdmPolicyHash,
    quotaMax: input.quotaMax,
  })
    .setProtectedHeader({ alg: "EdDSA", typ: "JWT" })
    .setIssuer(input.publisherDid)
    .setSubject(input.workerKeyId)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${input.ttlSeconds}s`)
    .sign(keys.privateKey)
  return { token, jti }
}

export function verifyPassSync(token: string, keys: PassKeys): CrawlPassClaims {
  const parts = token.split(".")
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new WireError("The CrawlPass signature is not valid.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  let header: { alg?: unknown }
  let payload: JWTPayload
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) as { alg?: unknown }
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as JWTPayload
  } catch {
    throw new WireError("The CrawlPass signature is not valid.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (header.alg !== "EdDSA") {
    throw new WireError("The CrawlPass signature is not valid.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  const signature = Buffer.from(parts[2], "base64url")
  let valid = false
  if (signature.length === 64) {
    try {
      valid = cryptoVerify(null, Buffer.from(`${parts[0]}.${parts[1]}`), keys.publicKeyObject, signature)
    } catch {
      valid = false
    }
  }
  if (!valid) throw new WireError("The CrawlPass signature is not valid.", 400, "INVALID_SIGNATURE_FORMAT")
  return claimsFrom(payload)
}
