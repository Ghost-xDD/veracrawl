import { HTTPFacilitatorClient } from "@x402/core/server"
import type { PaymentPayload, PaymentRequirements } from "@x402/core/types"
import { WireError } from "../protocol/errors.js"

export type VerificationResult = { ok: true } | { ok: false; reason: string }

export interface CrawlEscrowAdapter {
  mode: "x402_sponsored_batch" | "protocol_level_lock_v1"
  verifyPaymentProof(payload: PaymentPayload, requirements: PaymentRequirements): Promise<VerificationResult>
  settleOrClaim(payload: PaymentPayload, requirements: PaymentRequirements): Promise<{ txHash: string }>
}

function scrub(error: unknown, secret: string): string {
  const message = typeof error === "string" ? error : error instanceof Error ? error.message : "The facilitator request failed."
  const cleaned = secret ? message.split(secret).join("[redacted]") : message
  return cleaned.slice(0, 280) || "The facilitator request failed."
}

function settlementHash(value: string): string {
  const hex = value.trim().replace(/^0x/i, "")
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new WireError("The facilitator returned no settlement hash.", 402, "PAYMENT_SETTLEMENT_FAILED")
  }
  return hex.toLowerCase()
}

export class X402SponsoredEscrow implements CrawlEscrowAdapter {
  readonly mode = "x402_sponsored_batch" as const

  constructor(
    private readonly client: HTTPFacilitatorClient,
    private readonly apiKey: string,
  ) {}

  async verifyPaymentProof(payload: PaymentPayload, requirements: PaymentRequirements): Promise<VerificationResult> {
    try {
      const result = await this.client.verify(payload, requirements)
      if (!result.isValid) {
        return { ok: false, reason: scrub(result.invalidMessage || result.invalidReason || "The facilitator rejected the payment.", this.apiKey) }
      }
      return { ok: true }
    } catch (error) {
      return { ok: false, reason: scrub(error, this.apiKey) }
    }
  }

  async settleOrClaim(payload: PaymentPayload, requirements: PaymentRequirements): Promise<{ txHash: string }> {
    try {
      const result = await this.client.settle(payload, requirements)
      if (!result.success || !result.transaction) {
        throw new WireError(scrub(result.errorMessage || result.errorReason || "Settlement failed.", this.apiKey), 402, "PAYMENT_SETTLEMENT_FAILED")
      }
      return { txHash: settlementHash(result.transaction) }
    } catch (error) {
      if (error instanceof WireError) throw error
      throw new WireError(scrub(error, this.apiKey), 402, "PAYMENT_SETTLEMENT_FAILED")
    }
  }
}

export class ProtocolLevelLockEscrow implements CrawlEscrowAdapter {
  readonly mode = "protocol_level_lock_v1" as const

  verifyPaymentProof(): Promise<VerificationResult> {
    return Promise.reject(new Error("Protocol-level locks are not in the testnet MVP."))
  }

  settleOrClaim(): Promise<{ txHash: string }> {
    return Promise.reject(new Error("Protocol-level locks are not in the testnet MVP."))
  }
}
