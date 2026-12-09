import express from "express"
import { CIS2Contract, ContractAddress } from "@concordium/web-sdk"
import { HTTPFacilitatorClient } from "@x402/core/server"
import { createClient } from "../fleet/chain.js"
import { loadProjectEnv, requireEnv } from "../fleet/env.js"
import { FACILITATOR_URL, TESTNET_CAIP2 } from "../edge/config.js"
import { WireError } from "../protocol/errors.js"
import { bootFleet, clearRequest, type VerifierContext } from "./checks.js"
import { X402SponsoredEscrow } from "./escrow.js"
import { loadOrCreatePassKey, openPassKeys } from "./keys.js"
import { publicKeyFromWorker } from "../shared/worker.js"
import { registryCall } from "../fleet/registry.js"

loadProjectEnv()

const CIS8004 = { index: 12802, subindex: 0 }
const CIS8 = { index: 12801, subindex: 0 }

function scrub(message: string): string {
  const secret = process.env.FACILITATOR_API_KEY ?? ""
  return (secret ? message.split(secret).join("[redacted]") : message).slice(0, 400)
}

function describe(error: unknown): string {
  if (!(error instanceof Error)) return "Verifier failed to start."
  const cause = error.cause instanceof Error ? `: ${error.cause.message}` : ""
  return scrub(`${error.message}${cause}`)
}

async function main() {
  const apiKey = requireEnv("FACILITATOR_API_KEY")
  const facilitatorUrl = process.env.FACILITATOR_URL || FACILITATOR_URL
  const authHeaders = { "x-api-key": apiKey }
  const facilitator = new HTTPFacilitatorClient({
    url: facilitatorUrl,
    timeoutMs: 90_000,
    createAuthHeaders: async () => ({ verify: authHeaders, settle: authHeaders, supported: authHeaders }),
  })
  console.error("reading facilitator")
  const supported = await facilitator.getSupported()
  const kind = supported.kinds.find((item) => item.scheme === "exact" && item.network === TESTNET_CAIP2)
  const feePayer = kind?.extra?.feePayer
  if (typeof feePayer !== "string" || feePayer.length < 40) {
    throw new Error("The facilitator did not return a testnet fee payer.")
  }

  console.error("reading chain")
  const grpc = createClient()
  const cis2 = await CIS2Contract.create(grpc, ContractAddress.create(CIS8004.index, CIS8004.subindex))
  const stored = await loadOrCreatePassKey()
  const ctx: VerifierContext = {
    fleet: bootFleet(),
    feePayer,
    escrow: new X402SponsoredEscrow(facilitator, apiKey),
    grpc,
    cis2,
    nonces: new Map(),
    passKeys: await openPassKeys(stored.publicJwk, stored.privateJwk),
  }

  const app = express()
  app.disable("x-powered-by")

  app.get("/health", async (_req, res) => {
    let grpcStatus: "ok" | "down" = "down"
    try {
      await grpc.getInstanceInfo(ContractAddress.create(CIS8004.index, CIS8004.subindex))
      grpcStatus = "ok"
    } catch {
      grpcStatus = "down"
    }
    res.status(200).json({
      grpc: grpcStatus,
      cis8004: CIS8004,
      cis8: CIS8,
      facilitatorUrl,
      feePayer,
      passPublicJwk: ctx.passKeys.publicJwk,
    })
  })

  app.post("/internal/clear", express.json({ limit: "512kb" }), async (req, res) => {
    try {
      const result = await clearRequest(req.body, ctx)
      res.status(200).json(result)
    } catch (error) {
      if (error instanceof WireError) {
        res.status(error.status).json({ error: error.code, message: scrub(error.message) })
        return
      }
      console.error(scrub(error instanceof Error ? error.message : "clear failed"))
      res.status(503).json({ error: "VERIFIER_UNAVAILABLE", message: "The verifier stopped before returning a pass." })
    }
  })

  app.post("/internal/revocations/sync", express.json({ limit: "32kb" }), async (req, res) => {
    const workerKeyId = req.body?.workerKeyId
    const publicKey = typeof workerKeyId === "string" ? publicKeyFromWorker(workerKeyId) : null
    if (!publicKey) {
      res.status(400).json({ error: "INVALID_REQUEST", message: "workerKeyId is not a worker key." })
      return
    }
    try {
      const binding = await registryCall("owner_of_key", {
        external_key: { namespace: "eip155:1", key_type: "secp256k1-uncompressed", public_key_hex: publicKey },
      }) as { owner?: string; status?: string }
      const bound = binding.status?.toLowerCase() === "active" && binding.owner === ctx.fleet.company.ownerAccount
      res.status(200).json({ workerKeyId, bound })
    } catch {
      res.status(200).json({ workerKeyId, bound: false })
    }
  })

  const port = Number(process.env.PORT ?? process.env.VERIFIER_PORT ?? "8788")
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new Error("VERIFIER_PORT / PORT must be a TCP port.")
  const host = process.env.HOST?.trim() || (process.env.PORT || process.env.RAILWAY_ENVIRONMENT ? "::" : "127.0.0.1")
  app.listen(port, host, () => {
    console.error(`VeraCrawl verifier listening on http://${host === "::" ? "0.0.0.0" : host}:${port}`)
    console.error(`fee payer ${feePayer}`)
  })
}

main().catch((error) => {
  console.error(describe(error))
  process.exit(1)
})
