import { appendFileSync, readFileSync } from "node:fs"
import type { Request, Response } from "express"
import { WireError } from "../protocol/errors.js"
import type { TdmPolicy, TdmReceipt } from "../protocol/types.js"
import { assertRequestFresh, workerSignatureValid } from "../shared/worker.js"
import { sha256Prefixed } from "./hash.js"
import { absolutePolicyUrl, challengeFor } from "./challenge.js"
import type { EdgeSettings } from "./config.js"
import { openPassKeys, type PassKeys } from "../verifier/keys.js"
import { verifyPassSync, type CrawlPassClaims } from "../verifier/pass.js"
import { buildReceipt } from "../verifier/receipt.js"

export type GateState = {
  quota: Map<string, number>
  nonces: Map<string, number>
  keys: Promise<PassKeys> | null
  ready: PassKeys | null
}

export function createGateState(): GateState {
  return { quota: new Map(), nonces: new Map(), keys: null, ready: null }
}

function keysFor(settings: EdgeSettings, state: GateState): Promise<PassKeys> {
  if (!settings.passPublicJwk || !settings.passPrivateJwk) {
    return Promise.reject(new WireError("The edge has no pass signing key. Start the verifier first.", 503, "VERIFIER_UNAVAILABLE"))
  }
  state.keys ??= openPassKeys(settings.passPublicJwk, settings.passPrivateJwk)
  return state.keys
}

function header(req: Request, name: string): string {
  return req.get(name)?.trim() ?? ""
}

function forwardedHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {}
  for (const name of [
    "payment-signature",
    "x-zkp-proof",
    "x-veracrawl-agent-id",
    "x-veracrawl-worker-key",
    "x-veracrawl-timestamp",
    "x-veracrawl-nonce",
    "x-veracrawl-sig",
  ]) {
    const value = req.get(name)
    if (value) headers[name] = value
  }
  return headers
}

function isReceipt(value: unknown): value is TdmReceipt {
  if (!value || typeof value !== "object") return false
  const receipt = value as TdmReceipt
  return typeof receipt.receiptId === "string"
    && typeof receipt.publisherSignature === "string"
    && !!receipt.resource
    && typeof receipt.resource.contentSha256 === "string"
    && !!receipt.authorization
    && typeof receipt.authorization.workerKeyId === "string"
}

function remember(settings: EdgeSettings, receipt: TdmReceipt) {
  settings.receipts.push(receipt)
  if (settings.receipts.length > 20) settings.receipts.splice(0, settings.receipts.length - 20)
  appendFileSync(settings.receiptsPath, `${JSON.stringify(receipt)}\n`)
}

function sendCleared(res: Response, body: Buffer, type: string, pass: string, receipt: TdmReceipt, checkMs?: number) {
  res.status(200)
  res.set("Cache-Control", "no-store")
  res.set("X-VERACRAWL-PASS", pass)
  res.set("X-Concordium-TDM-Receipt", Buffer.from(JSON.stringify(receipt), "utf8").toString("base64url"))
  if (checkMs !== undefined) res.set("X-Veracrawl-Check-Ms", checkMs.toFixed(3))
  res.type(type).send(body)
}

