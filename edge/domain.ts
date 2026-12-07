export type DomainMode = "dns_well_known" | "concordium_vcdc"

export type DomainCard = {
  did?: string
  agentId?: string
}

export function createDomainVerifier(mode: DomainMode) {
  if (mode === "concordium_vcdc") {
    throw new Error("VCDC domain verification is not in the testnet MVP.")
  }
  return {
    mode,
    verify(card: DomainCard, expected: { did: string; agentId: string }): boolean {
      return card.did === expected.did && card.agentId === expected.agentId
    },
  }
}
