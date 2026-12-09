import assert from "node:assert/strict"
import test from "node:test"
import { extractReadableText, handleRpcMessage } from "./mcp.js"

test("MCP initialize, tools/list, and verified_crawl_fetch handle HTML and errors cleanly", async () => {
  const init = await handleRpcMessage({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-03-26" },
  })
  assert.equal((init?.result as { protocolVersion: string }).protocolVersion, "2025-03-26")

  const listed = await handleRpcMessage({ jsonrpc: "2.0", id: 2, method: "tools/list" })
  const tools = (listed?.result as { tools: Array<{ name: string }> }).tools
  assert.equal(tools.length, 1)
  assert.equal(tools[0]?.name, "verified_crawl_fetch")

  const notification = await handleRpcMessage({ jsonrpc: "2.0", method: "notifications/initialized" })
  assert.equal(notification, null)

  const called = await handleRpcMessage(
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "verified_crawl_fetch",
        arguments: { url: "http://127.0.0.1:8787/articles/2026-ai-report" },
      },
    },
    async () => ({
      status: 200,
      url: "http://127.0.0.1:8787/articles/2026-ai-report",
      contentType: "text/html; charset=utf-8",
      body: "<html><body><nav>Nav</nav><article><h1>Meridian Q4</h1><p>Weighted GM 57.4%</p></article></body></html>",
      passId: "cp_test",
      passToken: "jwt",
      cachedPassUsed: true,
      checkMs: 1.24,
      roundtripMs: 4.5,
      clearanceMode: "x402_sponsored_eurq",
      receipt: {
        receiptId: "vc_rcpt_1",
        issuedAt: "2026-12-09T12:00:00Z",
        resource: {
          url: "http://127.0.0.1:8787/articles/2026-ai-report",
          httpStatus: 200,
          contentType: "text/html; charset=utf-8",
          contentSha256: "sha256:abc",
        },
        authorization: {
          publisherDid: "did:ccd:testnet:pub",
          publisherRoyaltyWallet: "3royalty",
          tdmPolicyHash: "sha256:policy",
          crawlerAgentId: "2024",
          workerKeyId: "eip155:1:secp256k1-uncompressed:04alpha",
          clearanceMode: "x402_sponsored_eurq",
          settlementTxHash: "aa".repeat(32),
          explorerUrl: `https://ccdexplorer.io/testnet/transaction/${"aa".repeat(32)}`,
        },
        publisherSignature: "ed25519:sig",
      },
    }),
  )
  const callResult = called?.result as { content: Array<{ text: string }>; isError?: boolean }
  assert.equal(callResult.isError, undefined)
  assert.match(callResult.content[0]!.text, /Meridian Q4/)
  assert.match(callResult.content[0]!.text, /Weighted GM 57\.4%/)
  assert.doesNotMatch(callResult.content[0]!.text, /Nav/)
  assert.match(callResult.content[0]!.text, /vc_rcpt_1/)

  const errored = await handleRpcMessage(
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "verified_crawl_fetch", arguments: { url: "http://127.0.0.1:8787/articles/2026-ai-report", workerAlias: "worker-rogue" } },
    },
    async () => {
      throw new Error("403 WORKER_KEY_REVOKED_OR_UNBOUND")
    },
  )
  const errResult = errored?.result as { content: Array<{ text: string }>; isError?: boolean }
  assert.equal(errResult.isError, true)
  assert.match(errResult.content[0]!.text, /403 WORKER_KEY_REVOKED_OR_UNBOUND/)
})

test("extractReadableText pretty-prints JSON datasets", () => {
  const out = extractReadableText("application/json", '{"a":1,"b":2}')
  assert.equal(out, '{\n  "a": 1,\n  "b": 2\n}')
})
