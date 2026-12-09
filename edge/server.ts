import { loadProjectEnv } from "../fleet/env.js"
import { readPassKey } from "../verifier/keys.js"
import { createApp } from "./app.js"
import { loadSettings } from "./config.js"

loadProjectEnv()

const port = Number(process.env.EDGE_PORT ?? "8787")
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("EDGE_PORT must be a TCP port.")
}

const stored = readPassKey()
const settings = loadSettings({
  passPublicJwk: stored?.publicJwk ?? null,
  passPrivateJwk: stored?.privateJwk ?? null,
})

if (settings.verifierUrl && !stored) {
  throw new Error("verifier-key.json is missing. Start the verifier first.")
}

if (settings.verifierUrl) {
  const healthUrl = `${settings.verifierUrl.replace(/\/$/, "")}/health`
  const response = await fetch(healthUrl, { signal: AbortSignal.timeout(10_000) })
  if (!response.ok) throw new Error(`Verifier health returned HTTP ${response.status}.`)
  const health = await response.json() as { feePayer?: unknown; grpc?: unknown }
  if (typeof health.feePayer !== "string" || health.feePayer.length < 40) {
    throw new Error("Verifier health has no fee payer.")
  }
  settings.feePayer = health.feePayer
  if (health.grpc === "ok" || health.grpc === "down") settings.grpc = health.grpc
}

const app = createApp(settings)
app.listen(port, "127.0.0.1", () => {
  console.log(`VeraCrawl edge listening on http://127.0.0.1:${port}`)
})
