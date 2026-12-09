const ZKP_URL = "https://web3id-verifier.testnet.concordium.com/v0/verify"

export async function zkpAccepted(presentation: string): Promise<boolean> {
  let valid = false
  try {
    const response = await fetch(ZKP_URL, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ presentation }),
      signal: AbortSignal.timeout(20_000),
    })
    const body: unknown = await response.json()
    valid = response.ok && !!body && typeof body === "object" && (body as { valid?: unknown }).valid === true
  } catch {
    valid = false
  }
  console.log(`zkp valid=${valid}`)
  return valid
}
