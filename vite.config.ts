import path from "node:path"
import { fileURLToPath } from "node:url"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"
import { findDemoResource } from "./protocol/types"
import { challengeFor, policy, snapshot } from "./web/dev/fixture"

const root = path.dirname(fileURLToPath(import.meta.url))

function sendJson(res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void }, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader("content-type", "application/json; charset=utf-8")
  res.setHeader("x-veracrawl-source", "dev-stub")
  res.end(JSON.stringify(body))
}

function readBody(req: NodeJS.ReadableStream): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on("data", (chunk: Buffer | string) => chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk))
    req.on("end", () => resolve(Buffer.concat(chunks)))
    req.on("error", reject)
  })
}

function edgeDevStub(): Plugin {
  const devTokens = new Map<string, { address: string; role: "publisher"; expiresAt: string }>()
  const handle = async (
    req: NodeJS.ReadableStream & { url?: string; method?: string; headers?: Record<string, string | string[] | undefined> },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: string) => void },
    next: () => void,
  ) => {
    if (process.env.EDGE_URL) return next()
    const pathname = new URL(req.url ?? "/", "http://localhost").pathname
    if (pathname === "/auth/challenge" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as { address?: string }
      const address = body.address ?? ""
      const nonce = Math.random().toString(16).slice(2).padEnd(32, "0")
      const expiresAt = new Date(Date.now() + 300_000).toISOString()
      return sendJson(res, 200, {
        nonce,
        message: `VeraCrawl Publisher Workspace\nSign in to manage ${snapshot.publisher.name}\n\nAccount: ${address}\nNonce: ${nonce}\nIssued: ${new Date().toISOString()}`,
        expiresAt,
      })
    }
    if (pathname === "/auth/verify" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)).toString("utf8") || "{}") as { address?: string }
      const address = body.address ?? snapshot.publisher.ownerAccount
      const expiresAt = new Date(Date.now() + 12 * 3600_000).toISOString()
      const token = `dev-stub-${Date.now()}`
      const session = { address, role: "publisher" as const, expiresAt }
      devTokens.set(token, session)
      return sendJson(res, 200, { token, session })
    }
    if (pathname === "/auth/session") {
      const auth = String(req.headers?.authorization ?? "")
      const token = auth.replace(/^Bearer\s+/i, "").trim()
      const session = devTokens.get(token)
      if (!session) return sendJson(res, 401, { error: "UNAUTHORIZED", message: "No active publisher wallet session." })
      return sendJson(res, 200, session)
    }
    if (pathname === "/console/snapshot") return sendJson(res, 200, snapshot)
    if (pathname === "/.well-known/tdm-policy.json") return sendJson(res, 200, policy)
    if (pathname === "/.well-known/tdmrep.json") {
      return sendJson(res, 200, { "tdm-reservation": 1, "tdm-policy": policy.name })
    }
    if (pathname === "/.well-known/agent-card.json") {
      return sendJson(res, 200, {
        name: snapshot.publisher.name,
        description: "Dev stub card. fleet/setup-fleet.ts replaces this with the hosted agent card.",
        protocol: "veracrawl/1.0",
      })
    }
    if (pathname === "/robots.txt" || pathname === "/llms.txt") {
      res.statusCode = 200
      res.setHeader("content-type", "text/plain; charset=utf-8")
      res.end("User-agent: *\nX-TDM-Policy: /.well-known/tdmrep.json\n")
      return
    }
    if (pathname.startsWith("/articles/") || pathname.startsWith("/datasets/")) {
      if (!findDemoResource(pathname)) {
        return sendJson(res, 404, { error: "NOT_FOUND", message: "No fixture for this path." })
      }
      return sendJson(res, 402, challengeFor(pathname))
    }
    if (pathname.startsWith("/console")) return next()
    return next()
  }

  return {
    name: "veracrawl-edge-stub",
    configureServer(server) {
      server.middlewares.use((req, res, next) => void handle(req, res, next))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => void handle(req, res, next))
    },
  }
}

async function proxyToEdge(
  req: NodeJS.ReadableStream & { url?: string; method?: string; headers: Record<string, string | string[] | undefined> },
  res: { statusCode: number; setHeader: (name: string, value: string) => void; end: (body: Buffer | string) => void },
) {
  const target = process.env.EDGE_URL
  if (!target) return false
  try {
    const method = req.method ?? "GET"
    const headers: Record<string, string> = {}
    if (typeof req.headers.accept === "string") headers.accept = req.headers.accept
    if (typeof req.headers["content-type"] === "string") headers["content-type"] = req.headers["content-type"]
    if (typeof req.headers.authorization === "string") headers.authorization = req.headers.authorization
    const body = method !== "GET" && method !== "HEAD" ? await readBody(req) : undefined
    const response = await fetch(new URL(req.url ?? "/", target), {
      method,
      headers,
      body: body ? new Uint8Array(body) : undefined,
    })
    res.statusCode = response.status
    const type = response.headers.get("content-type")
    if (type) res.setHeader("content-type", type)
    for (const name of ["x-concordium-tdm-receipt", "x-veracrawl-pass"]) {
      const value = response.headers.get(name)
      if (value) res.setHeader(name, value)
    }
    res.end(Buffer.from(await response.arrayBuffer()))
    return true
  } catch {
    res.statusCode = 502
    res.setHeader("content-type", "application/json; charset=utf-8")
    res.end(JSON.stringify({ error: "EDGE_UNREACHABLE", message: `Could not reach ${target}.` }))
    return true
  }
}

function edgeProxy(): Plugin {
  return {
    name: "veracrawl-edge-proxy",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!process.env.EDGE_URL) return next()
        const pathname = new URL(req.url ?? "/", "http://localhost").pathname
        const proxied =
          pathname === "/console/snapshot" ||
          pathname.startsWith("/auth/") ||
          pathname.startsWith("/.well-known/") ||
          pathname.startsWith("/articles/") ||
          pathname.startsWith("/datasets/") ||
          pathname === "/robots.txt" ||
          pathname === "/llms.txt"
        if (!proxied) return next()
        await proxyToEdge(req, res)
      })
    },
  }
}

export default defineConfig({
  root: "web",
  base: "/console/",
  plugins: [react(), edgeProxy(), edgeDevStub()],
  resolve: {
    alias: {
      "@protocol": path.join(root, "protocol/index.ts"),
    },
  },
  server: {
    port: 5173,
    fs: { allow: [path.join(root, "web"), path.join(root, "protocol")] },
  },
  preview: { port: 4173 },
  build: { outDir: path.join(root, "dist/web"), emptyOutDir: true },
})
