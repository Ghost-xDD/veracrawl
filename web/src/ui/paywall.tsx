import { useState } from "react"
import { formatAtomicEurr, type PaymentRequired } from "@protocol"
import { CopyValue, DefinitionList } from "./primitives"

export function Paywall({ challenge, title }: { challenge: PaymentRequired; title?: string }) {
  const [copied, setCopied] = useState(false)
  const price = challenge.x402.displayAmount || formatAtomicEurr(challenge.x402.amount)
  const minutes = Math.round(challenge.pass.ttlSeconds / 60)

  async function copyChallenge() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(challenge, null, 2))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section className="vc-paywall" aria-labelledby="vc-paywall-title">
      <span className="vc-kicker">HTTP 402 · {challenge.protocol}</span>
      <h2 id="vc-paywall-title">{title ?? "This page is licensed to crawlers"}</h2>
      <p>
        A browser stops here. A crawler retries with <span className="vc-mono">PAYMENT-SIGNATURE</span> or{" "}
        <span className="vc-mono">X-ZKP-PROOF</span>.
      </p>
      <div className="vc-price">
        <strong>{price}</strong>
        <span>
          {challenge.pass.quotaRequests} requests
          <br />
          {minutes} minutes
        </span>
      </div>
      <div className="vc-tracks">
        <article className="vc-track">
          <h3>Commercial</h3>
          <p>Scheme {challenge.x402.scheme} on {challenge.x402.network}. The crawler account pays {challenge.x402.asset}. The sponsor pays the CCD fee.</p>
          <DefinitionList
            rows={[
              { term: "Pay to", value: challenge.x402.payTo },
              { term: "Sponsor", value: challenge.x402.extra.feePayer },
              { term: "Amount", value: challenge.x402.amount },
              { term: "Expires", value: `${challenge.x402.maxTimeoutSeconds}s` },
            ]}
          />
        </article>
        <article className="vc-track">
          <h3>Academic</h3>
          <p>The same quota, at no charge, when the Web3 ID verifier accepts the proof. Attribute values stay inside the proof.</p>
          <DefinitionList
            rows={[
              { term: "Verifier", value: challenge.zkp.verifierUrl },
              { term: "Challenge", value: challenge.zkp.challenge },
              { term: "Statement", value: challenge.zkp.statement.map(describeStatement).join(" ") },
            ]}
          />
        </article>
      </div>
      <div className="vc-stack" style={{ marginTop: 16 }}>
        <CopyValue value={challenge.publisher.tdmPolicyHash} label="policy hash" />
        <CopyValue value={challenge.publisher.royaltyWallet} label="royalty account" />
      </div>
      <p style={{ marginTop: 16 }}>
        <button className="vc-button" type="button" onClick={() => void copyChallenge()}>
          {copied ? "Challenge copied" : "Copy challenge JSON"}
        </button>
      </p>
    </section>
  )
}

function describeStatement(statement: PaymentRequired["zkp"]["statement"][number]): string {
  if (statement.type === "AttributeInSet" && statement.attributeTag && statement.set) {
    return `${statement.attributeTag} in ${statement.set.join(", ")}.`
  }
  return statement.type
}
