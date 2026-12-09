import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { AccountAddress, buildBasicAccountSigner } from "@concordium/web-sdk"
import { ExactConcordiumScheme } from "@x402/concordium/exact/client"
import { encodePaymentSignatureHeader } from "@x402/core/http"
import type { PaymentRequirements } from "@x402/core/types"
import { PASS_AMOUNT, PASS_ASSET } from "../edge/config.js"
import { accountSigningKey, createClient, locateAccounts, walletFromSeed } from "../fleet/chain.js"
import { fleetKeysPath, loadProjectEnv, readFleetStateText, repoRoot, requireEnv } from "../fleet/env.js"
import { personalSign } from "../fleet/workers.js"
import { decodeReceiptHeader, parseChallenge, WireError, type ClearanceMode, type TdmReceipt } from "../protocol/index.js"
import { requestSignaturePayload } from "../protocol/format.js"

export type WorkerAlias = "worker-alpha" | "worker-rogue"
export type CrawlMode = "commercial_x402" | "academic_zkp"

export type CrawlFetchOptions = {
  url: string
  workerAlias?: WorkerAlias
  mode?: CrawlMode
  fresh?: boolean
  cachePath?: string
  receiptsPath?: string
}

export type CrawlFetchResult = {
  status: number
  url: string
  contentType: string
  body: string
  passId: string
  passToken: string
  cachedPassUsed: boolean
  checkMs: number | null
  roundtripMs: number
  clearanceMode: ClearanceMode
  receipt: TdmReceipt
}

type StoredWorker = {
  alias: string
  privateKeyHex: string
  workerKeyId: string
}

type CachedPass = {
  token: string
  jti: string
  exp: number
}

const defaultCachePath = path.join(repoRoot, ".veracrawl-passes.json")

export function scrubSecrets(message: string, extra: string[] = []): string {
  loadProjectEnv()
  const candidates = [process.env.WALLET_SEED ?? "", process.env.ZKP_PROOF ?? "", process.env.FACILITATOR_API_KEY ?? "", ...extra]
  let cleaned = message
  for (const secret of candidates) {
    if (secret && secret.length >= 6) cleaned = cleaned.split(secret).join("[redacted]")
  }
  return cleaned.slice(0, 600)
}

export function loadWorkerKey(alias: WorkerAlias = "worker-alpha"): StoredWorker {
  const parsed = JSON.parse(readFileSync(fleetKeysPath, "utf8")) as {
    workers?: Array<{ alias?: string; privateKeyHex?: string; workerKeyId?: string }>
  }
  const worker = parsed.workers?.find((item) => item.alias === alias)
  if (!worker?.privateKeyHex || !worker.workerKeyId) {
    throw new Error(`fleet-keys.json is missing ${alias}.`)
  }
  return { alias, privateKeyHex: worker.privateKeyHex, workerKeyId: worker.workerKeyId }
}

export function loadCompanyAgentId(): string {
  const raw = readFleetStateText()
  if (!raw) throw new Error("fleet-state.json (or FLEET_STATE_JSON) is missing.")
  const fleet = JSON.parse(raw) as { company?: { agentId?: string } }
  const agentId = fleet.company?.agentId?.trim()
  if (!agentId) throw new Error("fleet-state.json has no company agentId.")
  return agentId
}

export function signedWorkerHeaders(worker: StoredWorker, method: string, pathname: string, agentId: string): Record<string, string> {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = crypto.randomUUID()
  const signature = personalSign(worker.privateKeyHex, Buffer.from(requestSignaturePayload(method, pathname, timestamp, nonce)))
  return {
    "x-veracrawl-agent-id": agentId,
    "x-veracrawl-worker-key": worker.workerKeyId,
    "x-veracrawl-timestamp": timestamp,
    "x-veracrawl-nonce": nonce,
    "x-veracrawl-sig": signature,
  }
}

export function decodePassClaims(token: string): { jti: string; exp: number } {
  const parts = token.split(".")
  if (parts.length !== 3 || !parts[1]) return { jti: "unknown", exp: 0 }
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as { jti?: unknown; exp?: unknown }
    return {
      jti: typeof payload.jti === "string" ? payload.jti : "unknown",
      exp: typeof payload.exp === "number" ? payload.exp : 0,
    }
  } catch {
    return { jti: "unknown", exp: 0 }
  }
}

function readPassCache(cachePath: string): Record<string, CachedPass> {
  if (!existsSync(cachePath)) return {}
  try {
    const parsed: unknown = JSON.parse(readFileSync(cachePath, "utf8"))
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as Record<string, CachedPass>
  } catch {
    return {}
  }
}

