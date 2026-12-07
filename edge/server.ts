import { createApp } from "./app"
import { loadSettings } from "./config"

const port = Number(process.env.EDGE_PORT ?? "8787")
if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  throw new Error("EDGE_PORT must be a TCP port.")
}

const app = createApp(loadSettings())
app.listen(port, "127.0.0.1", () => {
  console.log(`VeraCrawl edge listening on http://127.0.0.1:${port}`)
})
