import { cliSelector, revokeWorker } from "./worker-ops.js"

async function main() {
  const selector = cliSelector(process.argv.slice(2), "worker-rogue")
  const result = await revokeWorker(selector)
  if (result.txHash) {
    console.log(`revoked ${result.alias} on CIS-8: ${result.explorerUrl}`)
  } else {
    console.log(`${result.alias} is already unbound on CIS-8`)
  }
  console.log(`workerKeyId ${result.workerKeyId}`)
  console.log(result.edgeNotified ? "edge revocation cache updated" : "edge not running; fleet-state.json updated")
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Worker revocation failed.")
    process.exit(1)
  })
