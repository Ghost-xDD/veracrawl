import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { keccak_256 } from "@noble/hashes/sha3.js"
import { secp256k1 } from "@noble/curves/secp256k1.js"
import { fleetKeysPath } from "./env.js"

export const KEY_NAMESPACE = "eip155:1"
export const KEY_TYPE = "secp256k1-uncompressed"

export type WorkerKey = {
  alias: "worker-alpha" | "worker-rogue"
  privateKeyHex: string
  publicKeyHex: string
  workerKeyId: string
}

type KeyFile = {
  workers: WorkerKey[]
}

function workerKeyId(publicKeyHex: string): string {
  return `${KEY_NAMESPACE}:${KEY_TYPE}:${publicKeyHex}`
}

function generateWorker(alias: WorkerKey["alias"]): WorkerKey {
  const privateKey = secp256k1.utils.randomSecretKey()
  const publicKeyHex = Buffer.from(secp256k1.getPublicKey(privateKey, false)).toString("hex")
  return {
    alias,
    privateKeyHex: Buffer.from(privateKey).toString("hex"),
    publicKeyHex,
    workerKeyId: workerKeyId(publicKeyHex),
  }
}

export function loadOrCreateWorkers(): WorkerKey[] {
  if (existsSync(fleetKeysPath)) {
    const parsed = JSON.parse(readFileSync(fleetKeysPath, "utf8")) as KeyFile
    if (!Array.isArray(parsed.workers) || parsed.workers.length !== 2) {
      throw new Error("fleet-keys.json does not contain worker-alpha and worker-rogue.")
    }
    return parsed.workers
  }
  const workers = [generateWorker("worker-alpha"), generateWorker("worker-rogue")]
  writeFileSync(fleetKeysPath, JSON.stringify({ workers }, null, 2), { mode: 0o600 })
  return workers
}

export function personalSign(privateKeyHex: string, message: Uint8Array): string {
  const prefix = Buffer.from(`\u0019Ethereum Signed Message:\n${message.length}`, "utf8")
  const hash = keccak_256(Buffer.concat([prefix, Buffer.from(message)]))
  const recovered = secp256k1.sign(hash, Buffer.from(privateKeyHex, "hex"), { prehash: false, format: "recovered" })
  const recovery = recovered[0]
  if (recovery === undefined || recovery > 3) throw new Error("Worker signature has no recovery bit.")
  return Buffer.concat([recovered.subarray(1, 33), recovered.subarray(33, 65), Buffer.from([recovery + 27])]).toString("hex")
}
