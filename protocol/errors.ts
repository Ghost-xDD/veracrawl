export const ERROR_CODES = {
  INVALID_SIGNATURE_FORMAT: 400,
  PAYMENT_OR_ZKP_REQUIRED: 402,
  PAYMENT_SETTLEMENT_FAILED: 402,
  ROYALTY_WALLET_MISMATCH: 400,
  AGENT_NOT_ACTIVE: 403,
  OWNERSHIP_VERIFICATION_FAILED: 403,
  METADATA_HASH_MISMATCH: 403,
  WORKER_KEY_REVOKED_OR_UNBOUND: 403,
  ZKP_VERIFICATION_FAILED: 403,
  REGISTRY_CONTRACT_MISMATCH: 500,
} as const

export type ErrorCode = keyof typeof ERROR_CODES

export class WireError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message)
    this.name = "WireError"
  }
}