function writePassCache(cachePath: string, cache: Record<string, CachedPass>) {
  writeFileSync(cachePath, JSON.stringify(cache, null, 2), { mode: 0o600 })
}

function cacheKey(origin: string, workerKeyId: string, mode: CrawlMode): string {
  return `${origin}|${workerKeyId}|${mode}`
}

function getCachedPass(cachePath: string, key: string): CachedPass | null {
  const cache = readPassCache(cachePath)
  const entry = cache[key]
  if (!entry?.token) return null
  if (entry.exp > 0 && entry.exp <= Math.floor(Date.now() / 1000) + 15) {
    delete cache[key]
    writePassCache(cachePath, cache)
    return null
  }
  return entry
}

function setCachedPass(cachePath: string, key: string, token: string): CachedPass {
  const { jti, exp } = decodePassClaims(token)
  const entry = { token, jti, exp }
  const cache = readPassCache(cachePath)
  cache[key] = entry
  writePassCache(cachePath, cache)
  return entry
}

function clearCachedPass(cachePath: string, key: string) {
  const cache = readPassCache(cachePath)
  if (key in cache) {
    delete cache[key]
    writePassCache(cachePath, cache)
  }
}

function appendReceiptIfNew(receipt: TdmReceipt, customPath?: string) {
  const target = customPath ?? (process.env.AUDIT_RECEIPTS?.trim() || path.join(repoRoot, "audit-receipts.jsonl"))
  if (existsSync(target)) {
    const content = readFileSync(target, "utf8")
    if (content.includes(`"${receipt.receiptId}"`)) return
  }
  appendFileSync(target, `${JSON.stringify(receipt)}\n`)
}

function parseErrorResponse(status: number, raw: string): WireError {
  try {
    const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown }
    const code = typeof parsed.error === "string" ? parsed.error : "HTTP_ERROR"
    const message = typeof parsed.message === "string" ? parsed.message : raw.slice(0, 200)
    return new WireError(`${status} ${code}: ${message}`, status, code)
  } catch {
    return new WireError(`HTTP ${status}: ${raw.slice(0, 200)}`, status, "HTTP_ERROR")
  }
}

async function buildCommercialPaymentHeader(targetUrl: string): Promise<{ paymentHeader: string; royaltyWallet: string; signingSecret: string }> {
  const unpaid = await fetch(targetUrl, { signal: AbortSignal.timeout(15_000) })
  const unpaidText = await unpaid.text()
  if (unpaid.status !== 402) {
    throw parseErrorResponse(unpaid.status, unpaidText)
  }
  const challenge = parseChallenge(JSON.parse(unpaidText))
  if (challenge.x402.asset !== PASS_ASSET || challenge.x402.amount !== PASS_AMOUNT) {
    throw new Error(`The gate is priced at ${challenge.x402.amount} ${challenge.x402.asset}, not ${PASS_AMOUNT} ${PASS_ASSET}.`)
  }
  if (!challenge.x402.extra.feePayer) {
    throw new Error("The 402 body has no fee payer. Start the verifier, then the edge.")
  }

  const seed = requireEnv("WALLET_SEED")
  const crawlerAddress = requireEnv("CRAWLER_PAYMENT_ADDRESS")
  const client = createClient()
  const wallet = walletFromSeed(seed)
  const located = await locateAccounts(client, wallet, [crawlerAddress])
  const account = located.get(crawlerAddress)
  if (!account) throw new Error("WALLET_SEED does not control CRAWLER_PAYMENT_ADDRESS.")

  const signingSecret = Buffer.from(accountSigningKey(wallet, account)).toString("hex")
  const scheme = new ExactConcordiumScheme({
    accountAddress: AccountAddress.fromBase58(account.address),
    signer: buildBasicAccountSigner(signingSecret),
  })
  const requirements: PaymentRequirements = {
    scheme: challenge.x402.scheme,
    network: challenge.x402.network as PaymentRequirements["network"],
    asset: challenge.x402.asset,
    amount: challenge.x402.amount,
    payTo: challenge.x402.payTo,
    maxTimeoutSeconds: challenge.x402.maxTimeoutSeconds,
    extra: { feePayer: challenge.x402.extra.feePayer },
  }
  const created = await scheme.createPaymentPayload(2, requirements)
  const paymentHeader = encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: requirements,
    payload: created.payload,
    resource: { url: targetUrl, description: "VeraCrawl crawl license", mimeType: "text/html" },
  })
  return { paymentHeader, royaltyWallet: challenge.x402.payTo, signingSecret }
}

