import { useEffect, useState } from "react"
import { createVeraCrawlClient, WireError, type ConsoleSnapshot, type TdmPolicy } from "@protocol"

export type Desk = {
  status: "loading" | "ready" | "error"
  snapshot: ConsoleSnapshot | null
  policy: TdmPolicy | null
  error: string | null
}

const client = createVeraCrawlClient()

export function useDesk(): Desk {
  const [desk, setDesk] = useState<Desk>({ status: "loading", snapshot: null, policy: null, error: null })

  useEffect(() => {
    let cancel = false
    Promise.allSettled([client.snapshot(), client.policy()]).then(([snapshot, policy]) => {
      if (cancel) return
      const snapshotValue = snapshot.status === "fulfilled" ? snapshot.value : null
      const policyValue = policy.status === "fulfilled" ? policy.value : null
      const failure = snapshot.status === "rejected" ? snapshot.reason : policy.status === "rejected" ? policy.reason : null
      if (!snapshotValue && !policyValue) {
        const message = failure instanceof WireError ? failure.message : "The edge did not answer."
        setDesk({ status: "error", snapshot: null, policy: null, error: message })
        return
      }
      setDesk({ status: "ready", snapshot: snapshotValue, policy: policyValue, error: null })
    })
    return () => {
      cancel = true
    }
  }, [])

  return desk
}
