export type ContractRef = {
  index: number
  subindex: number
}

export type ZkpStatement = {
  type: string
  attributeTag?: string
  set?: string[]
}

export type PaymentRequired = {
  error: "payment_or_zkp_required"
  protocol: "veracrawl/1.0"
  publisher: {
    did: string
    agentId: string
    royaltyWallet: string
    tdmPolicyUrl: string
    tdmPolicyHash: string
  }
  x402: {
    scheme: "exact"
    network: string
    asset: "EURQ"
    amount: string
    displayAmount: string
    payTo: string
    maxTimeoutSeconds: number
    extra: {
      feePayer: string
    }
  }
  pass: {
    quotaRequests: number
    ttlSeconds: number
  }
  zkp: {
    verifierUrl: string
    challenge: string
    statement: ZkpStatement[]
    quotaRequests: number
    ttlSeconds: number
  }
}

export type ClearanceMode = "x402_sponsored_eurq" | "web3id_zkp"

export type TdmReceipt = {
  receiptId: string
  issuedAt: string
  resource: {
    url: string
    httpStatus: number
    contentType: string
    contentSha256: string
  }
  authorization: {
    publisherDid: string
    publisherRoyaltyWallet: string
    tdmPolicyHash: string
    crawlerAgentId: string
    workerKeyId: string
    clearanceMode: ClearanceMode
    settlementTxHash: string | null
    explorerUrl: string | null
  }
  publisherSignature: string
}

export type WorkerStatus = "active" | "revoked"

export type ConsoleSnapshot = {
  generatedAt: string
  source: "edge" | "dev-stub"
  health: {
    grpc: "ok" | "down" | "unknown"
    cis8004: ContractRef
    cis8: ContractRef
    facilitatorUrl: string
    feePayer: string | null
  }
  publisher: {
    name: string
    did: string
    agentId: string
    ownerAccount: string
    royaltyWallet: string
    tdmPolicyUrl: string
    tdmPolicyHash: string
    domainVerified: boolean
    domainDetail: string
  }
  company: {
    agentId: string
    ownerAccount: string
  }
  pass: {
    quotaRequests: number
    ttlSeconds: number
  }
  price: {
    asset: "EURQ"
    amount: string
    displayAmount: string
    network: string
    scheme: "exact"
  }
  workers: Array<{
    alias: string
    workerKeyId: string
    status: WorkerStatus
  }>
  receipts: TdmReceipt[]
}

export type TdmPolicy = {
  protocol: "veracrawl/1.0"
  name: string
  tdmReservation: 1
  permittedUses: string[]
  price: {
    asset: "EURQ"
    amount: string
    displayAmount: string
    quotaRequests: number
    ttlSeconds: number
  }
  academicExemption: string
  authorization: string
}

export type DemoResource = {
  kind: "article" | "dataset"
  slug: string
  title: string
  dek: string
}

export const DEMO_RESOURCES: readonly DemoResource[] = [
  {
    kind: "article",
    slug: "2026-ai-report",
    title: "Q4 2026 European Sovereign AI & Cloud Margin Report",
    dek: "Audited Q4 revenue (€253.0M), 1,800 bps gross-margin spread, power pricing, and churn across six European operators.",
  },
  {
    kind: "article",
    slug: "citation-rules",
    title: "Attribution, Provenance & EU AI Act Article 53 Standards",
    dek: "SHA-256 receipt attribution rules, Q4 scraper distortion benchmarks, and DSM Art. 3 academic research terms.",
  },
  {
    kind: "article",
    slug: "corpus-notes",
    title: "Q4 2026 Field Audit & Facility Methodology Notes",
    dek: "48- vs. 60-month GPU depreciation adjustments, Frankfurt grid curtailment (-210 bps), and Luleå waste-heat credits (+180 bps).",
  },
  {
    kind: "article",
    slug: "rag-terms",
    title: "Enterprise RAG Unit Economics & Corpus Licensing Benchmarks, Q4 2026",
    dek: "€1.84 median COGS per 1,000 grounded queries across 38 deployments; metered 0.02 EURQ passes vs. €45,000 bilateral floors.",
  },
  {
    kind: "dataset",
    slug: "concordance",
    title: "Q4 2026 Sovereign Cloud Operator Concordance (JSON)",
    dek: "Primary six-facility financial, power, utilization, and RAG unit-economics records behind the HTTP 402 gate.",
  },
]

export type AuthChallenge = {
  nonce: string
  message: string
  expiresAt: string
}

export type AuthSession = {
  address: string
  role: "publisher"
  expiresAt: string
}

export type AuthVerifyResult = {
  token: string
  session: AuthSession
}

export function resourcePath(resource: Pick<DemoResource, "kind" | "slug">): string {
  return resource.kind === "article" ? `/articles/${resource.slug}` : `/datasets/${resource.slug}`
}

export function findDemoResource(path: string): DemoResource | undefined {
  return DEMO_RESOURCES.find((resource) => resourcePath(resource) === path)
}
