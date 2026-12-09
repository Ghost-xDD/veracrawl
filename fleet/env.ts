import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

export const repoRoot = root
export const fleetStatePath = path.join(root, "fleet-state.json")
export const fleetKeysPath = path.join(root, "fleet-keys.json")
export const fleetProgressPath = path.join(root, "fleet-progress.json")
export const publisherCardPath = path.join(root, "edge/content/publisher-agent-card.json")
export const companyCardPath = path.join(root, "edge/content/company-agent-card.json")

function loadEnvFile(file: string) {
  if (!existsSync(file)) return
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("#")) continue
    const split = trimmed.indexOf("=")
    if (split <= 0) continue
    const key = trimmed.slice(0, split).trim()
    let value = trimmed.slice(split + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

export function loadProjectEnv() {
  loadEnvFile(path.join(root, ".env"))
}

export function requireEnv(name: string): string {
  loadProjectEnv()
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`${name} is empty.`)
  return value
}

export function readFleetStateText(explicitPath?: string): string | null {
  loadProjectEnv()
  if (explicitPath) {
    return existsSync(explicitPath) ? readFileSync(explicitPath, "utf8") : null
  }
  const fromEnv = process.env.FLEET_STATE_JSON?.trim()
  if (fromEnv) return fromEnv
  const file = process.env.FLEET_STATE?.trim() || fleetStatePath
  return existsSync(file) ? readFileSync(file, "utf8") : null
}
