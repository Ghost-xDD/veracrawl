import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { AccountAddress, CIS2Contract, ContractAddress, type ConcordiumGRPCWebClient } from "@concordium/web-sdk"
import { decodePaymentSignatureHeader } from "@x402/core/http"
import type { PaymentRequirements } from "@x402/core/types"
import { registryCall } from "../fleet/registry.js"
import { contentDir, PASS_AMOUNT, PASS_ASSET, TESTNET_CAIP2 } from "../edge/config.js"
import { WireError } from "../protocol/errors.js"
import type { TdmPolicy, TdmReceipt } from "../protocol/types.js"
import { assertRequestFresh, publicKeyFromWorker, workerSignatureValid } from "../shared/worker.js"
import type { CrawlEscrowAdapter } from "./escrow.js"
import { loadFleet, type FleetState } from "./fleet.js"
import type { PassKeys } from "./keys.js"
import { signPass } from "./pass.js"
import { buildReceipt } from "./receipt.js"
import { zkpAccepted } from "./zkp.js"

const CIS8004_MODULE = "0e57473715d1c2a364fa626b8783688db32b7fac9d0e2fc97043da91e1a7d3eb"

export type VerifierContext = {
  fleet: FleetState
  feePayer: string
  escrow: CrawlEscrowAdapter
  grpc: ConcordiumGRPCWebClient
  cis2: CIS2Contract
  nonces: Map<string, number>
  passKeys: PassKeys
}

export type ClearResult = {
  pass: string
  receipt: TdmReceipt
}

