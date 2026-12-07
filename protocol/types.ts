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
    asset: "EURR"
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
    asset: "EURR"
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
    asset: "EURR"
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
    title: "The 2026 training report",
    dek: "What this archive licenses to retrieval and training systems.",
  },
  {
    kind: "article",
    slug: "citation-rules",
    title: "Citation rules for model output",
    dek: "How a cleared crawl may name this publisher.",
  },
  {
    kind: "article",
    slug: "corpus-notes",
    title: "Corpus notes, March",
    dek: "Scope notes that travel with the policy hash.",
  },
  {
    kind: "article",
    slug: "rag-terms",
    title: "RAG license terms",
    dek: "Retrieval is priced with the same pass as training.",
  },
  {
    kind: "dataset",
    slug: "concordance",
    title: "Concordance sample",
    dek: "A small JSON set behind the same gate as the articles.",
  },
]

export function resourcePath(resource: Pick<DemoResource, "kind" | "slug">): string {
  return resource.kind === "article" ? `/articles/${resource.slug}` : `/datasets/${resource.slug}`
}

export function findDemoResource(path: string): DemoResource | undefined {
  return DEMO_RESOURCES.find((resource) => resourcePath(resource) === path)
}
