import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { secp256k1 } from "@noble/curves/secp256k1.js"
import { testnetTransactionUrl } from "../protocol/format.js"
import { publicKeyFromWorker } from "../shared/worker.js"
import { createClient, locateAccounts, submitUpdate, walletFromSeed, type AccountPath } from "./chain.js"
import { fleetKeysPath, fleetStatePath, loadProjectEnv, requireEnv } from "./env.js"
import { asBuiltUpdate, hexField, registryCall } from "./registry.js"
import { KEY_NAMESPACE, KEY_TYPE, personalSign, type WorkerKey } from "./workers.js"

type FleetKeysFile = {
  workers: WorkerKey[]
}

type FleetStateFile = {
  company: { agentId: string; ownerAccount: string }
  workers: Array<{ alias: string; workerKeyId: string; status: "active" | "revoked" }>
  chain?: Record<string, unknown>
}

export type RevokeResult = {
  alias: string
  workerKeyId: string
  txHash: string | null
  explorerUrl: string | null
  edgeNotified: boolean
}

export type RebindResult = {
  alias: string
  workerKeyId: string
  previousWorkerKeyId: string
  rotated: boolean
  txHash: string | null
  explorerUrl: string | null
  edgeNotified: boolean
}

function loadKeys(): FleetKeysFile {
  const parsed = JSON.parse(readFileSync(fleetKeysPath, "utf8")) as Partial<FleetKeysFile>
  if (!Array.isArray(parsed.workers) || parsed.workers.length === 0) {
    throw new Error("fleet-keys.json has no workers.")
  }
  return { workers: parsed.workers }
}

function findWorker(keys: FleetKeysFile, selector: string): WorkerKey {
  const worker = keys.workers.find((item) => item.alias === selector || item.workerKeyId === selector)
  if (!worker) throw new Error(`No worker matching ${selector} in fleet-keys.json.`)
  return worker
}

async function companyAccount(): Promise<{ client: ReturnType<typeof createClient>; wallet: ReturnType<typeof walletFromSeed>; company: AccountPath }> {
  const seed = requireEnv("WALLET_SEED")
  const address = requireEnv("COMPANY_OWNER_ADDRESS")
  const client = createClient()
  const wallet = walletFromSeed(seed)
  const located = await locateAccounts(client, wallet, [address])
  const company = located.get(address)
  if (!company) throw new Error("Seed does not derive COMPANY_OWNER_ADDRESS.")
  return { client, wallet, company }
}

async function isActiveOnChain(publicKeyHex: string, ownerAccount: string): Promise<boolean> {
  try {
    const binding = await registryCall("owner_of_key", {
      external_key: { namespace: KEY_NAMESPACE, key_type: KEY_TYPE, public_key_hex: publicKeyHex },
    }) as { owner?: unknown; owner_account?: unknown; status?: unknown }
    const owner = typeof binding?.owner === "string"
      ? binding.owner
      : typeof binding?.owner_account === "string"
        ? binding.owner_account
        : ""
    const status = typeof binding?.status === "string" ? binding.status.toLowerCase() : ""
    return status === "active" && owner === ownerAccount
  } catch {
    return false
  }
}

function updateFleetState(alias: string, workerKeyId: string, status: "active" | "revoked") {
  if (!existsSync(fleetStatePath)) return
  const state = JSON.parse(readFileSync(fleetStatePath, "utf8")) as FleetStateFile
  const entry = state.workers?.find((item) => item.alias === alias || item.workerKeyId === workerKeyId)
  if (entry) {
    entry.workerKeyId = workerKeyId
    entry.status = status
    writeFileSync(fleetStatePath, JSON.stringify(state, null, 2))
  }
}

async function notifyLocalEdge(payload: {
  workerKeyId: string
  status: "active" | "revoked"
  previousWorkerKeyId?: string
  alias?: string
}): Promise<boolean> {
  loadProjectEnv()
  const port = Number(process.env.EDGE_PORT ?? "8787")
  const url = `http://127.0.0.1:${port}/internal/revocations`
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5_000),
    })
    if (!response.ok) {
      const detail = await response.text()
      throw new Error(`Edge revocation endpoint returned ${response.status}: ${detail}`)
    }
    return true
  } catch (error) {
    if (error instanceof Error && (error.message.includes("Edge revocation endpoint") || !error.message.includes("fetch failed"))) {
      throw error
    }
    return false
  }
}

function rotateWorkerKey(keys: FleetKeysFile, alias: WorkerKey["alias"]): WorkerKey {
  const privateKey = secp256k1.utils.randomSecretKey()
  const publicKeyHex = Buffer.from(secp256k1.getPublicKey(privateKey, false)).toString("hex")
  const next: WorkerKey = {
    alias,
    privateKeyHex: Buffer.from(privateKey).toString("hex"),
    publicKeyHex,
    workerKeyId: `${KEY_NAMESPACE}:${KEY_TYPE}:${publicKeyHex}`,
  }
  const index = keys.workers.findIndex((item) => item.alias === alias)
  if (index === -1) throw new Error(`Worker ${alias} not found.`)
  keys.workers[index] = next
  writeFileSync(fleetKeysPath, JSON.stringify(keys, null, 2), { mode: 0o600 })
  return next
}

