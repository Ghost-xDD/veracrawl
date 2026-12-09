import assert from "node:assert/strict"
import { once } from "node:events"
import { createServer, type Server } from "node:http"
import test from "node:test"
import { createMeridianApp } from "./server.js"

test("Meridian serves the front page and sends article and dataset traffic to the edge", async () => {
  const edgeOrigin = "https://veracrawl-edge.up.railway.app"
  const app = createMeridianApp({ edgeOrigin })
  const server: Server = createServer(app)
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const address = server.address()
  if (!address || typeof address === "string") throw new Error("No port")
  const base = `http://127.0.0.1:${address.port}`

  try {
    const index = await fetch(`${base}/`)
    const html = await index.text()
    assert.equal(index.status, 200)
    assert.match(html, /€253\.0M/)
    assert.match(html, /AlpenGrid/)
    assert.match(html, /66\.5%/)
    assert.match(html, /€84\.20\/MWh/)
    assert.match(html, new RegExp(`${edgeOrigin}/articles/2026-ai-report`))
    assert.match(html, new RegExp(`${edgeOrigin}/datasets/concordance`))

    const article = await fetch(`${base}/articles/2026-ai-report`, { redirect: "manual" })
    assert.equal(article.status, 302)
    assert.equal(article.headers.get("location"), `${edgeOrigin}/articles/2026-ai-report`)

    const rawJson = await fetch(`${base}/datasets/concordance.json`, { redirect: "manual" })
    assert.equal(rawJson.status, 302)
    assert.equal(rawJson.headers.get("location"), `${edgeOrigin}/datasets/concordance`)
    assert.equal((await rawJson.text()).includes("RheinCloud"), false)
  } finally {
    server.close()
    await once(server, "close")
  }
})