export async function verifiedCrawlFetch(options: CrawlFetchOptions): Promise<CrawlFetchResult> {
  loadProjectEnv()
  const parsed = new URL(options.url)
  const workerAlias = options.workerAlias ?? "worker-alpha"
  const mode = options.mode ?? "commercial_x402"
  const cachePath = options.cachePath ?? defaultCachePath
  const worker = loadWorkerKey(workerAlias)
  const companyAgentId = loadCompanyAgentId()
  const key = cacheKey(parsed.origin, worker.workerKeyId, mode)

  if (!options.fresh) {
    const cached = getCachedPass(cachePath, key)
    if (cached) {
      const started = performance.now()
      const response = await fetch(parsed.toString(), {
        headers: {
          ...signedWorkerHeaders(worker, "GET", parsed.pathname, companyAgentId),
          "x-veracrawl-pass": cached.token,
        },
        signal: AbortSignal.timeout(20_000),
      })
      const roundtripMs = performance.now() - started
      const body = await response.text()
      if (response.status === 200) {
        const receipt = decodeReceiptHeader(response.headers.get("x-concordium-tdm-receipt"))
        if (!receipt) throw new Error("Cleared response did not include X-Concordium-TDM-Receipt.")
        appendReceiptIfNew(receipt, options.receiptsPath)
        const checkRaw = response.headers.get("x-veracrawl-check-ms")
        const checkMs = checkRaw !== null && Number.isFinite(Number(checkRaw)) ? Number(checkRaw) : null
        return {
          status: 200,
          url: parsed.toString(),
          contentType: response.headers.get("content-type") ?? "text/plain",
          body,
          passId: cached.jti,
          passToken: cached.token,
          cachedPassUsed: true,
          checkMs,
          roundtripMs,
          clearanceMode: receipt.authorization.clearanceMode,
          receipt,
        }
      }
      if (response.status === 402) {
        clearCachedPass(cachePath, key)
      } else {
        throw parseErrorResponse(response.status, body)
      }
    }
  }

  let clearanceHeaders: Record<string, string>
  let signingSecret = ""
  if (mode === "academic_zkp") {
    const proof = requireEnv("ZKP_PROOF")
    clearanceHeaders = { "x-zkp-proof": proof }
  } else {
    const built = await buildCommercialPaymentHeader(parsed.toString())
    signingSecret = built.signingSecret
    clearanceHeaders = { "payment-signature": built.paymentHeader }
  }

  try {
    const started = performance.now()
    const response = await fetch(parsed.toString(), {
      headers: {
        ...signedWorkerHeaders(worker, "GET", parsed.pathname, companyAgentId),
        ...clearanceHeaders,
      },
      signal: AbortSignal.timeout(120_000),
    })
    const roundtripMs = performance.now() - started
    const body = await response.text()
    if (response.status !== 200) {
      throw parseErrorResponse(response.status, body)
    }
    const passToken = response.headers.get("x-veracrawl-pass")
    const receipt = decodeReceiptHeader(response.headers.get("x-concordium-tdm-receipt"))
    if (!passToken || !receipt) {
      throw new Error("Cleared response did not include X-VERACRAWL-PASS or X-Concordium-TDM-Receipt.")
    }
    const saved = setCachedPass(cachePath, key, passToken)
    appendReceiptIfNew(receipt, options.receiptsPath)
    const checkRaw = response.headers.get("x-veracrawl-check-ms")
    const checkMs = checkRaw !== null && Number.isFinite(Number(checkRaw)) ? Number(checkRaw) : null
    return {
      status: 200,
      url: parsed.toString(),
      contentType: response.headers.get("content-type") ?? "text/plain",
      body,
      passId: saved.jti,
      passToken,
      cachedPassUsed: false,
      checkMs,
      roundtripMs,
      clearanceMode: receipt.authorization.clearanceMode,
      receipt,
    }
  } catch (error) {
    if (error instanceof WireError) {
      throw new WireError(scrubSecrets(error.message, signingSecret ? [signingSecret] : []), error.status, error.code)
    }
    throw new Error(scrubSecrets(error instanceof Error ? error.message : "Crawl failed.", signingSecret ? [signingSecret] : []))
  }
}

export async function accountLine(client: ReturnType<typeof createClient>, address: string): Promise<string> {
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address))
  const tokens = info.accountTokens.map((token) => `${token.id.toString()}=${token.state.balance.toString()}`).join(", ") || "none"
  return `CCD ${info.accountAmount.toString()} tokens ${tokens}`
}

export async function accountEurqBalance(client: ReturnType<typeof createClient>, address: string): Promise<{ ccdMicro: bigint; eurqAtomic: bigint }> {
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address))
  const eurq = info.accountTokens.find((token) => token.id.toString() === PASS_ASSET)
  return {
    ccdMicro: info.accountAmount.microCcdAmount,
    eurqAtomic: eurq ? BigInt(eurq.state.balance.toString()) : 0n,
  }
}
