import { NavLink, Outlet, RouterProvider, createBrowserRouter } from "react-router-dom"
import { ChallengePage } from "./pages/challenge"
import { DeskPage } from "./pages/desk"
import { FleetPage } from "./pages/fleet"
import { IssuePage } from "./pages/issue"
import { PublisherPage } from "./pages/publisher"
import { ReceiptsPage } from "./pages/receipts"
import { ErrorBlock, LoadingBlock } from "./ui"
import { WalletProvider, useWallet } from "./wallet"

const router = createBrowserRouter(
  [
    {
      path: "/",
      element: <Shell />,
      children: [
        { index: true, element: <DeskPage /> },
        { path: "issue", element: <IssuePage /> },
        { path: "issue/:slug", element: <IssuePage /> },
        { path: "challenge", element: <ChallengePage /> },
        { path: "fleet", element: <FleetPage /> },
        { path: "receipts", element: <ReceiptsPage /> },
        { path: "publisher", element: <PublisherPage /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL.replace(/\/$/, "") },
)

const links = [
  ["/", "Desk"],
  ["/issue", "Issue"],
  ["/challenge", "Challenge"],
  ["/fleet", "Fleet"],
  ["/receipts", "Receipts"],
  ["/publisher", "Publisher"],
] as const

function shortAddress(address: string): string {
  if (address.length <= 14) return address
  return `${address.slice(0, 6)}…${address.slice(-6)}`
}

function WalletGate() {
  const wallet = useWallet()

  if (wallet.status === "checking") {
    return <LoadingBlock label="Checking Concordium wallet session" />
  }

  if (wallet.status === "authenticated") {
    return <Outlet />
  }

  const busy = wallet.status === "connecting" || wallet.status === "signing"
  const hasAccount = Boolean(wallet.connectedAddress)
  const buttonLabel =
    wallet.status === "connecting"
      ? "Connecting wallet…"
      : wallet.status === "signing"
        ? "Approve signature in wallet…"
        : hasAccount && wallet.connectedAddress
          ? `Sign in with ${shortAddress(wallet.connectedAddress)}`
          : "Connect Concordium Wallet"

  return (
    <section className="vc-card vc-auth-card" aria-labelledby="wallet-gate-title">
      <span className="vc-kicker">Publisher authentication</span>
      <h1 id="wallet-gate-title" style={{ marginTop: 8, marginBottom: 8, fontFamily: "var(--serif)", fontSize: 34, fontWeight: 500, letterSpacing: "-0.03em" }}>
        Connect Concordium Wallet
      </h1>
      <p>
        {hasAccount && wallet.connectedAddress
          ? `Wallet ${shortAddress(wallet.connectedAddress)} is connected. Sign the one-time challenge to unlock the workspace (off-chain, 0 CCD).`
          : "Connect your publisher Concordium account and sign a one-time challenge to open the workspace (off-chain, 0 CCD)."}
      </p>
      {wallet.error ? <ErrorBlock title="Wallet sign-in failed" detail={wallet.error} /> : null}
      {!wallet.walletInstalled ? (
        <div className="vc-banner" style={{ marginTop: 14, marginBottom: 0 }}>
          Concordium Browser Wallet was not detected.{" "}
          <a
            className="vc-textlink"
            href="https://developer.concordium.software/en/mainnet/net/guides/browser-wallet-setup.html"
            target="_blank"
            rel="noreferrer"
          >
            Install Concordium Wallet
          </a>{" "}
          and reload this page.
        </div>
      ) : null}
      <div className="vc-auth-actions">
        <button
          type="button"
          className="vc-primary-btn"
          disabled={busy}
          onClick={() => void (hasAccount ? wallet.signIn() : wallet.connect())}
        >
          {buttonLabel}
        </button>
        {hasAccount ? (
          <>
            <button type="button" className="vc-button" disabled={busy} onClick={() => void wallet.connect(true)}>
              Switch account
            </button>
            <button type="button" className="vc-button" disabled={busy} onClick={wallet.disconnect}>
              Disconnect
            </button>
          </>
        ) : null}
      </div>
    </section>
  )
}

function Shell() {
  const wallet = useWallet()

  return (
    <div className="vc">
      <a className="vc-skip" href="#content">
        Skip to content
      </a>
      <div className="vc-shell">
        <header className="vc-top">
          <NavLink className="vc-brand" to="/" end>
            <strong>VeraCrawl</strong>
            <span>Publisher console</span>
          </NavLink>
          <div className="vc-wallet-bar">
            {wallet.status === "authenticated" && wallet.session ? (
              <>
                <nav className="vc-nav" aria-label="Console">
                  {links.map(([to, label]) => (
                    <NavLink key={to} to={to} end={to === "/"}>
                      {label}
                    </NavLink>
                  ))}
                </nav>
                <span className="vc-wallet-pill" title={wallet.session.address}>
                  <i aria-hidden="true" />
                  {shortAddress(wallet.session.address)}
                </span>
                <button type="button" className="vc-button" onClick={wallet.disconnect}>
                  Disconnect
                </button>
              </>
            ) : null}
          </div>
        </header>
        <main className="vc-main" id="content">
          <WalletGate />
        </main>
        <footer className="vc-footer">
          <span>veracrawl/1.0 · Concordium testnet</span>
          <span>This browser does not hold the facilitator key.</span>
        </footer>
      </div>
    </div>
  )
}

export function App() {
  return (
    <WalletProvider>
      <RouterProvider router={router} />
    </WalletProvider>
  )
}
