import { createInterface } from "node:readline"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { scrubSecrets, verifiedCrawlFetch, type CrawlFetchOptions, type CrawlFetchResult, type CrawlMode, type WorkerAlias } from "./client.js"

type JsonRpcId = string | number | null

type JsonRpcRequest = {
  jsonrpc?: string
  id?: JsonRpcId
  method?: string
  params?: Record<string, unknown>
}

export type Fetcher = (options: CrawlFetchOptions) => Promise<CrawlFetchResult>

const TOOL_DEFINITION = {
  name: "verified_crawl_fetch",
  description: "Fetch a VeraCrawl-protected publisher article or dataset. Automatically negotiates HTTP 402 challenges via Concordium sponsored EURQ or Web3 ID ZKP, caches CrawlPass tokens for sub-2ms edge access, records signed TDM receipts, and returns clean content with explorer provenance.",
  inputSchema: {
    type: "object",
    properties: {
      url: {
        type: "string",
        description: "Full http(s) URL of the protected resource (for example http://127.0.0.1:8787/articles/2026-ai-report or /datasets/concordance).",
      },
      workerAlias: {
        type: "string",
        enum: ["worker-alpha", "worker-rogue"],
        default: "worker-alpha",
        description: "CIS-8 worker key alias used to sign the request.",
      },
      mode: {
        type: "string",
        enum: ["commercial_x402", "academic_zkp"],
        default: "commercial_x402",
        description: "Clearance track: commercial_x402 (sponsored EURQ) or academic_zkp (zero-PII Web3 ID proof).",
      },
    },
    required: ["url"],
    additionalProperties: false,
  },
}

export function extractReadableText(contentType: string, rawBody: string): string {
  if (contentType.includes("application/json")) {
    try {
      return JSON.stringify(JSON.parse(rawBody), null, 2)
    } catch {
      return rawBody
    }
  }
  const withoutStyleAndScript = rawBody
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<nav[\s\S]*?<\/nav>/gi, "")
    .replace(/<footer[\s\S]*?<\/footer>/gi, "")
  return withoutStyleAndScript
    .replace(/<(?:h1|h2|h3|p|li|tr|div|blockquote|aside)[^>]*>/gi, "\n")
    .replace(/<(?:th|td)[^>]*>/gi, " | ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function formatToolOutput(result: CrawlFetchResult): string {
  const cleaned = extractReadableText(result.contentType, result.body)
  const metadata = {
    url: result.url,
    httpStatus: result.status,
    passId: result.passId,
    cachedPassUsed: result.cachedPassUsed,
    edgeCheckMs: result.checkMs,
    roundtripMs: Number(result.roundtripMs.toFixed(2)),
    receiptId: result.receipt.receiptId,
    contentSha256: result.receipt.resource.contentSha256,
    tdmPolicyHash: result.receipt.authorization.tdmPolicyHash,
    clearanceMode: result.clearanceMode,
    workerKeyId: result.receipt.authorization.workerKeyId,
    settlementTxHash: result.receipt.authorization.settlementTxHash,
    explorerUrl: result.receipt.authorization.explorerUrl,
  }
  return [
    cleaned,
    "",
    "---",
    "VeraCrawl Compliance & Settlement Receipt:",
    JSON.stringify(metadata, null, 2),
  ].join("\n")
}

export async function handleRpcMessage(message: JsonRpcRequest, fetcher: Fetcher = verifiedCrawlFetch): Promise<Record<string, unknown> | null> {
  const id = message.id
  const method = message.method
  if (typeof method !== "string") {
    return id !== undefined ? { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } } : null
  }

  if (method === "notifications/initialized" || method.startsWith("notifications/")) {
    return null
  }

  if (method === "initialize") {
    const requestedVersion = typeof message.params?.protocolVersion === "string"
      ? message.params.protocolVersion
      : "2024-11-05"
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result: {
        protocolVersion: requestedVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "veracrawl", version: "1.0.0" },
      },
    }
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id: id ?? null, result: {} }
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result: { tools: [TOOL_DEFINITION] },
    }
  }

  if (method === "tools/call") {
    const toolName = message.params?.name
    if (toolName !== "verified_crawl_fetch") {
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32601, message: `Unknown tool: ${String(toolName)}` },
      }
    }
    const args = (message.params?.arguments ?? {}) as Record<string, unknown>
    const rawUrl = typeof args.url === "string" ? args.url.trim() : ""
    const workerAlias = (args.workerAlias === "worker-rogue" ? "worker-rogue" : "worker-alpha") as WorkerAlias
    const mode = (args.mode === "academic_zkp" ? "academic_zkp" : "commercial_x402") as CrawlMode
    if (!rawUrl) {
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: {
          content: [{ type: "text", text: "Argument `url` is required." }],
          isError: true,
        },
      }
    }
    try {
      const result = await fetcher({ url: rawUrl, workerAlias, mode })
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: {
          content: [{ type: "text", text: formatToolOutput(result) }],
        },
      }
    } catch (error) {
      const detail = scrubSecrets(error instanceof Error ? error.message : "verified_crawl_fetch failed.")
      return {
        jsonrpc: "2.0",
        id: id ?? null,
        result: {
          content: [{ type: "text", text: detail }],
          isError: true,
        },
      }
    }
  }

  return id !== undefined
    ? { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }
    : null
}

function startStdioServer() {
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
  rl.on("line", (line) => {
    const trimmed = line.trim()
    if (!trimmed) return
    void (async () => {
      let parsed: JsonRpcRequest
      try {
        parsed = JSON.parse(trimmed) as JsonRpcRequest
      } catch {
        process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`)
        return
      }
      const reply = await handleRpcMessage(parsed)
      if (reply) {
        process.stdout.write(`${JSON.stringify(reply)}\n`)
      }
    })().catch((error: unknown) => {
      console.error(scrubSecrets(error instanceof Error ? error.message : "MCP loop error"))
    })
  })
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  startStdioServer()
}
