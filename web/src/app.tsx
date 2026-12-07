import { NavLink, Outlet, RouterProvider, createBrowserRouter } from "react-router-dom"
import { ChallengePage } from "./pages/challenge"
import { DeskPage } from "./pages/desk"
import { FleetPage } from "./pages/fleet"
import { IssuePage } from "./pages/issue"
import { PublisherPage } from "./pages/publisher"
import { ReceiptsPage } from "./pages/receipts"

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

function Shell() {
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
          <nav className="vc-nav" aria-label="Console">
            {links.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"}>
                {label}
              </NavLink>
            ))}
          </nav>
        </header>
        <main className="vc-main" id="content">
          <Outlet />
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
  return <RouterProvider router={router} />
}
