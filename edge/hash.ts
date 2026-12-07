import { createHash } from "node:crypto"

export function sha256Prefixed(bytes: Buffer): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`
}