function bindPass(claims: CrawlPassClaims, req: Request, settings: EdgeSettings, policyHash: string, revoked: Set<string>) {
  const workerKeyId = header(req, "x-veracrawl-worker-key")
  const agentId = header(req, "x-veracrawl-agent-id")
  const timestamp = header(req, "x-veracrawl-timestamp")
  const nonce = header(req, "x-veracrawl-nonce")
  const signature = header(req, "x-veracrawl-sig")
  if (!workerKeyId || !agentId || !timestamp || !nonce || !signature) {
    throw new WireError("The request is missing the worker signature headers.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (workerKeyId !== claims.sub || agentId !== claims.agentId || claims.agentId !== settings.company.agentId) {
    throw new WireError("The worker key is not the subject of this CrawlPass.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  if (claims.iss !== settings.publisher.did || claims.tdmPolicyHash !== policyHash) {
    throw new WireError("The CrawlPass is for a different publisher or policy.", 403, "METADATA_HASH_MISMATCH")
  }
  if (!/^[0-9a-fA-F]{130}$/.test(signature)) {
    throw new WireError("The worker signature is not a 65-byte hex string.", 400, "INVALID_SIGNATURE_FORMAT")
  }
  if (!workerSignatureValid(workerKeyId, req.method, req.path, timestamp, nonce, signature)) {
    throw new WireError("The worker signature does not match the CrawlPass key.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  if (revoked.has(claims.sub)) {
    throw new WireError("This worker key is revoked.", 403, "WORKER_KEY_REVOKED_OR_UNBOUND")
  }
  return { workerKeyId, timestamp, nonce }
}

function acceptReceipt(receipt: TdmReceipt, expected: {
  url: string
  contentSha256: string
  contentType: string
    policyHash: string
    did: string
    royaltyWallet: string
    workerKeyId: string
  settlementTxHash: string | null
}) {
  if (receipt.resource.url !== expected.url || receipt.resource.contentSha256 !== expected.contentSha256 || receipt.resource.contentType !== expected.contentType) {
    throw new WireError("The receipt does not match the body that would be served.", 502, "MALFORMED_RESPONSE")
  }
  if (receipt.authorization.tdmPolicyHash !== expected.policyHash || receipt.authorization.publisherDid !== expected.did || receipt.authorization.publisherRoyaltyWallet !== expected.royaltyWallet) {
    throw new WireError("The receipt does not match this publisher.", 502, "MALFORMED_RESPONSE")
  }
  if (receipt.authorization.workerKeyId !== expected.workerKeyId || (receipt.authorization.settlementTxHash ?? null) !== expected.settlementTxHash) {
    throw new WireError("The receipt does not match the CrawlPass.", 502, "MALFORMED_RESPONSE")
  }
  if (!receipt.publisherSignature.startsWith("ed25519:")) {
    throw new WireError("The receipt has no publisher signature.", 502, "MALFORMED_RESPONSE")
  }
}

export async function serveProtected(
  req: Request,
  res: Response,
  settings: EdgeSettings,
  state: GateState,
  policy: TdmPolicy,
  policyHash: string,
  revoked: Set<string>,
  file: string,
  type: string,
) {
  const passHeader = header(req, "x-veracrawl-pass")
  const payment = header(req, "payment-signature")
  const proof = header(req, "x-zkp-proof")
  if (!passHeader && !payment && !proof) {
    res.set("Cache-Control", "no-store")
    res.status(402).json(challengeFor(settings, policy, policyHash, req.path, absolutePolicyUrl(req.protocol, req.get("host"))))
    return
  }
  if (!settings.verifierUrl) {
    throw new WireError("The verifier is not configured. The edge will not invent a CrawlPass.", 503, "VERIFIER_UNAVAILABLE")
  }

  const body = readFileSync(file)
  const contentSha256 = sha256Prefixed(body)
  const url = `${req.protocol}://${req.get("host")}${req.path}`

  if (passHeader && !payment && !proof) {
    if (!state.ready) state.ready = await keysFor(settings, state)
    const keys = state.ready
    const started = performance.now()
    const claims = verifyPassSync(passHeader, keys)
    bindPass(claims, req, settings, policyHash, revoked)
    assertRequestFresh(header(req, "x-veracrawl-timestamp"), header(req, "x-veracrawl-nonce"), state.nonces)
    const used = state.quota.get(claims.jti) ?? 0
    if (used >= claims.quotaMax) {
      throw new WireError("The CrawlPass quota is spent.", 402, "PAYMENT_OR_ZKP_REQUIRED")
    }
    state.quota.set(claims.jti, used + 1)
    const checkMs = performance.now() - started
    const receipt = buildReceipt(keys.seed, {
      url,
      contentType: type,
      contentSha256,
      publisherDid: settings.publisher.did,
      publisherRoyaltyWallet: settings.publisher.royaltyWallet,
      tdmPolicyHash: policyHash,
      crawlerAgentId: claims.agentId,
      workerKeyId: claims.sub,
      clearanceMode: claims.clearanceMode,
      settlementTxHash: claims.settlementTxHash,
    })
    remember(settings, receipt)
    sendCleared(res, body, type, passHeader, receipt, checkMs)
    return
  }

  let response: globalThis.Response
  try {
    response = await fetch(`${settings.verifierUrl.replace(/\/$/, "")}/internal/clear`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        method: req.method,
        path: req.path,
        url,
        contentSha256,
        contentType: type,
        policyHash,
        headers: forwardedHeaders(req),
      }),
      signal: AbortSignal.timeout(90_000),
    })
  } catch {
    throw new WireError("Clearance headers are not settled on the edge. Stopped before serving the body.", 503, "VERIFIER_UNAVAILABLE")
  }
  const text = await response.text()
  let parsed: unknown = null
  try {
    parsed = JSON.parse(text)
  } catch {
    parsed = null
  }
  if (!response.ok || !parsed || typeof parsed !== "object") {
    const record = parsed && typeof parsed === "object" ? parsed as { error?: string; message?: string } : {}
    throw new WireError(record.message || "The verifier rejected clearance.", response.ok ? 502 : response.status, record.error || "VERIFIER_UNAVAILABLE")
  }
  const result = parsed as { pass?: unknown; receipt?: unknown }
  if (typeof result.pass !== "string" || !isReceipt(result.receipt)) {
    throw new WireError("The verifier response is missing the pass or the receipt.", 502, "MALFORMED_RESPONSE")
  }
  const keys = await keysFor(settings, state)
  state.ready = keys
  const claims = verifyPassSync(result.pass, keys)
  bindPass(claims, req, settings, policyHash, revoked)
  acceptReceipt(result.receipt, {
    url,
    contentSha256,
    contentType: type,
    policyHash,
    did: settings.publisher.did,
    royaltyWallet: settings.publisher.royaltyWallet,
    workerKeyId: claims.sub,
    settlementTxHash: claims.settlementTxHash,
  })
  state.quota.set(claims.jti, 1)
  remember(settings, result.receipt)
  sendCleared(res, body, type, result.pass, result.receipt)
}