type AgentView = {
  status: string
  ownerAccount: string
  uri: string
  metadataHash: string
  wallet: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function header(headers: Record<string, string>, name: string): string {
  return headers[name]?.trim() ?? ""
}

function readPolicy(): TdmPolicy {
  const policy = JSON.parse(readFileSync(path.join(contentDir, "tdm-policy.json"), "utf8")) as TdmPolicy
  if (policy.price?.asset !== PASS_ASSET || policy.price.amount !== PASS_AMOUNT) {
    throw new Error("tdm-policy.json is not priced in EURQ.")
  }
  return policy
}

export function servedPolicyHash(): string {
  const bytes = readFileSync(path.join(contentDir, "tdm-policy.json"))
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`
}

function tokenIdHex(agentId: string): string {
  if (!/^\d+$/.test(agentId)) {
    throw new WireError("The company agent id is not a token id.", 403, "OWNERSHIP_VERIFICATION_FAILED")
  }
  const bytes = Buffer.alloc(8)
  bytes.writeBigUInt64LE(BigInt(agentId))
  return bytes.toString("hex")
}

async function readAgent(tokenId: string): Promise<AgentView> {
  let value: unknown
  try {
    value = await registryCall("agent_of", { token_id: tokenId })
  } catch (error) {
    const detail = error instanceof Error ? error.message.slice(0, 180) : ""
    throw new WireError(`The agent registry could not be read. ${detail}`.trim(), 503, "VERIFIER_UNAVAILABLE")
  }
  if (!isRecord(value)) throw new WireError("The agent registry returned no agent.", 503, "VERIFIER_UNAVAILABLE")
  const status = typeof value.status === "string" ? value.status : ""
  const ownerAccount = typeof value.owner_account === "string" ? value.owner_account : ""
  const uri = typeof value.agent_uri === "string" ? value.agent_uri : ""
  const metadataHash = typeof value.metadata_hash_hex === "string"
    ? value.metadata_hash_hex.toLowerCase().replace(/^sha256:/, "")
    : ""
  const wallet = typeof value.agent_wallet === "string" ? value.agent_wallet : ""
  if (!status || !ownerAccount || !uri || !/^[0-9a-f]{64}$/.test(metadataHash)) {
    throw new WireError("The agent registry record is incomplete.", 503, "VERIFIER_UNAVAILABLE")
  }
  return { status, ownerAccount, uri, metadataHash, wallet }
}

async function cardHash(uri: string): Promise<string> {
  let parsed: URL
  try {
    parsed = new URL(uri)
  } catch {
    throw new WireError("The agent card URI is not a URL.", 403, "METADATA_HASH_MISMATCH")
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new WireError("The agent card URI is not an HTTP URL.", 403, "METADATA_HASH_MISMATCH")
  }
  let response: Response
  try {
    response = await fetch(uri, { signal: AbortSignal.timeout(5000) })
  } catch {
    throw new WireError("The agent card could not be fetched.", 403, "METADATA_HASH_MISMATCH")
  }
  if (!response.ok) throw new WireError("The agent card could not be fetched.", 403, "METADATA_HASH_MISMATCH")
  const bytes = Buffer.from(await response.arrayBuffer())
  if (bytes.length === 0 || bytes.length > 1_000_000) {
    throw new WireError("The agent card payload is the wrong size.", 403, "METADATA_HASH_MISMATCH")
  }
  return createHash("sha256").update(bytes).digest("hex")
}

function readClearance(body: unknown): {
  method: string
  path: string
  url: string
  contentSha256: string
  contentType: string
  policyHash: string
  headers: Record<string, string>
} {
  if (!isRecord(body)) throw new WireError("Clearance body is missing.", 400, "INVALID_REQUEST")
  const method = body.method
  const pathname = body.path
  const url = body.url
  const contentSha256 = body.contentSha256
  const contentType = body.contentType
  const policyHash = body.policyHash
  if (method !== "GET" || typeof pathname !== "string" || !pathname.startsWith("/") || pathname.includes(" ")) {
    throw new WireError("Clearance is missing the request path.", 400, "INVALID_REQUEST")
  }
  if (typeof url !== "string" || (!url.startsWith("http://") && !url.startsWith("https://"))) {
    throw new WireError("Clearance is missing the request URL.", 400, "INVALID_REQUEST")
  }
  if (typeof contentSha256 !== "string" || !/^sha256:[0-9a-f]{64}$/.test(contentSha256)) {
    throw new WireError("Clearance is missing the content hash.", 400, "INVALID_REQUEST")
  }
  if (typeof contentType !== "string" || contentType.length === 0 || contentType.length > 120) {
    throw new WireError("Clearance is missing the content type.", 400, "INVALID_REQUEST")
  }
  if (typeof policyHash !== "string" || !/^sha256:[0-9a-f]{64}$/.test(policyHash)) {
    throw new WireError("Clearance is missing the policy hash.", 400, "INVALID_REQUEST")
  }
  if (!isRecord(body.headers)) throw new WireError("Clearance is missing request headers.", 400, "INVALID_REQUEST")
  const headers: Record<string, string> = {}
  for (const [key, value] of Object.entries(body.headers)) {
    if (typeof value === "string") headers[key.toLowerCase()] = value
  }
  return { method, path: pathname, url, contentSha256, contentType, policyHash, headers }
}

export function bootFleet(): FleetState {
  return loadFleet()
}

export async function clearRequest(body: unknown, ctx: VerifierContext): Promise<ClearResult> {
  const request = readClearance(body)
  const policy = readPolicy()
  const policyHash = servedPolicyHash()
  if (request.policyHash !== policyHash) {
    throw new WireError("The policy hash does not match the served policy.", 400, "INVALID_REQUEST")
  }

  const workerKeyId = header(request.headers, "x-veracrawl-worker-key")
  const timestamp = header(request.headers, "x-veracrawl-timestamp")
  const nonce = header(request.headers, "x-veracrawl-nonce")
  const signature = header(request.headers, "x-veracrawl-sig")
  const agentId = header(request.headers, "x-veracrawl-agent-id")
  if (!workerKeyId || !timestamp || !nonce || !signature || !agentId) {
    throw new WireError("Clearance is missing the worker signature headers.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (agentId !== ctx.fleet.company.agentId) {
    throw new WireError("The worker is not bound to this company agent.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  if (!publicKeyFromWorker(workerKeyId) || !/^[0-9a-fA-F]{130}$/.test(signature)) {
    throw new WireError("The worker signature is not a 65-byte hex string.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (!workerSignatureValid(workerKeyId, request.method, request.path, timestamp, nonce, signature)) {
    throw new WireError("The worker signature does not match the worker key.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  assertRequestFresh(timestamp, nonce, ctx.nonces)

  const info = await ctx.grpc.getInstanceInfo(ContractAddress.create(12802, 0))
  if (info.sourceModule.toString().toLowerCase() !== CIS8004_MODULE) {
    throw new WireError("CIS-8004 module reference does not match the testnet deployment.", 500, "REGISTRY_CONTRACT_MISMATCH")
  }

  const company = await readAgent(ctx.fleet.company.agentId)
  if (company.status.toLowerCase() !== "active") {
    throw new WireError("The company agent is not active.", 403, "AGENT_NOT_ACTIVE")
  }
  if (company.ownerAccount !== ctx.fleet.company.ownerAccount) {
    throw new WireError("The company agent is not held by the fleet owner.", 403, "OWNERSHIP_VERIFICATION_FAILED")
  }
  const balance = await ctx.cis2.balanceOf({
    tokenId: tokenIdHex(ctx.fleet.company.agentId),
    address: AccountAddress.fromBase58(company.ownerAccount),
  })
  if (balance !== 1n) {
    throw new WireError("The company account does not hold the agent NFT.", 403, "OWNERSHIP_VERIFICATION_FAILED")
  }
  const fetched = await cardHash(company.uri)
  if (fetched !== company.metadataHash) {
    throw new WireError("The agent card hash does not match the chain.", 403, "METADATA_HASH_MISMATCH")
  }

  const publicKey = publicKeyFromWorker(workerKeyId)
  if (!publicKey) throw new WireError("The worker key id is not a secp256k1 key.", 400, "INVALID_SIGNATURE_FORMAT")
  let binding: unknown
  try {
    binding = await registryCall("owner_of_key", {
      external_key: {
        namespace: "eip155:1",
        key_type: "secp256k1-uncompressed",
        public_key_hex: publicKey,
      },
    })
  } catch {
    throw new WireError("The worker key is not bound in CIS-8.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  if (!isRecord(binding)) throw new WireError("The worker key is not bound in CIS-8.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  const boundOwner = typeof binding.owner === "string" ? binding.owner : typeof binding.owner_account === "string" ? binding.owner_account : ""
  const boundStatus = typeof binding.status === "string" ? binding.status : ""
  if (boundStatus.toLowerCase() !== "active" || boundOwner !== ctx.fleet.company.ownerAccount) {
    throw new WireError("The worker key is revoked or bound to another account.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }

  const publisher = await readAgent(ctx.fleet.publisher.agentId)
  if (!publisher.wallet || publisher.wallet !== ctx.fleet.publisher.royaltyWallet) {
    throw new WireError("The publisher agentWallet does not match the royalty account.", 400, "ROYALTY_WALLET_MISMATCH")
  }

  const paymentHeader = header(request.headers, "payment-signature")
  const proof = header(request.headers, "x-zkp-proof")
  let clearanceMode: "x402_sponsored_eurq" | "web3id_zkp"
  let settlementTxHash: string | null = null

  if (paymentHeader) {
    let payment
    try {
      payment = decodePaymentSignatureHeader(paymentHeader)
    } catch {
      throw new WireError("PAYMENT-SIGNATURE could not be read.", 402, "PAYMENT_SETTLEMENT_FAILED")
    }
    const accepted = payment.accepted
    if (payment.x402Version !== 2 || !accepted || !payment.payload) {
      throw new WireError("PAYMENT-SIGNATURE is not an x402 version 2 payload.", 402, "PAYMENT_SETTLEMENT_FAILED")
    }
    if (accepted.payTo !== publisher.wallet) {
      throw new WireError("The payment recipient is not the publisher agentWallet.", 400, "ROYALTY_WALLET_MISMATCH")
    }
    if (accepted.scheme !== "exact" || accepted.network !== TESTNET_CAIP2 || accepted.asset !== PASS_ASSET || accepted.amount !== PASS_AMOUNT) {
      throw new WireError("The payment does not match the EURQ crawl price.", 402, "PAYMENT_SETTLEMENT_FAILED")
    }
    if (accepted.extra?.feePayer !== ctx.feePayer) {
      throw new WireError("The payment sponsor does not match the facilitator.", 402, "PAYMENT_SETTLEMENT_FAILED")
    }
    const requirements: PaymentRequirements = accepted
    const verified = await ctx.escrow.verifyPaymentProof(payment, requirements)
    if (!verified.ok) {
      throw new WireError(verified.reason, 402, "PAYMENT_SETTLEMENT_FAILED")
    }
    const settled = await ctx.escrow.settleOrClaim(payment, requirements)
    settlementTxHash = settled.txHash
    clearanceMode = "x402_sponsored_eurq"
    console.log(`settled ${settlementTxHash}`)
  } else if (proof) {
    const accepted = await zkpAccepted(proof)
    if (!accepted) throw new WireError("The Web3 ID proof was not accepted.", 403, "ZKP_VERIFICATION_FAILED")
    clearanceMode = "web3id_zkp"
    console.log("cleared web3id_zkp")
  } else {
    throw new WireError("Clearance needs a payment or a Web3 ID proof.", 402, "PAYMENT_OR_ZKP_REQUIRED")
  }

  const signed = await signPass(ctx.passKeys, {
    publisherDid: ctx.fleet.publisher.did,
    workerKeyId,
    agentId: ctx.fleet.company.agentId,
    ownerAccount: ctx.fleet.company.ownerAccount,
    clearanceMode,
    settlementTxHash,
    tdmPolicyHash: policyHash,
    quotaMax: policy.price.quotaRequests,
    ttlSeconds: policy.price.ttlSeconds,
  })
  const receipt = buildReceipt(ctx.passKeys.seed, {
    url: request.url,
    contentType: request.contentType,
    contentSha256: request.contentSha256,
    publisherDid: ctx.fleet.publisher.did,
    publisherRoyaltyWallet: publisher.wallet,
    tdmPolicyHash: policyHash,
    crawlerAgentId: ctx.fleet.company.agentId,
    workerKeyId,
    clearanceMode,
    settlementTxHash,
  })
  return { pass: signed.token, receipt }
}
