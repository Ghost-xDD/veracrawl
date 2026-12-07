import { ErrorBlock, LoadingBlock, ReceiptCard } from "../ui"
import { useDesk } from "../use-desk"

export function ReceiptsPage() {
  const desk = useDesk()
  if (desk.status === "loading") return <LoadingBlock label="Reading receipts" />
  if (!desk.snapshot) return <ErrorBlock title="Edge unavailable" detail={desk.error ?? "No snapshot."} />

  const live = desk.snapshot.source === "edge"

  return (
    <>
      <header className="vc-pagehead">
        <h1>Receipts</h1>
        <p className="vc-dek">Each cleared response carries X-Concordium-TDM-Receipt. export-art53.ts in crawler/ checks the signature and writes the summary.</p>
      </header>
      {desk.snapshot.receipts.length === 0 ? (
        <p className="vc-empty">No receipts yet. A cleared crawl appends one here.</p>
      ) : (
        <div className="vc-stack">
          {desk.snapshot.source === "dev-stub" ? <p className="vc-banner">This ledger is the dev stub. It is not an on-chain settlement.</p> : null}
          {desk.snapshot.receipts.map((receipt) => (
            <ReceiptCard key={receipt.receiptId} receipt={receipt} linkExplorer={live} />
          ))}
        </div>
      )}
    </>
  )
}
