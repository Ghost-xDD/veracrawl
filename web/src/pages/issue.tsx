import { Link, useParams } from "react-router-dom"
import { useEffect, useState } from "react"
import { DEMO_RESOURCES, createVeraCrawlClient, resourcePath, type GateResult } from "@protocol"
import { ErrorBlock, LoadingBlock, Paywall } from "../ui"

const articles = DEMO_RESOURCES.filter((resource) => resource.kind === "article")
const client = createVeraCrawlClient()

export function IssuePage() {
  const { slug } = useParams()
  const article = articles.find((item) => item.slug === slug) ?? articles[0]
  const selected = Boolean(slug)
  const [result, setResult] = useState<GateResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!selected || !article) return
    let cancel = false
    setResult(null)
    setError(null)
    client
      .gate(resourcePath(article))
      .then((next) => {
        if (!cancel) setResult(next)
      })
      .catch((reason: unknown) => {
        if (!cancel) setError(reason instanceof Error ? reason.message : "The edge did not answer.")
      })
    return () => {
      cancel = true
    }
  }, [selected, article])

  if (!selected) {
    return (
      <>
        <header className="vc-pagehead">
          <h1>Sample issue</h1>
          <p className="vc-dek">These paths are what the edge gates. Opening one shows the paywall a human gets, and the challenge a crawler pays.</p>
        </header>
        <div className="vc-choices">
          {articles.map((item) => (
            <Link key={item.slug} className="vc-choice" to={`/issue/${item.slug}`}>
              <span>{item.title}</span>
              <small>{item.dek}</small>
            </Link>
          ))}
        </div>
      </>
    )
  }

  return (
    <article className="vc-article">
      <Link className="vc-textlink" to="/issue">
        All pieces
      </Link>
      <h1>{article?.title}</h1>
      <p className="vc-dek">{article?.dek}</p>
      <p className="vc-withheld">The body stays on the edge until a crawler presents a CrawlPass.</p>
      <div style={{ height: 18 }} />
      {error ? <ErrorBlock title="Could not read the gate" detail={error} /> : null}
      {!error && !result ? <LoadingBlock label="Asking the edge" /> : null}
      {result?.kind === "challenge" ? <Paywall challenge={result.challenge} /> : null}
      {result?.kind === "denied" ? <ErrorBlock title={`${result.status} ${result.code}`} detail={result.message} /> : null}
      {result?.kind === "cleared" ? <p>{result.body.slice(0, 280)}</p> : null}
    </article>
  )
}
