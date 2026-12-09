import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import express from "express"
import { loadProjectEnv } from "../fleet/env.js"
import { DEMO_RESOURCES, resourcePath } from "../protocol/types.js"

const meridianDir = path.dirname(fileURLToPath(import.meta.url))
const articleSlugs = new Set(DEMO_RESOURCES.filter((item) => item.kind === "article").map((item) => item.slug))
const datasetSlugs = new Set(DEMO_RESOURCES.filter((item) => item.kind === "dataset").map((item) => item.slug))

export type MeridianOptions = {
  edgeOrigin?: string
}

function resolveEdgeOrigin(override?: string): string {
  const raw = override ?? (process.env.PUBLIC_EDGE_URL?.trim() || process.env.EDGE_URL?.trim() || "http://127.0.0.1:8787")
  return raw.replace(/\/$/, "")
}

function renderIndex(edgeOrigin: string): string {
  let html = readFileSync(path.join(meridianDir, "index.html"), "utf8")
  for (const resource of DEMO_RESOURCES) {
    const target = `${edgeOrigin}${resourcePath(resource)}`
    if (resource.kind === "article") {
      html = html.split(`./articles/${resource.slug}.html`).join(target)
    } else {
      html = html.split(`./datasets/${resource.slug}.html`).join(target)
    }
  }
  return html
}

export function createMeridianApp(options: MeridianOptions = {}) {
  const edgeOrigin = resolveEdgeOrigin(options.edgeOrigin)
  const app = express()
  app.disable("x-powered-by")
  app.set("trust proxy", true)

  app.get(["/", "/index.html"], (_req, res) => {
    res.status(200).type("text/html; charset=utf-8").send(renderIndex(edgeOrigin))
  })

  app.get("/articles/:rawSlug", (req, res) => {
    const slug = req.params.rawSlug.replace(/\.html$/, "")
    if (!articleSlugs.has(slug)) {
      res.status(404).type("text/plain; charset=utf-8").send("Dispatch not found.")
      return
    }
    res.redirect(302, `${edgeOrigin}/articles/${slug}`)
  })

  app.get("/datasets/:rawId", (req, res) => {
    const id = req.params.rawId.replace(/\.(?:html|json)$/, "")
    if (!datasetSlugs.has(id)) {
      res.status(404).type("text/plain; charset=utf-8").send("Dataset not found.")
      return
    }
    res.redirect(302, `${edgeOrigin}/datasets/${id}`)
  })

  app.use((_req, res) => {
    res.status(404).type("text/plain; charset=utf-8").send("Page not found.")
  })

  return app
}

const isEntry = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isEntry) {
  loadProjectEnv()
  const port = Number(process.env.PORT ?? process.env.MERIDIAN_PORT ?? "8789")
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error("MERIDIAN_PORT / PORT must be a TCP port.")
  }
  const host = process.env.HOST?.trim() || (process.env.PORT || process.env.RAILWAY_ENVIRONMENT ? "::" : "127.0.0.1")
  const app = createMeridianApp()
  app.listen(port, host, () => {
    console.log(`Meridian Dispatch blog listening on http://${host === "::" ? "0.0.0.0" : host}:${port} -> edge ${resolveEdgeOrigin()}`)
  })
}
