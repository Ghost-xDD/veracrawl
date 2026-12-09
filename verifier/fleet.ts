import { readFleetStateText } from "../fleet/env.js"

export type FleetState = {
  publisher: {
    did: string
    agentId: string
    ownerAccount: string
    royaltyWallet: string
  }
  company: {
    agentId: string
    ownerAccount: string
  }
}

function text(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === "string" ? value.trim() : ""
}

export function loadFleet(): FleetState {
  const raw = readFleetStateText()
  if (!raw) throw new Error("fleet-state.json (or FLEET_STATE_JSON) is missing.")
  const parsed: unknown = JSON.parse(raw)
  if (!parsed || typeof parsed !== "object") throw new Error("fleet-state.json is empty.")
  const root = parsed as { publisher?: unknown; company?: unknown }
  if (!root.publisher || typeof root.publisher !== "object" || !root.company || typeof root.company !== "object") {
    throw new Error("fleet-state.json is missing the publisher or the company.")
  }
  const publisher = root.publisher as Record<string, unknown>
  const company = root.company as Record<string, unknown>
  const fleet: FleetState = {
    publisher: {
      did: text(publisher, "did"),
      agentId: text(publisher, "agentId"),
      ownerAccount: text(publisher, "ownerAccount"),
      royaltyWallet: text(publisher, "royaltyWallet"),
    },
    company: {
      agentId: text(company, "agentId"),
      ownerAccount: text(company, "ownerAccount"),
    },
  }
  if (!fleet.publisher.did || !fleet.publisher.agentId || !fleet.publisher.ownerAccount || !fleet.publisher.royaltyWallet) {
    throw new Error("fleet-state.json is missing a publisher field.")
  }
  if (!fleet.company.agentId || !fleet.company.ownerAccount) {
    throw new Error("fleet-state.json is missing a company field.")
  }
  return fleet
}
