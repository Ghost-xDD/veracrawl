import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import type { JWK } from "jose"
import type { TdmReceipt, WorkerStatus } from "../protocol/types"
import { createDomainVerifier, type DomainMode } from "./domain"

export const TESTNET_CAIP2 = "ccd:4221332d34e1694168c2a0c0b3fd0f27"
export const PASS_ASSET = "EURQ"
export const PASS_AMOUNT = "20000"
export const FACILITATOR_URL = "https://x402-facilitator.testnet.concordium.com"

const edgeDir = path.dirname(fileURLToPath(import.meta.url))

export const contentDir = path.join(edgeDir, "content")
export const distDir = path.resolve(edgeDir, "../dist/web")

export type WorkerRecord = {
  alias: string
  workerKeyId: string
  status: WorkerStatus
}

export type EdgePublisher = {
  name: string
  did: string
  agentId: string
  ownerAccount: string
  royaltyWallet: string
  domainVerified: boolean
  domainDetail: string
}

export type EdgeSettings = {
  contentDir: string
  publisher: EdgePublisher
  company: { agentId: string; ownerAccount: string }
  workers: WorkerRecord[]
  feePayer: string | null
  receipts: TdmReceipt[]
  receiptsPath: string
  verifierUrl: string | null
  facilitatorUrl: string
  network: string
  grpc: "ok" | "down" | "unknown"
  passPublicJwk: JWK | null
  passPrivateJwk: JWK | null
}

const samplePublisher = {
  name: "Northline Archive",
  did: "did:ccd:testnet:sample-publisher-owner",
  agentId: "pending-register",
  ownerAccount: "sample-publisher-owner",
  royaltyWallet: "sample-publisher-royalty",
}

type FleetFile = {
  publisher?: Partial<typeof samplePublisher>
  company?: { agentId?: string; ownerAccount?: string }
  workers?: WorkerRecord[]
  feePayer?: string | null
}

export type LoadSettingsOptions = {
  fleetStatePath?: string
  receiptsPath?: string
  receipts?: TdmReceipt[]
  domainMode?: DomainMode
  feePayer?: string | null
  verifierUrl?: string | null
  grpc?: EdgeSettings["grpc"]
  passPublicJwk?: JWK | null
  passPrivateJwk?: JWK | null
}

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, "utf8")) as T
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

export function readDomainMode(override?: DomainMode): DomainMode {
  const mode = (override ?? process.env.DOMAIN_VERIFIER ?? process.env.DOMAIN_MODE ?? "dns_well_known").trim() || "dns_well_known"
  if (mode !== "dns_well_known" && mode !== "concordium_vcdc") {
    throw new Error(`Unknown domain verifier ${mode}.`)
  }
  return mode
}

function readWorkers(value: WorkerRecord[] | undefined): WorkerRecord[] {
  if (!value) return []
  return value.map((worker) => {
    if (!worker || !worker.alias || !worker.workerKeyId || (worker.status !== "active" && worker.status !== "revoked")) {
      throw new Error("fleet-state.json has a worker missing alias, workerKeyId, or status.")
    }
    return { alias: worker.alias, workerKeyId: worker.workerKeyId, status: worker.status }
  })
}

function loadReceipts(file: string): TdmReceipt[] {
  if (!existsSync(file)) return []
  const receipts: TdmReceipt[] = []
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim()
    if (!trimmed) continue
    try {
      const value: unknown = JSON.parse(trimmed)
      if (!isRecord(value) || typeof value.receiptId !== "string" || !isRecord(value.authorization)) continue
      receipts.push(value as TdmReceipt)
    } catch {
      // A torn line must not stop the gate from booting.
    }
  }
  return receipts.slice(-20)
}

export function loadSettings(options: LoadSettingsOptions = {}): EdgeSettings {
  const verifier = createDomainVerifier(readDomainMode(options.domainMode))
  const fleetPath = options.fleetStatePath ?? (process.env.FLEET_STATE?.trim() || path.resolve(edgeDir, "../fleet-state.json"))
  const fleetExists = existsSync(fleetPath)
  const fleet = fleetExists ? readJson<FleetFile>(fleetPath) : null
  const card = readJson<{ did?: string; agentId?: string }>(path.join(contentDir, "publisher-agent-card.json"))
  const publisher = {
    name: fleet?.publisher?.name || samplePublisher.name,
    did: fleet?.publisher?.did || samplePublisher.did,
    agentId: fleet?.publisher?.agentId || samplePublisher.agentId,
    ownerAccount: fleet?.publisher?.ownerAccount || samplePublisher.ownerAccount,
    royaltyWallet: fleet?.publisher?.royaltyWallet || samplePublisher.royaltyWallet,
  }

  let domainVerified = false
  let domainDetail = fleetExists
    ? "fleet-state.json has no publisher did and agentId yet. The gate still returns 402."
    : "fleet-state.json is not present yet. The gate still returns 402."
  const fleetDid = fleet?.publisher?.did?.trim() ?? ""
  const fleetAgentId = fleet?.publisher?.agentId?.trim() ?? ""
  if (fleetDid && fleetAgentId) {
    domainVerified = verifier.verify(card, { did: fleetDid, agentId: fleetAgentId })
    if (!domainVerified) {
      throw new Error("Publisher agent card did and agentId do not match fleet-state.json.")
    }
    domainDetail = "Agent card did and agentId match fleet-state.json."
  }

  const feePayer = options.feePayer !== undefined
    ? options.feePayer
    : fleet && "feePayer" in fleet
      ? fleet.feePayer ?? null
      : process.env.FEE_PAYER || null

  const receiptsPath = options.receiptsPath ?? (process.env.AUDIT_RECEIPTS?.trim() || path.resolve(edgeDir, "../audit-receipts.jsonl"))

  return {
    contentDir,
    publisher: { ...publisher, domainVerified, domainDetail },
    company: {
      agentId: fleet?.company?.agentId || "pending-register",
      ownerAccount: fleet?.company?.ownerAccount || "sample-company-owner",
    },
    workers: readWorkers(fleet?.workers),
    feePayer,
    receipts: options.receipts ?? loadReceipts(receiptsPath),
    receiptsPath,
    verifierUrl: options.verifierUrl !== undefined ? options.verifierUrl : process.env.VERIFIER_URL?.trim() || null,
    facilitatorUrl: process.env.FACILITATOR_URL || FACILITATOR_URL,
    network: TESTNET_CAIP2,
    grpc: options.grpc ?? "unknown",
    passPublicJwk: options.passPublicJwk ?? null,
    passPrivateJwk: options.passPrivateJwk ?? null,
  }
}
