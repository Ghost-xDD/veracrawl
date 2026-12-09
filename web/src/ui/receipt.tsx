import { formatUtc, type TdmReceipt } from "@protocol"
import { CopyValue, DefinitionList, Status } from "./primitives"

export function ReceiptCard({ receipt, linkExplorer = true }: { receipt: TdmReceipt; linkExplorer?: boolean }) {
  const mode = receipt.authorization.clearanceMode === "web3id_zkp" ? "Academic proof" : "Sponsored EURQ"
  const explorer = linkExplorer ? receipt.authorization.explorerUrl : null

  return (
    <article className="vc-receipt">
      <span className="vc-kicker">{formatUtc(receipt.issuedAt)}</span>
      <h2 style={{ fontFamily: "var(--serif)", fontWeight: 500, fontSize: 28, letterSpacing: "-0.03em", margin: "6px 0 12px" }}>
        {receipt.receiptId}
      </h2>
      <Status state={receipt.authorization.clearanceMode === "web3id_zkp" ? "ok" : "active"}>{mode}</Status>
      <div style={{ height: 12 }} />
      <DefinitionList
        rows={[
          { term: "Resource", value: receipt.resource.url },
          { term: "Content hash", value: receipt.resource.contentSha256 },
          { term: "Worker", value: receipt.authorization.workerKeyId },
          { term: "Policy", value: receipt.authorization.tdmPolicyHash },
          { term: "Settlement", value: receipt.authorization.settlementTxHash },
          { term: "Royalty", value: receipt.authorization.publisherRoyaltyWallet },
        ]}
      />
      <div style={{ height: 12 }} />
      <CopyValue value={receipt.publisherSignature} label="signature" />
      {explorer ? (
        <p style={{ marginTop: 12 }}>
          <a className="vc-textlink" href={explorer}>
            Settlement on CCDExplorer
          </a>
        </p>
      ) : (
        <p className="vc-empty" style={{ marginTop: 12 }}>
          Explorer link appears after a live settlement.
        </p>
      )}
    </article>
  )
}
