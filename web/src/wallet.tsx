import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { WireError, type AuthSession } from "@protocol"
import { edgeClient } from "./client"

export type ConcordiumWalletProvider = {
  connect(): Promise<string | undefined>
  getMostRecentlySelectedAccount(): Promise<string | undefined>
  signMessage(accountAddress: string, message: string): Promise<unknown>
  on?(event: "accountChanged" | "accountDisconnected", listener: (value?: string) => void): void
  removeListener?(event: "accountChanged" | "accountDisconnected", listener: (value?: string) => void): void
}

declare global {
  interface Window {
    concordium?: ConcordiumWalletProvider
  }
}

export type WalletStatus = "checking" | "disconnected" | "connecting" | "signing" | "authenticated"

type StoredSession = AuthSession & { token: string }

type WalletContextValue = {
  status: WalletStatus
  walletInstalled: boolean
  session: AuthSession | null
  token: string | null
  error: string | null
  connect: () => Promise<void>
  disconnect: () => void
}

const STORAGE_KEY = "veracrawl.publisher.session"
const WalletContext = createContext<WalletContextValue | null>(null)

function readStoredSession(): StoredSession | null {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredSession>
    if (typeof parsed.token !== "string" || typeof parsed.address !== "string" || typeof parsed.expiresAt !== "string") {
      return null
    }
    if (Date.parse(parsed.expiresAt) <= Date.now()) {
      window.sessionStorage.removeItem(STORAGE_KEY)
      return null
    }
    return { token: parsed.token, address: parsed.address, role: "publisher", expiresAt: parsed.expiresAt }
  } catch {
    return null
  }
}

function saveStoredSession(session: StoredSession | null) {
  try {
    if (!session) {
      window.sessionStorage.removeItem(STORAGE_KEY)
      return
    }
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session))
  } catch {
    // Ignore storage errors in restricted browser contexts.
  }
}

function formatWalletError(error: unknown): string {
  if (error instanceof WireError) return error.message
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : ""
  if (/another prompt is already open/i.test(raw)) {
    return "Concordium Wallet already has a prompt open. Click the Concordium Wallet extension icon in your browser toolbar to approve or dismiss it, then try again."
  }
  if (/reject|cancel|denied/i.test(raw)) {
    return "Signature request was rejected in Concordium Wallet."
  }
  if (raw.trim()) return raw
  return "Could not authenticate with Concordium Wallet."
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [walletInstalled, setWalletInstalled] = useState(() => typeof window !== "undefined" && Boolean(window.concordium))
  const [stored, setStored] = useState<StoredSession | null>(null)
  const [status, setStatus] = useState<WalletStatus>("checking")
  const [error, setError] = useState<string | null>(null)
  const inFlightRef = useRef(false)

  useEffect(() => {
    if (window.concordium) {
      setWalletInstalled(true)
      return
    }
    const onInitialized = () => setWalletInstalled(Boolean(window.concordium))
    window.addEventListener("concordium#initialized", onInitialized, { once: true })
    const timer = window.setTimeout(() => setWalletInstalled(Boolean(window.concordium)), 800)
    return () => {
      window.removeEventListener("concordium#initialized", onInitialized)
      window.clearTimeout(timer)
    }
  }, [])

  useEffect(() => {
    let cancel = false
    const existing = readStoredSession()
    if (!existing) {
      setStatus("disconnected")
      return
    }
    edgeClient
      .authSession(existing.token)
      .then((session) => {
        if (cancel) return
        if (!session) {
          saveStoredSession(null)
          setStored(null)
          setStatus("disconnected")
          return
        }
        const next: StoredSession = { ...session, token: existing.token }
        saveStoredSession(next)
        setStored(next)
        setStatus("authenticated")
      })
      .catch(() => {
        if (cancel) return
        saveStoredSession(null)
        setStored(null)
        setStatus("disconnected")
      })
    return () => {
      cancel = true
    }
  }, [])

  const disconnect = useCallback(() => {
    saveStoredSession(null)
    setStored(null)
    setError(null)
    setStatus("disconnected")
  }, [])

  useEffect(() => {
    const provider = window.concordium
    if (!provider?.on) return

    const onAccountChanged = (nextAddress?: string) => {
      if (!stored) return
      if (!nextAddress || nextAddress !== stored.address) {
        disconnect()
      }
    }
    const onAccountDisconnected = () => {
      if (stored) disconnect()
    }

    provider.on("accountChanged", onAccountChanged)
    provider.on("accountDisconnected", onAccountDisconnected)
    return () => {
      provider.removeListener?.("accountChanged", onAccountChanged)
      provider.removeListener?.("accountDisconnected", onAccountDisconnected)
    }
  }, [disconnect, stored, walletInstalled])

  const connect = useCallback(async () => {
    if (inFlightRef.current) return
    const provider = window.concordium
    if (!provider) {
      setWalletInstalled(false)
      setError("Concordium Browser Wallet extension was not detected in this browser.")
      return
    }

    inFlightRef.current = true
    setError(null)
    setStatus("connecting")

    try {
      let address = await provider.getMostRecentlySelectedAccount()
      let freshlyConnected = false
      if (!address) {
        address = await provider.connect()
        freshlyConnected = true
      }
      if (!address) {
        setStatus("disconnected")
        setError("No Concordium account was selected.")
        return
      }

      const challenge = await edgeClient.authChallenge(address)
      if (freshlyConnected) {
        await new Promise((resolve) => window.setTimeout(resolve, 400))
      }
      setStatus("signing")

      let signature: unknown
      try {
        signature = await provider.signMessage(address, challenge.message)
      } catch (signErr) {
        const msg = signErr instanceof Error ? signErr.message : String(signErr ?? "")
        if (freshlyConnected && /another prompt is already open/i.test(msg)) {
          await new Promise((resolve) => window.setTimeout(resolve, 600))
          signature = await provider.signMessage(address, challenge.message)
        } else {
          throw signErr
        }
      }
      const verified = await edgeClient.authVerify({
        address,
        nonce: challenge.nonce,
        signature,
      })

      const next: StoredSession = { ...verified.session, token: verified.token }
      saveStoredSession(next)
      setStored(next)
      setStatus("authenticated")
    } catch (err) {
      saveStoredSession(null)
      setStored(null)
      setStatus("disconnected")
      setError(formatWalletError(err))
    } finally {
      inFlightRef.current = false
    }
  }, [])

  return (
    <WalletContext.Provider
      value={{
        status,
        walletInstalled,
        session: stored ? { address: stored.address, role: stored.role, expiresAt: stored.expiresAt } : null,
        token: stored?.token ?? null,
        error,
        connect,
        disconnect,
      }}
    >
      {children}
    </WalletContext.Provider>
  )
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext)
  if (!ctx) throw new Error("useWallet must be used inside WalletProvider.")
  return ctx
}
