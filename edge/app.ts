import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import express, { type Express, type Request, type Response } from "express"
import { WireError } from "../protocol/errors"
import type { DemoResource, TdmPolicy } from "../protocol/types"
import { findDemoResource } from "../protocol/types"
import { createPublisherAuth, extractBearerToken, type CreatePublisherAuthOptions } from "./auth"
import { absolutePolicyUrl, POLICY_PATH } from "./challenge"
import { distDir as defaultDistDir, PASS_AMOUNT, type EdgeSettings, type WorkerRecord } from "./config"
import { createGateState, serveProtected } from "./gate"
import { sha256Prefixed } from "./hash"

const DISCOVERY = "User-agent: *\nX-TDM-Policy: /.well-known/tdmrep.json\n"

export type CreateAppOptions = {
  distDir?: string
  requirePublisherAuth?: boolean
  auth?: Partial<CreatePublisherAuthOptions>
}

function contentFile(root: string, resource: DemoResource): string {
  return resource.kind === "article"
    ? path.join(root, "articles", `${resource.slug}.html`)
    : path.join(root, "datasets", `${resource.slug}.json`)
}

function readPolicy(bytes: Buffer): TdmPolicy {
  const policy = JSON.parse(bytes.toString("utf8")) as TdmPolicy
  if (policy?.protocol !== "veracrawl/1.0" || policy.price?.asset !== "EURQ") {
    throw new Error("tdm-policy.json is not a VeraCrawl policy.")
  }
  if (policy.price.amount !== PASS_AMOUNT || policy.price.quotaRequests !== 100 || policy.price.ttlSeconds !== 900) {
    throw new Error("tdm-policy.json price does not match the testnet gate (20000 / 100 / 900).")
  }
  return policy
}

function isLoopback(req: Request): boolean {
  const ip = req.socket.remoteAddress ?? ""
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1"
}

function sendFileBytes(res: Response, body: Buffer, type: string) {
  res.status(200).type(type).send(body)
}

