import { readFileSync } from "node:fs"
import { AccountAddress, buildBasicAccountSigner } from "@concordium/web-sdk"
import { ExactConcordiumScheme } from "@x402/concordium/exact/client"
import { encodePaymentSignatureHeader } from "@x402/core/http"
import type { PaymentRequirements } from "@x402/core/types"
import { accountSigningKey, createClient, locateAccounts, walletFromSeed } from "../fleet/chain.js"
import { fleetKeysPath, fleetStatePath, requireEnv } from "../fleet/env.js"
import { PASS_AMOUNT, PASS_ASSET } from "../edge/config.js"
import { personalSign } from "../fleet/workers.js"
import { decodeReceiptHeader, parseChallenge, resourcePath, DEMO_RESOURCES } from "../protocol/index.js"
import { requestSignaturePayload } from "../protocol/format.js"

const seed = requireEnv("WALLET_SEED")
let secret = ""

function scrub(message: string): string {
  let text = message.split(seed).join("[redacted]")
  if (secret) text = text.split(secret).join("[redacted]")
  return text.slice(0, 500)
}

function workerAlpha(): { privateKeyHex: string; workerKeyId: string } {
  const parsed = JSON.parse(readFileSync(fleetKeysPath, "utf8")) as {
    workers?: Array<{ alias?: string; privateKeyHex?: string; workerKeyId?: string }>
  }
  const worker = parsed.workers?.find((item) => item.alias === "worker-alpha")
  if (!worker?.privateKeyHex || !worker.workerKeyId) throw new Error("fleet-keys.json has no worker-alpha.")
  return { privateKeyHex: worker.privateKeyHex, workerKeyId: worker.workerKeyId }
}

function signedHeaders(worker: { privateKeyHex: string; workerKeyId: string }, pathname: string, agentId: string) {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const nonce = crypto.randomUUID()
  const signature = personalSign(worker.privateKeyHex, Buffer.from(requestSignaturePayload("GET", pathname, timestamp, nonce)))
  return {
    "x-veracrawl-agent-id": agentId,
    "x-veracrawl-worker-key": worker.workerKeyId,
    "x-veracrawl-timestamp": timestamp,
    "x-veracrawl-nonce": nonce,
    "x-veracrawl-sig": signature,
  }
}

async function accountLine(client: ReturnType<typeof createClient>, address: string): Promise<string> {
  const info = await client.getAccountInfo(AccountAddress.fromBase58(address))
  const tokens = info.accountTokens.map((token) => `${token.id.toString()}=${token.state.balance.toString()}`).join(", ") || "none"
  return `CCD ${info.accountAmount.toString()} tokens ${tokens}`
}

async function main() {
  const origin = (process.env.EDGE_URL || "http://127.0.0.1:8787").replace(/\/$/, "")
  const paths = DEMO_RESOURCES.map((resource) => resourcePath(resource))
  const firstPath = paths[0]
  if (!firstPath) throw new Error("No demo resource.")
  const firstUrl = `${origin}${firstPath}`
  const unpaid = await fetch(firstUrl)
  const unpaidBody: unknown = await unpaid.json()
  if (unpaid.status !== 402) throw new Error(`Expected 402 before payment, received ${unpaid.status}.`)
  const challenge = parseChallenge(unpaidBody)
  if (challenge.x402.asset !== PASS_ASSET || challenge.x402.amount !== PASS_AMOUNT) {
    throw new Error(`The gate is priced at ${challenge.x402.amount} ${challenge.x402.asset}, not ${PASS_AMOUNT} ${PASS_ASSET}.`)
  }
  if (!challenge.x402.extra.feePayer) throw new Error("The 402 body has no fee payer. Start the verifier, then the edge.")

  const client = createClient()
  const crawlerAddress = requireEnv("CRAWLER_PAYMENT_ADDRESS")
  const royalty = challenge.x402.payTo
  console.log(`before crawler ${await accountLine(client, crawlerAddress)}`)
  console.log(`before royalty ${await accountLine(client, royalty)}`)

  const wallet = walletFromSeed(seed)
  const located = await locateAccounts(client, wallet, [crawlerAddress])
  const account = located.get(crawlerAddress)
  if (!account) throw new Error("The seed does not control the crawler payment account.")
  secret = Buffer.from(accountSigningKey(wallet, account)).toString("hex")
  const scheme = new ExactConcordiumScheme({
    accountAddress: AccountAddress.fromBase58(account.address),
    signer: buildBasicAccountSigner(secret),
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
  const payment = encodePaymentSignatureHeader({
    x402Version: 2,
    accepted: requirements,
    payload: created.payload,
    resource: { url: firstUrl, description: "VeraCrawl crawl license", mimeType: "text/html" },
  })
  const fleet = JSON.parse(readFileSync(fleetStatePath, "utf8")) as { company?: { agentId?: string } }
  const companyAgentId = fleet.company?.agentId
  if (!companyAgentId) throw new Error("fleet-state.json has no company agent id.")
  const worker = workerAlpha()
  const paid = await fetch(firstUrl, {
    headers: { ...signedHeaders(worker, firstPath, companyAgentId), "payment-signature": payment },
    signal: AbortSignal.timeout(120_000),
  })
  const paidText = await paid.text()
  if (paid.status !== 200) throw new Error(`Clearance returned ${paid.status}: ${paidText.slice(0, 300)}`)
  const pass = paid.headers.get("x-veracrawl-pass")
  const receipt = decodeReceiptHeader(paid.headers.get("x-concordium-tdm-receipt"))
  if (!pass || !receipt?.authorization.settlementTxHash) throw new Error("The cleared response has no pass or settlement hash.")
  console.log(`settled ${receipt.authorization.settlementTxHash}`)
  console.log(receipt.authorization.explorerUrl)
  console.log(`receipt ${receipt.receiptId}`)

  for (const pathname of paths.slice(1)) {
    const started = performance.now()
    const response = await fetch(`${origin}${pathname}`, {
      headers: { ...signedHeaders(worker, pathname, companyAgentId), "x-veracrawl-pass": pass },
    })
    const elapsed = performance.now() - started
    if (response.status !== 200) {
      const detail = await response.text()
      throw new Error(`${pathname} returned ${response.status}: ${detail.slice(0, 200)}`)
    }
    await response.arrayBuffer()
    console.log(`${pathname} 200 roundtrip ${elapsed.toFixed(1)}ms check ${response.headers.get("x-veracrawl-check-ms")}ms`)
  }

  console.log(`after crawler ${await accountLine(client, crawlerAddress)}`)
  console.log(`after royalty ${await accountLine(client, royalty)}`)
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(scrub(error instanceof Error ? error.message : "Crawl failed."))
    process.exit(1)
  })
