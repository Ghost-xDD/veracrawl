import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import { createPublicKey, type KeyObject } from "node:crypto"
import path from "node:path"
import { exportJWK, generateKeyPair, importJWK, type JWK } from "jose"
import { ed25519 } from "@noble/curves/ed25519.js"
import { repoRoot } from "../fleet/env.js"

export const passKeyPath = path.join(repoRoot, "verifier-key.json")

export type StoredPassKey = {
  publicJwk: JWK
  privateJwk: JWK
}

export type PassKeys = StoredPassKey & {
  publicKey: Awaited<ReturnType<typeof importJWK>>
  privateKey: Awaited<ReturnType<typeof importJWK>>
  seed: Uint8Array
  publicKeyObject: KeyObject
}

function isPublicJwk(value: unknown): value is JWK {
  if (!value || typeof value !== "object") return false
  const record = value as JWK
  return record.kty === "OKP" && record.crv === "Ed25519" && typeof record.x === "string"
}

function isPrivateJwk(value: unknown): value is JWK {
  return isPublicJwk(value) && typeof (value as JWK).d === "string"
}

export function seedFromPrivateJwk(jwk: JWK): Uint8Array {
  if (typeof jwk.d !== "string") throw new Error("The pass key has no private seed.")
  const seed = new Uint8Array(Buffer.from(jwk.d, "base64url"))
  if (seed.length !== 32) throw new Error("The pass key seed is not 32 bytes.")
  return seed
}

export function readPassKey(): StoredPassKey | null {
  const fromEnv = process.env.PASS_SIGNING_JWK?.trim()
  if (fromEnv) {
    const parsed: unknown = JSON.parse(fromEnv)
    if (!parsed || typeof parsed !== "object") throw new Error("PASS_SIGNING_JWK is not a JWK object.")
    const record = parsed as { publicJwk?: unknown; privateJwk?: unknown }
    if (isPublicJwk(record.publicJwk) && isPrivateJwk(record.privateJwk)) {
      return { publicJwk: record.publicJwk, privateJwk: record.privateJwk }
    }
    if (isPrivateJwk(parsed)) {
      const privateJwk = parsed
      const publicJwk: JWK = { kty: privateJwk.kty, crv: privateJwk.crv, x: privateJwk.x }
      return { publicJwk, privateJwk }
    }
    throw new Error("PASS_SIGNING_JWK is not an Ed25519 key pair.")
  }
  if (!existsSync(passKeyPath)) return null
  const parsed: unknown = JSON.parse(readFileSync(passKeyPath, "utf8"))
  if (!parsed || typeof parsed !== "object") throw new Error("verifier-key.json is not a key pair.")
  const record = parsed as { publicJwk?: unknown; privateJwk?: unknown }
  if (!isPublicJwk(record.publicJwk) || !isPrivateJwk(record.privateJwk)) {
    throw new Error("verifier-key.json is not an Ed25519 key pair.")
  }
  return { publicJwk: record.publicJwk, privateJwk: record.privateJwk }
}

export async function loadOrCreatePassKey(): Promise<StoredPassKey> {
  const existing = readPassKey()
  if (existing) return existing
  const { publicKey, privateKey } = await generateKeyPair("EdDSA", { crv: "Ed25519", extractable: true })
  const stored = {
    publicJwk: await exportJWK(publicKey),
    privateJwk: await exportJWK(privateKey),
  }
  writeFileSync(passKeyPath, `${JSON.stringify(stored, null, 2)}\n`, { mode: 0o600 })
  chmodSync(passKeyPath, 0o600)
  return stored
}

export async function openPassKeys(publicJwk: JWK, privateJwk: JWK): Promise<PassKeys> {
  if (!isPublicJwk(publicJwk) || !isPrivateJwk(privateJwk)) {
    throw new Error("The pass key is not an Ed25519 key pair.")
  }
  const seed = seedFromPrivateJwk(privateJwk)
  const publicKeyBytes = ed25519.getPublicKey(seed)
  const derived = Buffer.from(publicKeyBytes).toString("base64url")
  if (derived !== publicJwk.x) throw new Error("The pass public key does not match its seed.")
  return {
    publicJwk,
    privateJwk,
    publicKey: await importJWK(publicJwk, "EdDSA"),
    privateKey: await importJWK(privateJwk, "EdDSA"),
    seed,
    publicKeyObject: createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicJwk.x }, format: "jwk" }),
  }
}
