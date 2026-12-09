const MCP_URL = "https://agent-registry-mcp.concordium.com/mcp"

export const NETWORK = "testnet"
export const CIS8 = { index: 12801, subindex: 0 }
export const EDGE_ORIGIN = "http://127.0.0.1:8787"

export function edgeOrigin(): string {
  return (process.env.EDGE_ORIGIN?.trim() || process.env.EDGE_URL?.trim() || EDGE_ORIGIN).replace(/\/$/, "")
}

export type BuiltUpdate = {
  contract_address: { index: number; subindex: number }
  receive_name: string
  parameter_hex: string
  suggested_energy: number
}

export async function registryCall(name: string, args: Record<string, unknown>): Promise<unknown> {
  const response = await fetch(MCP_URL, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: { network: NETWORK, ...args } },
    }),
  })
  if (!response.ok) throw new Error(`Agent registry ${name} returned HTTP ${response.status}.`)
  const body = (await response.json()) as {
    error?: { message?: string }
    result?: { isError?: boolean; content?: Array<{ text?: string }> }
  }
  if (body.error) throw new Error(body.error.message || `Agent registry ${name} failed.`)
  const text = body.result?.content?.[0]?.text
  if (!text) throw new Error(`Agent registry ${name} returned an empty payload.`)
  const parsed: unknown = JSON.parse(text)
  if (body.result?.isError) {
    const message = parsed && typeof parsed === "object" && "message" in parsed ? String(parsed.message) : text
    throw new Error(message)
  }
  return parsed
}

export function asBuiltUpdate(value: unknown): BuiltUpdate {
  if (!value || typeof value !== "object") throw new Error("Agent registry returned a payload that is not an object.")
  const record = value as Record<string, unknown>
  const address = record.contract_address
  if (!address || typeof address !== "object") throw new Error("Agent registry payload has no contract address.")
  const index = (address as { index?: unknown }).index
  const subindex = (address as { subindex?: unknown }).subindex
  if (typeof record.receive_name !== "string" || typeof record.parameter_hex !== "string") {
    throw new Error("Agent registry payload has no receive name or parameter.")
  }
  if (typeof index !== "number" || typeof subindex !== "number") {
    throw new Error("Agent registry payload has no contract index.")
  }
  const energy = typeof record.suggested_energy === "number" ? record.suggested_energy : 100000
  return {
    contract_address: { index, subindex },
    receive_name: record.receive_name,
    parameter_hex: record.parameter_hex,
    suggested_energy: energy,
  }
}

export function hexField(value: unknown, names: string[]): string {
  if (!value || typeof value !== "object") throw new Error("Agent registry response has no hex field.")
  const record = value as Record<string, unknown>
  for (const name of names) {
    const field = record[name]
    if (typeof field === "string" && /^[0-9a-fA-F]+$/.test(field)) return field.toLowerCase()
  }
  throw new Error(`Agent registry response is missing ${names.join(" or ")}.`)
}

export function collectTokenIds(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) collectTokenIds(item, found)
    return found
  }
  if (typeof value === "string" && /^[0-9a-fA-F]+$/.test(value) && value.length >= 18) {
    const bytes = Buffer.from(value, "hex")
    for (let index = 0; index < bytes.length - 9; index += 1) {
      if (bytes[index] === 0xf0 && bytes[index + 1] === 0x08) found.push(bytes.readBigUInt64LE(index + 2).toString())
    }
  }
  if (!value || typeof value !== "object") return found
  const record = value as Record<string, unknown>
  for (const key of ["token_id", "tokenId"]) {
    const token = record[key]
    if (typeof token === "number" && Number.isSafeInteger(token)) found.push(String(token))
    if (typeof token === "string" && /^\d+$/.test(token)) found.push(token)
  }
  for (const nested of Object.values(record)) collectTokenIds(nested, found)
  return found
}