export function createApp(settings: EdgeSettings, options: CreateAppOptions = {}): Express {
  const policyBytes = readFileSync(path.join(settings.contentDir, "tdm-policy.json"))
  const policy = readPolicy(policyBytes)
  const policyHash = sha256Prefixed(policyBytes)
  const publisherCard = readFileSync(path.join(settings.contentDir, "publisher-agent-card.json"))
  const companyCardPath = path.join(settings.contentDir, "company-agent-card.json")
  const revoked = new Set(settings.workers.filter((worker) => worker.status === "revoked").map((worker) => worker.workerKeyId))
  const consoleDir = options.distDir ?? defaultDistDir
  const consoleIndex = path.join(consoleDir, "index.html")
  const gate = createGateState()
  const requirePublisherAuth = options.requirePublisherAuth ?? process.env.PUBLISHER_AUTH === "required"
  const auth = createPublisherAuth({
    publisherName: settings.publisher.name,
    publisherOwnerAccount: settings.publisher.ownerAccount,
    ...options.auth,
  })

  const app = express()
  app.disable("x-powered-by")
  app.set("trust proxy", true)

  const corsOrigin = process.env.CORS_ORIGIN?.trim() || "*"
  app.use((req, res, next) => {
    if (req.path.startsWith("/internal/")) {
      next()
      return
    }
    res.set("Access-Control-Allow-Origin", corsOrigin)
    res.set("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
    res.set(
      "Access-Control-Allow-Headers",
      "Accept, Authorization, Content-Type, X-VERACRAWL-PASS, PAYMENT-SIGNATURE, X-ZKP-PROOF, X-VERACRAWL-AGENT-ID, X-VERACRAWL-WORKER-KEY, X-VERACRAWL-TIMESTAMP, X-VERACRAWL-NONCE, X-VERACRAWL-SIG",
    )
    res.set("Access-Control-Expose-Headers", "X-Concordium-TDM-Receipt, X-VERACRAWL-PASS, X-Veracrawl-Check-Ms")
    if (req.method === "OPTIONS") {
      res.status(204).end()
      return
    }
    next()
  })

  app.get(["/robots.txt", "/llms.txt"], (_req, res) => {
    res.status(200).type("text/plain; charset=utf-8").send(DISCOVERY)
  })

  app.get("/.well-known/tdmrep.json", (req, res) => {
    res.status(200).json({
      "tdm-reservation": 1,
      "tdm-policy": absolutePolicyUrl(req.protocol, req.get("host")),
    })
  })

  app.get(POLICY_PATH, (_req, res) => {
    sendFileBytes(res, policyBytes, "application/json")
  })

  app.get("/.well-known/agent-card.json", (_req, res) => {
    sendFileBytes(res, publisherCard, "application/json")
  })

  app.get("/.well-known/company-agent-card.json", (_req, res) => {
    sendFileBytes(res, readFileSync(companyCardPath), "application/json")
  })

  app.post("/auth/challenge", express.json({ limit: "8kb" }), (req, res) => {
    try {
      const address = typeof req.body?.address === "string" ? req.body.address.trim() : ""
      res.status(200).json(auth.issueChallenge(address))
    } catch (error) {
      if (error instanceof WireError) {
        res.status(error.status).json({ error: error.code, message: error.message })
        return
      }
      res.status(500).json({ error: "AUTH_ERROR", message: "Could not issue auth challenge." })
    }
  })

  app.post("/auth/verify", express.json({ limit: "32kb" }), async (req, res) => {
    try {
      const result = await auth.verifyChallenge({
        address: typeof req.body?.address === "string" ? req.body.address.trim() : "",
        nonce: typeof req.body?.nonce === "string" ? req.body.nonce.trim() : "",
        signature: req.body?.signature,
      })
      res.status(200).json(result)
    } catch (error) {
      if (error instanceof WireError) {
        res.status(error.status).json({ error: error.code, message: error.message })
        return
      }
      res.status(500).json({ error: "AUTH_ERROR", message: "Could not verify Concordium wallet signature." })
    }
  })

  app.get("/auth/session", async (req, res) => {
    const token = extractBearerToken(req)
    const session = token ? await auth.verifySession(token) : null
    if (!session) {
      res.status(401).json({ error: "UNAUTHORIZED", message: "No active publisher wallet session." })
      return
    }
    res.status(200).json(session)
  })

  app.get("/console/snapshot", async (req, res) => {
    if (requirePublisherAuth) {
      const token = extractBearerToken(req)
      const session = token ? await auth.verifySession(token) : null
      if (!session) {
        res.status(401).json({ error: "UNAUTHORIZED", message: "Connect your Concordium publisher wallet to view this workspace." })
        return
      }
    }
    const workers: WorkerRecord[] = settings.workers.map((worker) => ({
      alias: worker.alias,
      workerKeyId: worker.workerKeyId,
      status: revoked.has(worker.workerKeyId) ? "revoked" : worker.status,
    }))
    res.status(200).json({
      generatedAt: new Date().toISOString(),
      source: "edge",
      health: {
        grpc: settings.grpc,
        cis8004: { index: 12802, subindex: 0 },
        cis8: { index: 12801, subindex: 0 },
        facilitatorUrl: settings.facilitatorUrl,
        feePayer: settings.feePayer,
      },
      publisher: {
        name: settings.publisher.name,
        did: settings.publisher.did,
        agentId: settings.publisher.agentId,
        ownerAccount: settings.publisher.ownerAccount,
        royaltyWallet: settings.publisher.royaltyWallet,
        tdmPolicyUrl: POLICY_PATH,
        tdmPolicyHash: policyHash,
        domainVerified: settings.publisher.domainVerified,
        domainDetail: settings.publisher.domainDetail,
      },
      company: settings.company,
      pass: { quotaRequests: policy.price.quotaRequests, ttlSeconds: policy.price.ttlSeconds },
      price: {
        asset: policy.price.asset,
        amount: policy.price.amount,
        displayAmount: policy.price.displayAmount,
        network: settings.network,
        scheme: "exact",
      },
      workers,
      receipts: settings.receipts,
    })
  })

  if (existsSync(consoleIndex)) {
    app.use("/console", express.static(consoleDir, { index: false, fallthrough: true }))
    app.get(/^\/console(?:\/.*)?$/, (_req, res) => {
      res.sendFile(consoleIndex)
    })
  } else {
    app.get(/^\/console(?:\/.*)?$/, (_req, res) => {
      res.status(404).type("text/plain; charset=utf-8").send("Console build is missing. Run npm run build.")
    })
  }

  app.post("/internal/revocations", express.json({ limit: "32kb" }), (req, res) => {
    if (!isLoopback(req)) {
      res.status(403).json({ error: "FORBIDDEN", message: "Revocations are accepted only from this machine." })
      return
    }
    const workerKeyId = req.body?.workerKeyId
    const status = req.body?.status === "active" ? "active" : req.body?.status === undefined || req.body?.status === "revoked" ? "revoked" : null
    const previousWorkerKeyId = typeof req.body?.previousWorkerKeyId === "string" ? req.body.previousWorkerKeyId : null
    const alias = typeof req.body?.alias === "string" ? req.body.alias : null
    if (typeof workerKeyId !== "string" || workerKeyId.length === 0 || !status) {
      res.status(400).json({ error: "INVALID_REQUEST", message: "workerKeyId and valid status are required." })
      return
    }
    if (status === "active" && previousWorkerKeyId) {
      const existing = settings.workers.find((worker) => worker.workerKeyId === previousWorkerKeyId || (alias && worker.alias === alias))
      if (existing) {
        revoked.delete(existing.workerKeyId)
        existing.workerKeyId = workerKeyId
        existing.status = "active"
      }
    }
    const matched = settings.workers.find((worker) => worker.workerKeyId === workerKeyId)
    if (!matched) {
      res.status(404).json({ error: "NOT_FOUND", message: "No worker with that key id." })
      return
    }
    if (status === "revoked") revoked.add(workerKeyId)
    else revoked.delete(workerKeyId)
    matched.status = status
    res.status(200).json({ workerKeyId, status })
  })

  app.get(["/articles/:slug", "/datasets/:id", "/docs/:slug"], (req, res) => {
    const resource = findDemoResource(req.path)
    const file = resource ? contentFile(settings.contentDir, resource) : ""
    if (!resource || !existsSync(file)) {
      res.status(404).json({ error: "NOT_FOUND", message: "No fixture for this path." })
      return
    }
    const type = resource.kind === "article" ? "text/html; charset=utf-8" : "application/json"
    void serveProtected(req, res, settings, gate, policy, policyHash, revoked, file, type).catch((error: unknown) => {
      if (res.headersSent) return
      const status = error instanceof WireError ? error.status : 503
      const code = error instanceof WireError ? error.code : "VERIFIER_UNAVAILABLE"
      const message = error instanceof WireError ? error.message : "The edge stopped before serving the body."
      res.status(status).json({ error: code, message })
    })
  })

  app.use((_req, res) => {
    res.status(404).json({ error: "NOT_FOUND", message: "No route for this path." })
  })

  return app
}
