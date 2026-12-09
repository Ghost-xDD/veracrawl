import { randomBytes } from "node:crypto"
import {
  AccountAddress,
  type AccountTransactionSignature,
  ConcordiumGRPCWebClient,
  verifyMessageSignature,
} from "@concordium/web-sdk"
import type { Request } from "express"
import { SignJWT, jwtVerify } from "jose"
import { WireError } from "../protocol/errors"
import type { AuthChallenge, AuthSession, AuthVerifyResult } from "../protocol/types"

const DEFAULT_GRPC_URL = "https://grpc.testnet.concordium.com"
const DEFAULT_GRPC_PORT = 20000
const CHALLENGE_TTL_MS = 5 * 60 * 1000
const SESSION_TTL_SECONDS = 12 * 60 * 60
const MAX_PENDING_CHALLENGES = 1000

export type VerifyConcordiumSignature = (input: {
  address: string
  message: string
  signature: AccountTransactionSignature
}) => Promise<boolean>

export type CreatePublisherAuthOptions = {
  publisherName: string
  publisherOwnerAccount: string
  allowlist?: string[]
  sessionSecret?: string
  grpcUrl?: string
  grpcPort?: number
  verifySignature?: VerifyConcordiumSignature
}

type PendingChallenge = {
  address: string
  message: string
  expiresAtMs: number
}

function isValidAccountAddress(address: string): boolean {
  try {
    AccountAddress.fromBase58(address)
    return true
  } catch {
    return false
  }
}

function parseAllowlist(ownerAccount: string, explicit?: string[]): Set<string> | null {
  const configured = (explicit ?? (process.env.PUBLISHER_AUTH_ACCOUNTS?.split(",") ?? []))
    .map((value) => value.trim())
    .filter(Boolean)

  const allowed = new Set<string>()
  if (isValidAccountAddress(ownerAccount)) allowed.add(ownerAccount)
  for (const entry of configured) {
    if (isValidAccountAddress(entry)) allowed.add(entry)
  }
  return allowed.size > 0 ? allowed : null
}

function createDefaultSignatureVerifier(grpcUrl: string, grpcPort: number): VerifyConcordiumSignature {
  const client = new ConcordiumGRPCWebClient(grpcUrl, grpcPort)
  return async ({ address, message, signature }) => {
    const accountInfo = await client.getAccountInfo(AccountAddress.fromBase58(address))
    return verifyMessageSignature(message, signature, accountInfo)
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header("authorization")
  if (!header) return null
  const match = header.match(/^Bearer\s+(.+)$/i)
  return match ? match[1].trim() || null : null
}

export function createPublisherAuth(options: CreatePublisherAuthOptions) {
  const secretBytes = new TextEncoder().encode(
    options.sessionSecret ?? (process.env.SESSION_SECRET?.trim() || randomBytes(32).toString("hex")),
  )
  const allowedAccounts = parseAllowlist(options.publisherOwnerAccount, options.allowlist)
  const verifySignature =
    options.verifySignature ??
    createDefaultSignatureVerifier(
      options.grpcUrl ?? process.env.CONCORDIUM_GRPC_URL?.trim() ?? DEFAULT_GRPC_URL,
      options.grpcPort ?? Number(process.env.CONCORDIUM_GRPC_PORT ?? DEFAULT_GRPC_PORT),
    )

  const pending = new Map<string, PendingChallenge>()

  function pruneExpired(now: number) {
    for (const [nonce, entry] of pending) {
      if (entry.expiresAtMs <= now) pending.delete(nonce)
    }
    while (pending.size >= MAX_PENDING_CHALLENGES) {
      const oldest = pending.keys().next().value
      if (!oldest) break
      pending.delete(oldest)
    }
  }

  function assertAllowedAccount(address: string) {
    if (!isValidAccountAddress(address)) {
      throw new WireError("Invalid Concordium account address.", 400, "INVALID_ADDRESS")
    }
    if (allowedAccounts && !allowedAccounts.has(address)) {
      throw new WireError(
        "This Concordium account is not authorized for this publisher workspace.",
        403,
        "FORBIDDEN",
      )
    }
  }

  return {
    issueChallenge(address: string): AuthChallenge {
      assertAllowedAccount(address)
      const now = Date.now()
      pruneExpired(now)

      const nonce = randomBytes(32).toString("hex")
      const issuedAt = new Date(now).toISOString()
      const expiresAtMs = now + CHALLENGE_TTL_MS
      const message = [
        "VeraCrawl Publisher Workspace",
        `Sign in to manage ${options.publisherName}`,
        "",
        `Account: ${address}`,
        `Nonce: ${nonce}`,
        `Issued: ${issuedAt}`,
      ].join("\n")

      pending.set(nonce, { address, message, expiresAtMs })
      return { nonce, message, expiresAt: new Date(expiresAtMs).toISOString() }
    },

    async verifyChallenge(input: {
      address: string
      nonce: string
      signature: unknown
    }): Promise<AuthVerifyResult> {
      if (typeof input.address !== "string" || typeof input.nonce !== "string" || !input.signature) {
        throw new WireError("address, nonce, and signature are required.", 400, "INVALID_REQUEST")
      }

      const record = pending.get(input.nonce)
      pending.delete(input.nonce)
      if (!record || record.expiresAtMs <= Date.now() || record.address !== input.address) {
        throw new WireError("Auth challenge is missing or expired. Request a new challenge.", 401, "INVALID_CHALLENGE")
      }

      assertAllowedAccount(input.address)

      let verified = false
      try {
        verified = await verifySignature({
          address: input.address,
          message: record.message,
          signature: input.signature as AccountTransactionSignature,
        })
      } catch {
        verified = false
      }

      if (!verified) {
        throw new WireError("Concordium wallet signature verification failed.", 401, "INVALID_SIGNATURE")
      }

      const expiresAtMs = Date.now() + SESSION_TTL_SECONDS * 1000
      const token = await new SignJWT({ role: "publisher" })
        .setProtectedHeader({ alg: "HS256" })
        .setSubject(input.address)
        .setIssuedAt()
        .setExpirationTime(Math.floor(expiresAtMs / 1000))
        .sign(secretBytes)

      return {
        token,
        session: {
          address: input.address,
          role: "publisher",
          expiresAt: new Date(expiresAtMs).toISOString(),
        },
      }
    },

    async verifySession(token: string): Promise<AuthSession | null> {
      try {
        const { payload } = await jwtVerify(token, secretBytes, { algorithms: ["HS256"] })
        if (typeof payload.sub !== "string" || payload.role !== "publisher" || typeof payload.exp !== "number") {
          return null
        }
        return {
          address: payload.sub,
          role: "publisher",
          expiresAt: new Date(payload.exp * 1000).toISOString(),
        }
      } catch {
        return null
      }
    },
  }
}
