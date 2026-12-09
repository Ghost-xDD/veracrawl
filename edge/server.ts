import { loadProjectEnv } from "../fleet/env.js"
import { readPassKey } from "../verifier/keys.js"
import { createApp } from "./app.js"
import { loadSettings } from "./config.js"

loadProjectEnv()

const port = Number(process.env.PORT ?? process.env.EDGE_PORT ?? "8787")
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("EDGE_PORT / PORT must be a TCP port.")
}
const host = process.env.HOST?.trim() || (process.env.PORT || process.env.RAILWAY_ENVIRONMENT ? "::" : "127.0.0.1")

const stored = readPassKey()
const settings = loadSettings({
  passPublicJwk: stored?.publicJwk ?? null,
  passPrivateJwk: stored?.privateJwk ?? null,
})

if (settings.verifierUrl && !stored) {
  throw new Error("verifier-key.json or PASS_SIGNING_JWK is missing. Start the verifier first.")
}

async function fetchVerifierHealth(healthUrl: string): Promise<{ feePayer?: unknown; grpc?: unknown }> {
  let lastError: unknown = null
  for (let attempt = 1; attempt <= 15; attempt += 1) {
    try {
      const response = await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) })
      if (!response.ok) throw new Error(`Verifier health returned HTTP ${response.status}.`)
      return (await response.json()) as { feePayer?: unknown; grpc?: unknown }
    } catch (error) {
      lastError = error
      if (attempt < 15) {
        await new Promise((resolve) => setTimeout(resolve, 2_000))
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Verifier health check failed.")
}

if (settings.verifierUrl) {
  const healthUrl = `${settings.verifierUrl.replace(/\/$/, "")}/health`
  const health = await fetchVerifierHealth(healthUrl)
  if (typeof health.feePayer !== "string" || health.feePayer.length < 40) {
    throw new Error("Verifier health has no fee payer.")
  }
  settings.feePayer = health.feePayer
  if (health.grpc === "ok" || health.grpc === "down") settings.grpc = health.grpc
}

const app = createApp(settings)
app.listen(port, host, () => {
  console.log(`VeraCrawl edge listening on http://${host === "::" ? "0.0.0.0" : host}:${port}`)
})
