export const TESTNET_EXPLORER = "https://ccdexplorer.io/testnet"

export function testnetTransactionUrl(hash: string): string {
  return `${TESTNET_EXPLORER}/transaction/${hash}`
}

export function testnetBlockUrl(hash: string): string {
  return `${TESTNET_EXPLORER}/block/${hash}`
}

export function testnetAccountUrl(address: string): string {
  return `${TESTNET_EXPLORER}/account/${address}`
}

export function requestSignaturePayload(method: string, path: string, timestamp: string, nonce: string): string {
  return `${method}\n${path}\n${timestamp}\n${nonce}`
}

export function formatAtomicEurr(amount: string, decimals = 6): string {
  const negative = amount.startsWith("-")
  const digits = (negative ? amount.slice(1) : amount).replace(/\D/g, "") || "0"
  const padded = digits.padStart(decimals + 1, "0")
  const whole = padded.slice(0, -decimals).replace(/^0+(?=\d)/, "")
  const fraction = padded.slice(-decimals).replace(/0+$/, "")
  const text = fraction ? `${whole}.${fraction}` : whole
  return `${negative ? "-" : ""}${text} EURQ`
}

export function formatUtc(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "UTC",
  }).format(date) + " UTC"
}

export function shorten(value: string, head = 8, tail = 6): string {
  if (value.length <= head + tail + 1) return value
  return `${value.slice(0, head)}…${value.slice(-tail)}`
}
