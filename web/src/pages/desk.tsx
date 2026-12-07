import { Link } from "react-router-dom"
import { ErrorBlock, LoadingBlock, Status } from "../ui"
import { useDesk } from "../use-desk"

export function DeskPage() {
  const desk = useDesk()
  if (desk.status === "loading") return <LoadingBlock label="Reading the edge" />
  if (desk.status === "error" || !desk.snapshot) return <ErrorBlock title="Edge unavailable" detail={desk.error ?? "No snapshot."} />

  const { snapshot } = desk
  const grpc = snapshot.health.grpc

  return (
    <>
      {snapshot.source === "dev-stub" ? (
        <p className="vc-banner">Dev stub is answering the public edge routes. Set EDGE_URL to the Express gate when it is listening.</p>
      ) : null}
      <header className="vc-pagehead">
        <h1>{snapshot.publisher.name}</h1>
        <p className="vc-dek">Commercial crawls settle to the royalty account. Academic proofs clear the same pass without a payment.</p>
      </header>
      <section className="vc-metrics" aria-label="Gate terms">
        <article className="vc-metric">
          <span>Price</span>
          <strong>{snapshot.price.displayAmount}</strong>
          <em>
            {snapshot.pass.quotaRequests} requests / {Math.round(snapshot.pass.ttlSeconds / 60)} min
          </em>
        </article>
        <article className="vc-metric">
          <span>Sponsor</span>
          <strong>{snapshot.health.feePayer ? "Set" : "Waiting"}</strong>
          <em>{snapshot.health.feePayer ?? "GET /supported"}</em>
        </article>
        <article className="vc-metric">
          <span>Node</span>
          <strong>{grpc === "ok" ? "Reachable" : grpc === "down" ? "Down" : "Unknown"}</strong>
          <em>
            CIS-8004 &lt;{snapshot.health.cis8004.index},{snapshot.health.cis8004.subindex}&gt;
          </em>
        </article>
        <article className="vc-metric">
          <span>Domain</span>
          <strong>{snapshot.publisher.domainVerified ? "Bound" : "Unchecked"}</strong>
          <em>{snapshot.publisher.domainDetail}</em>
        </article>
      </section>
      <div className="vc-grid">
        <article className="vc-card">
          <h2>Custody</h2>
          <p>Royalties land on the agent wallet. The owner account administers the agent and does not receive the crawl fee.</p>
          <Status state={snapshot.publisher.ownerAccount === snapshot.publisher.royaltyWallet ? "danger" : "ok"}>
            {snapshot.publisher.ownerAccount === snapshot.publisher.royaltyWallet ? "Wallets match" : "Wallets are separate"}
          </Status>
          <div style={{ height: 14 }} />
          <p>
            <Link className="vc-textlink" to="/publisher">
              Publisher record
            </Link>
            {" · "}
            <Link className="vc-textlink" to="/issue">
              Sample issue
            </Link>
          </p>
        </article>
        <article className="vc-card">
          <h2>Workers</h2>
          <p>
            {snapshot.workers.filter((worker) => worker.status === "active").length} active,{" "}
            {snapshot.workers.filter((worker) => worker.status === "revoked").length} revoked.
          </p>
          <p>
            <Link className="vc-textlink" to="/fleet">
              Fleet status
            </Link>
          </p>
        </article>
      </div>
    </>
  )
}
