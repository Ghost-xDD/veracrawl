import { useEffect, useState } from "react"
import { DEMO_RESOURCES, createVeraCrawlClient, resourcePath, type GateResult } from "@protocol"
import { ErrorBlock, LoadingBlock, Paywall } from "../ui"

const client = createVeraCrawlClient()

export function ChallengePage() {
  const [path, setPath] = useState("/articles/2026-ai-report")
  const [custom, setCustom] = useState("")
  const [result, setResult] = useState<GateResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancel = false
    setResult(null)
    setError(null)
    client
      .gate(path)
      .then((next) => {
        if (!cancel) setResult(next)
      })
      .catch((reason: unknown) => {
        if (!cancel) setError(reason instanceof Error ? reason.message : "The edge did not answer.")
      })
    return () => {
      cancel = true
    }
  }, [path])

  return (
    <>
      <header className="vc-pagehead">
        <h1>Challenge</h1>
        <p className="vc-dek">A protected fetch returns the 402 the crawler has to settle. The paywall is the same component a publisher page can embed.</p>
      </header>
      <div className="vc-choices">
        {DEMO_RESOURCES.map((resource) => {
          const resourceUrl = resourcePath(resource)
          return (
            <button
              key={resourceUrl}
              className="vc-choice"
              type="button"
              aria-current={resourceUrl === path ? "true" : undefined}
              onClick={() => setPath(resourceUrl)}
            >
              <span>{resource.title}</span>
              <small>{resourceUrl}</small>
            </button>
          )
        })}
      </div>
      <form
        className="vc-card"
        style={{ marginBottom: 16 }}
        onSubmit={(event) => {
          event.preventDefault()
          if (custom.startsWith("/")) setPath(custom)
        }}
      >
        <label htmlFor="custom-path">Any other path</label>
        <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
          <input
            id="custom-path"
            value={custom}
            onChange={(event) => setCustom(event.target.value)}
            placeholder="/articles/missing"
            style={{ flex: 1, font: "inherit", padding: "8px 10px", border: "1px solid var(--line)", background: "var(--sheet)" }}
          />
          <button className="vc-button" type="submit">
            Fetch
          </button>
        </div>
      </form>
      {error ? <ErrorBlock title="Could not read the gate" detail={error} /> : null}
      {!error && !result ? <LoadingBlock label={`Fetching ${path}`} /> : null}
      {result?.kind === "challenge" ? <Paywall challenge={result.challenge} title={path} /> : null}
      {result?.kind === "cleared" ? (
        <article className="vc-card">
          <h2>Cleared</h2>
          <p>The edge returned 200 with {result.receipt ? `receipt ${result.receipt.receiptId}` : "no receipt header"}.</p>
        </article>
      ) : null}
      {result?.kind === "denied" ? <ErrorBlock title={`${result.status} ${result.code}`} detail={result.message} /> : null}
    </>
  )
}
