import type { ConsoleSnapshot, PaymentRequired, TdmPolicy } from "../../protocol/types"

const publisher = {
  name: "Northline Archive",
  did: "did:ccd:testnet:sample-publisher-owner",
  agentId: "pending-register",
  ownerAccount: "sample-publisher-owner",
  royaltyWallet: "sample-publisher-royalty",
  tdmPolicyUrl: "/.well-known/tdm-policy.json",
  tdmPolicyHash: "sha256:dev-stub-policy",
}

export const policy: TdmPolicy = {
  protocol: "veracrawl/1.0",
  name: publisher.name,
  tdmReservation: 1,
  permittedUses: ["retrieval", "training", "citation"],
  price: {
    asset: "EURQ",
    amount: "20000",
    displayAmount: "0.02 EURQ",
    quotaRequests: 100,
    ttlSeconds: 900,
  },
  academicExemption: "A Web3 ID proof can clear the same quota when the testnet verifier accepts it.",
  authorization: "A signed receipt is the publisher's record that this crawl was licensed.",
}

export const snapshot: ConsoleSnapshot = {
  generatedAt: "2026-12-07T20:00:00Z",
  source: "dev-stub",
  health: {
    grpc: "unknown",
    cis8004: { index: 12802, subindex: 0 },
    cis8: { index: 12801, subindex: 0 },
    facilitatorUrl: "https://x402-facilitator.testnet.concordium.com",
    feePayer: null,
  },
  publisher: {
    ...publisher,
    domainVerified: false,
    domainDetail: "Domain check runs when the edge boots against fleet-state.json.",
  },
  company: {
    agentId: "pending-register",
    ownerAccount: "sample-company-owner",
  },
  pass: { quotaRequests: 100, ttlSeconds: 900 },
  price: {
    asset: "EURQ",
    amount: "20000",
    displayAmount: "0.02 EURQ",
    network: "ccd:4221332d34e1694168c2a0c0b3fd0f27",
    scheme: "exact",
  },
  workers: [
    {
      alias: "worker-alpha",
      workerKeyId: "eip155:1:secp256k1-uncompressed:04samplealpha",
      status: "active",
    },
    {
      alias: "worker-rogue",
      workerKeyId: "eip155:1:secp256k1-uncompressed:04samplerogue",
      status: "revoked",
    },
  ],
  receipts: [
    {
      receiptId: "vc_rcpt_dev_stub",
      issuedAt: "2026-12-07T20:00:00Z",
      resource: {
        url: "https://publisher.local/articles/2026-ai-report",
        httpStatus: 200,
        contentType: "text/html; charset=utf-8",
        contentSha256: "sha256:dev-stub-body",
      },
      authorization: {
        publisherDid: publisher.did,
        publisherRoyaltyWallet: publisher.royaltyWallet,
        tdmPolicyHash: publisher.tdmPolicyHash,
        crawlerAgentId: "pending-register",
        workerKeyId: "eip155:1:secp256k1-uncompressed:04samplealpha",
        clearanceMode: "x402_sponsored_eurq",
        settlementTxHash: null,
        explorerUrl: null,
      },
      publisherSignature: "ed25519:dev-stub",
    },
  ],
}

export function challengeFor(_path: string): PaymentRequired {
  return {
    error: "payment_or_zkp_required",
    protocol: "veracrawl/1.0",
    publisher: {
      did: publisher.did,
      agentId: publisher.agentId,
      royaltyWallet: publisher.royaltyWallet,
      tdmPolicyUrl: publisher.tdmPolicyUrl,
      tdmPolicyHash: publisher.tdmPolicyHash,
    },
    x402: {
      scheme: "exact",
      network: snapshot.price.network,
      asset: "EURQ",
      amount: "20000",
      displayAmount: "0.02 EURQ",
      payTo: publisher.royaltyWallet,
      maxTimeoutSeconds: 120,
      extra: { feePayer: "" },
    },
    pass: snapshot.pass,
    zkp: {
      verifierUrl: "https://web3id-verifier.testnet.concordium.com/v0/verify",
      challenge: "vc_chal_dev_stub",
      statement: [
        {
          type: "AttributeInSet",
          attributeTag: "countryOfResidence",
          set: ["DE", "FR", "NL", "DK", "SE", "GB", "US", "CA", "NG", "KE"],
        },
      ],
      quotaRequests: 100,
      ttlSeconds: 900,
    },
  }
}
