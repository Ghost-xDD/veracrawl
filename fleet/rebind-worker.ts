import { cliSelector, rebindWorker } from "./worker-ops.js"

async function main() {
  const selector = cliSelector(process.argv.slice(2), "worker-rogue")
  const result = await rebindWorker(selector)
  if (result.txHash) {
    console.log(`rebound ${result.alias} on CIS-8: ${result.explorerUrl}`)
  } else {
    console.log(`${result.alias} is already active on CIS-8`)
  }
  if (result.rotated) {
    console.log(`rotated ${result.alias} key after previous CIS-8 revocation`)
  }
  console.log(`workerKeyId ${result.workerKeyId}`)
  console.log(result.edgeNotified ? "edge revocation cache cleared" : "edge not running; fleet-state.json updated")
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Worker rebind failed.")
    process.exit(1)
  })
