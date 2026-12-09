import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import express from "express"
import { contentDir } from "../edge/config.js"
import { DEMO_RESOURCES } from "../protocol/types.js"

const meridianDir = path.dirname(fileURLToPath(import.meta.url))
const articleSlugs = new Set(DEMO_RESOURCES.filter((item) => item.kind === "article").map((item) => item.slug))

export function createMeridianApp() {
  const app = express()
  app.disable("x-powered-by")

  app.get(["/", "/index.html"], (_req, res) => {
    res.status(200).type("text/html; charset=utf-8").send(readFileSync(path.join(meridianDir, "index.html")))
  })

  app.get("/articles/:rawSlug", (req, res) => {
    const slug = req.params.rawSlug.replace(/\.html$/, "")
    const file = path.join(contentDir, "articles", `${slug}.html`)
    if (!articleSlugs.has(slug) || !existsSync(file)) {
      res.status(404).type("text/plain; charset=utf-8").send("Dispatch not found.")
      return
    }
    res.status(200).type("text/html; charset=utf-8").send(readFileSync(file))
  })

  app.get("/datasets/concordance.html", (_req, res) => {
    res.status(200).type("text/html; charset=utf-8").send(readFileSync(path.join(meridianDir, "datasets", "concordance.html")))
  })

  app.get(["/datasets/concordance.json", "/datasets/concordance"], (req, res) => {
    if (req.path === "/datasets/concordance" && req.accepts(["html", "json"]) === "html") {
      res.status(200).type("text/html; charset=utf-8").send(readFileSync(path.join(meridianDir, "datasets", "concordance.html")))
      return
    }
    res.status(200).type("application/json; charset=utf-8").send(readFileSync(path.join(contentDir, "datasets", "concordance.json")))
  })

  app.use((_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send("Page not found.")
  })

  return app
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  const port = Number(process.env.MERIDIAN_PORT ?? "8789")
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("MERIDIAN_PORT must be a TCP port.")
  }
  const app = createMeridianApp()
  app.listen(port, "127.0.0.1", () => {
    console.log(`Meridian Dispatch blog listening on http://127.0.0.1:${port}`)
  })
}
