import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import path from "node:path"
import { loadProjectEnv, repoRoot } from "../fleet/env.js"
import { DEMO_RESOURCES, resourcePath } from "../protocol/types.js"

loadProjectEnv()

function targetFlag(argv: string[]): "all" | "meridian" {
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--target" && argv[index + 1] === "meridian") return "meridian"
    if (argv[index] === "--target=meridian") return "meridian"
  }
  return "all"
}

function edgeOrigin(): string {
  const raw = process.env.VITE_EDGE_URL?.trim()
    || process.env.PUBLIC_EDGE_URL?.trim()
    || process.env.EDGE_URL?.trim()
    || "http://127.0.0.1:8787"
  return raw.replace(/\/$/, "")
}

function renderMeridianFrontPage(origin: string): string {
  let html = readFileSync(path.join(repoRoot, "meridian", "index.html"), "utf8")
  for (const resource of DEMO_RESOURCES) {
    const gatedUrl = `${origin}${resourcePath(resource)}`
    if (resource.kind === "article") {
      html = html.split(`./articles/${resource.slug}.html`).join(gatedUrl)
    } else {
      html = html.split(`./datasets/${resource.slug}.html`).join(gatedUrl)
    }
  }
  html = html.split('./index.html').join('./')
  return html
}

function buildMeridianOnly(origin: string) {
  const outDir = path.join(repoRoot, "dist", "meridian")
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(outDir, { recursive: true })
  writeFileSync(path.join(outDir, "index.html"), renderMeridianFrontPage(origin))
  console.log(`Built Meridian static front page -> dist/meridian (edge: ${origin})`)
}

function buildAll(origin: string) {
  const consoleBuild = path.join(repoRoot, "dist", "web")
  if (!existsSync(path.join(consoleBuild, "index.html"))) {
    throw new Error("dist/web/index.html is missing. Run `npm run build` before assembling dist/vercel.")
  }
  const outDir = path.join(repoRoot, "dist", "vercel")
  rmSync(outDir, { recursive: true, force: true })
  mkdirSync(path.join(outDir, "console"), { recursive: true })
  mkdirSync(path.join(outDir, "docs"), { recursive: true })
  mkdirSync(path.join(outDir, "meridian"), { recursive: true })

  cpSync(path.join(repoRoot, "landing", "index.html"), path.join(outDir, "index.html"))
  cpSync(path.join(repoRoot, "docs", "index.html"), path.join(outDir, "docs", "index.html"))
  cpSync(consoleBuild, path.join(outDir, "console"), { recursive: true })
  writeFileSync(path.join(outDir, "meridian", "index.html"), renderMeridianFrontPage(origin))
  console.log(`Built Vercel bundle -> dist/vercel (/, /docs, /console, /meridian -> edge: ${origin})`)
}

const mode = targetFlag(process.argv.slice(2))
const origin = edgeOrigin()
if (mode === "meridian") buildMeridianOnly(origin)
else buildAll(origin)
