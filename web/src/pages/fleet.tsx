import { CopyValue, ErrorBlock, LoadingBlock, Status } from "../ui"
import { useDesk } from "../use-desk"

export function FleetPage() {
  const desk = useDesk()
  if (desk.status === "loading") return <LoadingBlock label="Reading workers" />
  if (!desk.snapshot) return <ErrorBlock title="Edge unavailable" detail={desk.error ?? "No snapshot."} />

  return (
    <>
      <header className="vc-pagehead">
        <h1>Fleet</h1>
        <p className="vc-dek">
          Revocation is a CIS-8 transaction from the company account: <span className="vc-mono">npm run revoke-worker -- --key worker-rogue</span>. This screen does not hold that key.
        </p>
      </header>
      <table className="vc-table">
        <thead>
          <tr>
            <th>Worker</th>
            <th>Status</th>
            <th>Key</th>
          </tr>
        </thead>
        <tbody>
          {desk.snapshot.workers.map((worker) => (
            <tr key={worker.workerKeyId}>
              <td>{worker.alias}</td>
              <td>
                <Status state={worker.status}>{worker.status === "active" ? "Active" : "Revoked"}</Status>
              </td>
              <td>
                <CopyValue value={worker.workerKeyId} label="key" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}
