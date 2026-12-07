import { useState } from "react"
import { shorten } from "@protocol"

export function Status({ state, children }: { state: "active" | "revoked" | "ok" | "danger" | "warn" | "unknown"; children: string }) {
  return (
    <span className="vc-status" data-state={state}>
      <i aria-hidden="true" />
      {children}
    </span>
  )
}

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [note, setNote] = useState("")

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setNote("Copied")
    } catch {
      setNote("Copy unavailable")
    }
    window.setTimeout(() => setNote(""), 1600)
  }

  return (
    <div className="vc-hash">
      <code title={value}>{shorten(value, 14, 8)}</code>
      <button className="vc-button" type="button" onClick={() => void copy()}>
        {note || `Copy ${label}`}
      </button>
    </div>
  )
}

export function DefinitionList({ rows }: { rows: Array<{ term: string; value: string | null | undefined }> }) {
  return (
    <dl className="vc-dl">
      {rows.map((row) => (
        <span key={row.term} style={{ display: "contents" }}>
          <dt>{row.term}</dt>
          <dd>{row.value && row.value.length > 0 ? row.value : "Waiting"}</dd>
        </span>
      ))}
    </dl>
  )
}

export function LoadingBlock({ label }: { label: string }) {
  return (
    <div aria-busy="true" aria-live="polite">
      <span className="vc-kicker">{label}</span>
      <div className="vc-skeleton" />
      <div className="vc-skeleton" />
      <div className="vc-skeleton" />
    </div>
  )
}

export function ErrorBlock({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="vc-error" role="alert">
      <strong>{title}</strong>
      <p>{detail}</p>
    </div>
  )
}
