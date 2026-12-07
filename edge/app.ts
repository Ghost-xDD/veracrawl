import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import express, { type Express, type Request, type Response } from "express"
import type { DemoResource, TdmPolicy } from "../protocol/types"
import { findDemoResource } from "../protocol/types"
import { absolutePolicyUrl, challengeFor, POLICY_PATH } from "./challenge"
import { distDir as defaultDistDir, PASS_AMOUNT, type EdgeSettings, type WorkerRecord } from "./config"
import { sha256Prefixed } from "./hash"

const DISCOVERY = "User-agent: *\nX-TDM-Policy: /.well-known/tdmrep.json\n"

export type CreateAppOptions = {
  distDir?: string
}

function contentFile(root: string, resource: DemoResource): string {
  return resource.kind === "article"
    ? path.join(root, "articles", `${resource.slug}.html`)
    : path.join(root, "datasets", `${resource.slug}.json`)
}

function readPolicy(bytes: Buffer): TdmPolicy {
  const policy = JSON.parse(bytes.toString("utf8")) as TdmPolicy
  if (policy?.protocol !== "veracrawl/1.0" || policy.price?.asset !== "EURR") {
    throw new Error("tdm-policy.json is not a VeraCrawl policy.")
  }
  if (policy.price.amount !== PASS_AMOUNT || policy.price.quotaRequests !== 100 || policy.price.ttlSeconds !== 900) {
    throw new Error("tdm-policy.json price does not match the testnet gate (20000 / 100 / 900).")
  }
  return policy
}

function hasClearance(req: Request): boolean {
  return Boolean(req.get("payment-signature") || req.get("x-zkp-proof") || req.get("x-veracrawl-pass"))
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
  const companyCard = readFileSync(path.join(settings.contentDir, "company-agent-card.json"))
  const revoked = new Set(settings.workers.filter((worker) => worker.status === "revoked").map((worker) => worker.workerKeyId))
  const consoleDir = options.distDir ?? defaultDistDir
  const consoleIndex = path.join(consoleDir, "index.html")

  const app = express()
  app.disable("x-powered-by")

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
    sendFileBytes(res, companyCard, "application/json")
  })

  app.get("/console/snapshot", (_req, res) => {
    const workers: WorkerRecord[] = settings.workers.map((worker) => ({
      alias: worker.alias,
      workerKeyId: worker.workerKeyId,
      status: revoked.has(worker.workerKeyId) ? "revoked" : worker.status,
    }))
    res.status(200).json({
      generatedAt: new Date().toISOString(),
      source: "edge",
      health: {
        grpc: "unknown",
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
        asset: "EURR",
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
    if (typeof workerKeyId !== "string" || workerKeyId.length === 0) {
      res.status(400).json({ error: "INVALID_REQUEST", message: "workerKeyId is required." })
      return
    }
    const known = settings.workers.some((worker) => worker.workerKeyId === workerKeyId)
    if (!known) {
      res.status(404).json({ error: "NOT_FOUND", message: "No worker with that key id." })
      return
    }
    revoked.add(workerKeyId)
    res.status(200).json({ workerKeyId, status: "revoked" })
  })

  app.get(["/articles/:slug", "/datasets/:id", "/docs/:slug"], (req, res) => {
    const resource = findDemoResource(req.path)
    const file = resource ? contentFile(settings.contentDir, resource) : ""
    if (!resource || !existsSync(file)) {
      res.status(404).json({ error: "NOT_FOUND", message: "No fixture for this path." })
      return
    }
    if (hasClearance(req)) {
      const message = settings.verifierUrl
        ? "Clearance headers are not settled on the edge. Stopped before serving the body."
        : "The verifier is not configured. The edge will not invent a CrawlPass."
      res.status(503).json({ error: "VERIFIER_UNAVAILABLE", message })
      return
    }
    res.status(402).json(challengeFor(settings, policy, policyHash, req.path, absolutePolicyUrl(req.protocol, req.get("host"))))
  })

  app.use((_req, res) => {
    res.status(404).json({ error: "NOT_FOUND", message: "No route for this path." })
  })

  return app
}