async function submitRegisterWorker(
  client: ReturnType<typeof createClient>,
  wallet: ReturnType<typeof walletFromSeed>,
  company: AccountPath,
  worker: WorkerKey,
): Promise<string> {
  const externalKey = { namespace: KEY_NAMESPACE, key_type: KEY_TYPE, public_key_hex: worker.publicKeyHex }
  const canonical = await registryCall("build_cis8_canonical_bytes", {
    concordium_account: company.address,
    external_namespace: KEY_NAMESPACE,
    external_key_namespace: KEY_NAMESPACE,
    external_key_type: KEY_TYPE,
    external_public_key_hex: worker.publicKeyHex,
    proof_scheme: "ethereum-personal-sign",
  })
  const message = Buffer.from(hexField(canonical, ["bytes_hex"]), "hex")
  const built = asBuiltUpdate(await registryCall("build_cis8_register", {
    external_key: externalKey,
    proof: { scheme: "ethereum-personal-sign", signature_hex: personalSign(worker.privateKeyHex, message) },
    sender: company.address,
  }))
  return submitUpdate(client, wallet, company, built)
}

export async function revokeWorker(selector = "worker-rogue"): Promise<RevokeResult> {
  const keys = loadKeys()
  const worker = findWorker(keys, selector)
  const publicKeyHex = publicKeyFromWorker(worker.workerKeyId) ?? worker.publicKeyHex
  const { client, wallet, company } = await companyAccount()

  let txHash: string | null = null
  let explorerUrl: string | null = null
  if (await isActiveOnChain(publicKeyHex, company.address)) {
    const built = asBuiltUpdate(await registryCall("build_cis8_revoke", {
      identifier: {
        namespace: KEY_NAMESPACE,
        key_type: KEY_TYPE,
        public_key_hex: publicKeyHex,
      },
      sender: company.address,
    }))
    txHash = await submitUpdate(client, wallet, company, built)
    explorerUrl = testnetTransactionUrl(txHash)
  }

  updateFleetState(worker.alias, worker.workerKeyId, "revoked")
  const edgeNotified = await notifyLocalEdge({ workerKeyId: worker.workerKeyId, status: "revoked" })
  return { alias: worker.alias, workerKeyId: worker.workerKeyId, txHash, explorerUrl, edgeNotified }
}

export async function rebindWorker(selector = "worker-rogue"): Promise<RebindResult> {
  const keys = loadKeys()
  const current = findWorker(keys, selector)
  const previousWorkerKeyId = current.workerKeyId
  const publicKeyHex = publicKeyFromWorker(current.workerKeyId) ?? current.publicKeyHex
  const { client, wallet, company } = await companyAccount()

  if (await isActiveOnChain(publicKeyHex, company.address)) {
    updateFleetState(current.alias, current.workerKeyId, "active")
    const edgeNotified = await notifyLocalEdge({ workerKeyId: current.workerKeyId, status: "active" })
    return {
      alias: current.alias,
      workerKeyId: current.workerKeyId,
      previousWorkerKeyId,
      rotated: false,
      txHash: null,
      explorerUrl: null,
      edgeNotified,
    }
  }

  let activeWorker = current
  let rotated = false
  let txHash: string
  try {
    txHash = await submitRegisterWorker(client, wallet, company, current)
  } catch (error) {
    const message = error instanceof Error ? error.message : ""
    if (!message.includes("rejected")) throw error
    activeWorker = rotateWorkerKey(keys, current.alias)
    rotated = true
    txHash = await submitRegisterWorker(client, wallet, company, activeWorker)
  }

  updateFleetState(activeWorker.alias, activeWorker.workerKeyId, "active")
  const edgeNotified = await notifyLocalEdge({
    workerKeyId: activeWorker.workerKeyId,
    previousWorkerKeyId: rotated ? previousWorkerKeyId : undefined,
    alias: activeWorker.alias,
    status: "active",
  })
  return {
    alias: activeWorker.alias,
    workerKeyId: activeWorker.workerKeyId,
    previousWorkerKeyId,
    rotated,
    txHash,
    explorerUrl: testnetTransactionUrl(txHash),
    edgeNotified,
  }
}

export function cliSelector(argv: string[], fallback = "worker-rogue"): string {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if ((arg === "--key" || arg === "--worker") && argv[index + 1]) {
      return argv[index + 1]!
    }
    if (arg?.startsWith("--key=")) return arg.slice("--key=".length)
    if (arg?.startsWith("--worker=")) return arg.slice("--worker=".length)
  }
  return fallback
}
