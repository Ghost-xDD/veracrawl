import { useEffect, useState } from "react"
import { WireError, type ConsoleSnapshot, type TdmPolicy } from "@protocol"
import { edgeClient } from "./client"
import { useWallet } from "./wallet"

export type Desk = {
  status: "loading" | "ready" | "error"
  snapshot: ConsoleSnapshot | null
  policy: TdmPolicy | null
  error: string | null
}

export function useDesk(): Desk {
  const { token, status: walletStatus, disconnect } = useWallet()
  const [desk, setDesk] = useState<Desk>({ status: "loading", snapshot: null, policy: null, error: null })

  useEffect(() => {
    if (walletStatus !== "authenticated" || !token) return
    let cancel = false
    let cachedPolicy: TdmPolicy | null = null

    const load = (initial: boolean) => {
      const policyTask = cachedPolicy ? Promise.resolve(cachedPolicy) : edgeClient.policy()
      Promise.allSettled([edgeClient.snapshot(token), policyTask]).then(([snapshot, policy]) => {
        if (cancel) return
        if (snapshot.status === "rejected" && snapshot.reason instanceof WireError && snapshot.reason.status === 401) {
          disconnect()
          return
        }
        const snapshotValue = snapshot.status === "fulfilled" ? snapshot.value : null
        const policyValue = policy.status === "fulfilled" ? policy.value : cachedPolicy
        if (policyValue) cachedPolicy = policyValue
        const failure = snapshot.status === "rejected" ? snapshot.reason : policy.status === "rejected" ? policy.reason : null
        if (!snapshotValue && !policyValue) {
          if (initial) {
            const message = failure instanceof WireError ? failure.message : "The edge did not answer."
            setDesk({ status: "error", snapshot: null, policy: null, error: message })
          }
          return
        }
        setDesk((prev) => ({
          status: "ready",
          snapshot: snapshotValue ?? prev.snapshot,
          policy: policyValue ?? prev.policy,
          error: null,
        }))
      })
    }

    load(true)
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") load(false)
    }, 4_000)
    const onFocus = () => load(false)
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onFocus)

    return () => {
      cancel = true
      window.clearInterval(timer)
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onFocus)
    }
  }, [disconnect, token, walletStatus])

  return desk
}
