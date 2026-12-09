import { createHash } from "node:crypto"
import type { PaymentRequired, TdmPolicy } from "../protocol/types"
import { PASS_ASSET, type EdgeSettings } from "./config"

export const ZKP_VERIFIER_URL = "https://web3id-verifier.testnet.concordium.com/v0/verify"
export const POLICY_PATH = "/.well-known/tdm-policy.json"

const COUNTRIES = ["DE", "FR", "NL", "DK", "SE", "GB", "US", "CA", "NG", "KE"]

export function absolutePolicyUrl(protocol: string, host: string | undefined): string {
  if (!host) return POLICY_PATH
  return `${protocol}://${host}${POLICY_PATH}`
}

export function challengeFor(
  settings: EdgeSettings,
  policy: TdmPolicy,
  policyHash: string,
  pathname: string,
  policyUrl: string,
): PaymentRequired {
  const id = createHash("sha256").update(pathname).digest("hex").slice(0, 8)
  return {
    error: "payment_or_zkp_required",
    protocol: "veracrawl/1.0",
    publisher: {
      did: settings.publisher.did,
      agentId: settings.publisher.agentId,
      royaltyWallet: settings.publisher.royaltyWallet,
      tdmPolicyUrl: policyUrl,
      tdmPolicyHash: policyHash,
    },
    x402: {
      scheme: "exact",
      network: settings.network,
      asset: PASS_ASSET,
      amount: policy.price.amount,
      displayAmount: policy.price.displayAmount,
      payTo: settings.publisher.royaltyWallet,
      maxTimeoutSeconds: 120,
      extra: { feePayer: settings.feePayer ?? "" },
    },
    pass: {
      quotaRequests: policy.price.quotaRequests,
      ttlSeconds: policy.price.ttlSeconds,
    },
    zkp: {
      verifierUrl: ZKP_VERIFIER_URL,
      challenge: `vc_chal_${id}`,
      statement: [{ type: "AttributeInSet", attributeTag: "countryOfResidence", set: [...COUNTRIES] }],
      quotaRequests: policy.price.quotaRequests,
      ttlSeconds: policy.price.ttlSeconds,
    },
  }
}
