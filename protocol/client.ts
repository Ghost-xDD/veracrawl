import { WireError } from "./errors"
import { decodeReceiptHeader, parseChallenge, parsePolicy, parseSnapshot } from "./parse"
import type { AuthChallenge, AuthSession, AuthVerifyResult, ConsoleSnapshot, PaymentRequired, TdmPolicy, TdmReceipt } from "./types"

export type GateResult =
  | { kind: "challenge"; status: 402; challenge: PaymentRequired }
  | { kind: "cleared"; status: 200; contentType: string; body: string; receipt: TdmReceipt | null; pass: string | null }
  | { kind: "denied"; status: number; code: string; message: string }

function originOf(origin: string): string {
  return origin.replace(/\/$/, "")
}

async function readError(response: Response): Promise<{ code: string; message: string }> {
  try {
    const value: unknown = await response.json()
    if (typeof value === "object" && value !== null) {
      const record = value as Record<string, unknown>
      const code = typeof record.error === "string" ? record.error : "REQUEST_FAILED"
      const message = typeof record.message === "string" ? record.message : response.statusText
      return { code, message }
    }
  } catch {
    // The body was not JSON.
  }
  return { code: "REQUEST_FAILED", message: response.statusText || `HTTP ${response.status}` }
}

export function createVeraCrawlClient(origin = "") {
  const base = originOf(origin)

  return {
    async snapshot(token?: string): Promise<ConsoleSnapshot> {
      const headers: Record<string, string> = { accept: "application/json" }
      if (token) headers.authorization = `Bearer ${token}`
      const response = await fetch(`${base}/console/snapshot`, { headers })
      if (!response.ok) {
        const error = await readError(response)
        throw new WireError(error.message, response.status, error.code)
      }
      return parseSnapshot(await response.json())
    },

    async authChallenge(address: string): Promise<AuthChallenge> {
      const response = await fetch(`${base}/auth/challenge`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ address }),
      })
      if (!response.ok) {
        const error = await readError(response)
        throw new WireError(error.message, response.status, error.code)
      }
      return (await response.json()) as AuthChallenge
    },

    async authVerify(input: { address: string; nonce: string; signature: unknown }): Promise<AuthVerifyResult> {
      const response = await fetch(`${base}/auth/verify`, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify(input),
      })
      if (!response.ok) {
        const error = await readError(response)
        throw new WireError(error.message, response.status, error.code)
      }
      return (await response.json()) as AuthVerifyResult
    },

    async authSession(token: string): Promise<AuthSession | null> {
      const response = await fetch(`${base}/auth/session`, {
        headers: { accept: "application/json", authorization: `Bearer ${token}` },
      })
      if (response.status === 401) return null
      if (!response.ok) {
        const error = await readError(response)
        throw new WireError(error.message, response.status, error.code)
      }
      return (await response.json()) as AuthSession
    },

    async policy(): Promise<TdmPolicy> {
      const response = await fetch(`${base}/.well-known/tdm-policy.json`, { headers: { accept: "application/json" } })
      if (!response.ok) {
        const error = await readError(response)
        throw new WireError(error.message, response.status, error.code)
      }
      return parsePolicy(await response.json())
    },

    async gate(path: string): Promise<GateResult> {
      if (!path.startsWith("/")) {
        throw new WireError("Protected paths start with /.", 400, "INVALID_PATH")
      }
      const response = await fetch(`${base}${path}`, { headers: { accept: "application/json, text/html" } })
      if (response.status === 402) {
        return { kind: "challenge", status: 402, challenge: parseChallenge(await response.json()) }
      }
      if (response.status === 200) {
        return {
          kind: "cleared",
          status: 200,
          contentType: response.headers.get("content-type") ?? "",
          body: await response.text(),
          receipt: decodeReceiptHeader(response.headers.get("x-concordium-tdm-receipt")),
          pass: response.headers.get("x-veracrawl-pass"),
        }
      }
      const error = await readError(response)
      return { kind: "denied", status: response.status, code: error.code, message: error.message }
    },
  }
}

export type VeraCrawlClient = ReturnType<typeof createVeraCrawlClient>
