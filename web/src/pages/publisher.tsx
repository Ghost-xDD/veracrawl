import { CopyValue, DefinitionList, ErrorBlock, LoadingBlock, Status } from "../ui"
import { useDesk } from "../use-desk"

export function PublisherPage() {
  const desk = useDesk()
  if (desk.status === "loading") return <LoadingBlock label="Reading the publisher" />
  if (!desk.snapshot) return <ErrorBlock title="Edge unavailable" detail={desk.error ?? "No snapshot."} />

  const { publisher, health } = desk.snapshot
  return (
    <>
      <header className="vc-pagehead">
        <h1>Publisher</h1>
        <p className="vc-dek">{publisher.name} licenses crawls through the edge. The console only shows public account addresses.</p>
      </header>
      <div className="vc-grid">
        <article className="vc-card">
          <h2>Royalty wallet</h2>
          <p>x402 payments set payTo to this account. It is the on-chain agentWallet.</p>
          <CopyValue value={publisher.royaltyWallet} label="royalty account" />
        </article>
        <article className="vc-card">
          <h2>Owner account</h2>
          <p>This account mints the agent and does not receive EURR from crawls.</p>
          <CopyValue value={publisher.ownerAccount} label="owner account" />
        </article>
      </div>
      <article className="vc-card" style={{ marginTop: 16 }}>
        <h2>Policy</h2>
        <Status state={publisher.domainVerified ? "ok" : "warn"}>{publisher.domainVerified ? "Domain bound" : "Domain unchecked"}</Status>
        <div style={{ height: 14 }} />
        <DefinitionList
          rows={[
            { term: "DID", value: publisher.did },
            { term: "Agent", value: publisher.agentId },
            { term: "Policy hash", value: publisher.tdmPolicyHash },
            { term: "Uses", value: desk.policy?.permittedUses.join(", ") },
            { term: "Sponsor", value: health.feePayer },
            { term: "Facilitator", value: health.facilitatorUrl },
          ]}
        />
        {desk.policy ? <p style={{ marginTop: 16 }}>{desk.policy.authorization}</p> : null}
      </article>
    </>
  )
}
