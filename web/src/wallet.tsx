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
  connectedAddress: string | null
  session: AuthSession | null
  token: string | null
  error: string | null
  connect: (forcePrompt?: boolean) => Promise<void>
  signIn: () => Promise<void>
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
  const [connectedAddress, setConnectedAddress] = useState<string | null>(null)
  const [stored, setStored] = useState<StoredSession | null>(null)
  const [status, setStatus] = useState<WalletStatus>("checking")
  const [error, setError] = useState<string | null>(null)
  const inFlightRef = useRef(false)

  useEffect(() => {
    const syncAccount = async () => {
      const provider = window.concordium
      setWalletInstalled(Boolean(provider))
      if (!provider) return
      try {
        const account = await provider.getMostRecentlySelectedAccount()
        if (account) setConnectedAddress(account)
      } catch {
        // Ignore initial account query errors.
      }
    }

    if (window.concordium) {
      void syncAccount()
      return
    }
    const onInitialized = () => void syncAccount()
    window.addEventListener("concordium#initialized", onInitialized, { once: true })
    const timer = window.setTimeout(() => void syncAccount(), 800)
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
    setConnectedAddress(null)
    setStored(null)
    setError(null)
    setStatus("disconnected")
  }, [])

  useEffect(() => {
    const provider = window.concordium
    if (!provider?.on) return

    const onAccountChanged = (nextAddress?: string) => {
      setConnectedAddress(nextAddress ?? null)
      if (!stored) return
      if (!nextAddress || nextAddress !== stored.address) {
        disconnect()
      }
    }
    const onAccountDisconnected = () => {
      setConnectedAddress(null)
      if (stored) disconnect()
    }

    provider.on("accountChanged", onAccountChanged)
    provider.on("accountDisconnected", onAccountDisconnected)
    return () => {
      provider.removeListener?.("accountChanged", onAccountChanged)
      provider.removeListener?.("accountDisconnected", onAccountDisconnected)
    }
  }, [disconnect, stored, walletInstalled])

  const connect = useCallback(async (forcePrompt = false) => {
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
      const existing = forcePrompt ? undefined : await provider.getMostRecentlySelectedAccount()
      const address = existing ?? (await provider.connect())
      if (!address) {
        setStatus("disconnected")
        setError("No Concordium account was selected.")
        return
      }
      setConnectedAddress(address)
      setStatus("disconnected")
    } catch (err) {
      setStatus("disconnected")
      setError(formatWalletError(err))
    } finally {
      inFlightRef.current = false
    }
  }, [])

  const signIn = useCallback(async () => {
    if (inFlightRef.current) return
    const provider = window.concordium
    if (!provider) {
      setWalletInstalled(false)
      setError("Concordium Browser Wallet extension was not detected in this browser.")
      return
    }

    inFlightRef.current = true
    setError(null)
    setStatus("signing")

    try {
      const address = connectedAddress ?? (await provider.getMostRecentlySelectedAccount())
      if (!address) {
        setConnectedAddress(null)
        setStatus("disconnected")
        setError("Connect your Concordium wallet first.")
        return
      }
      setConnectedAddress(address)

      const challenge = await edgeClient.authChallenge(address)
      const signature = await provider.signMessage(address, challenge.message)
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
  }, [connectedAddress])

  return (
    <WalletContext.Provider
      value={{
        status,
        walletInstalled,
        connectedAddress,
        session: stored ? { address: stored.address, role: stored.role, expiresAt: stored.expiresAt } : null,
        token: stored?.token ?? null,
        error,
        connect,
        signIn,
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
