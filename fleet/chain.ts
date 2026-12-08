import {
  AccountAddress,
  AccountTransactionType,
  buildBasicAccountSigner,
  CcdAmount,
  ConcordiumGRPCWebClient,
  ConcordiumHdWallet,
  ContractAddress,
  Energy,
  getAccountAddress,
  Parameter,
  ReceiveName,
  signTransaction,
  TransactionExpiry,
  type AccountTransaction,
} from "@concordium/web-sdk"
import { testnetTransactionUrl } from "../protocol/format.js"
import type { BuiltUpdate } from "./registry.js"

const GRPC_HOST = "https://grpc.testnet.concordium.com"
const GRPC_PORT = 20000

export type AccountPath = {
  address: string
  identityProviderIndex: number
  identityIndex: number
  credentialCounter: number
}

export function createClient(): ConcordiumGRPCWebClient {
  return new ConcordiumGRPCWebClient(GRPC_HOST, GRPC_PORT)
}

export function walletFromSeed(seedPhrase: string): ConcordiumHdWallet {
  return ConcordiumHdWallet.fromSeedPhrase(seedPhrase, "Testnet")
}

export async function locateAccounts(
  client: ConcordiumGRPCWebClient,
  wallet: ConcordiumHdWallet,
  addresses: string[],
): Promise<Map<string, AccountPath>> {
  const parameters = await client.getCryptographicParameters()
  const providers = new Set<number>()
  for (const address of addresses) {
    const info = await client.getAccountInfo(AccountAddress.fromBase58(address))
    const credential = info.accountCredentials[0]?.value
    if (!credential) throw new Error(`Account ${address} has no credential.`)
    providers.add(credential.contents.ipIdentity)
  }

  const found = new Map<string, AccountPath>()
  const wanted = new Set(addresses)
  for (const identityProviderIndex of providers) {
    for (let identityIndex = 0; identityIndex < 4 && found.size < wanted.size; identityIndex += 1) {
      for (let credentialCounter = 0; credentialCounter < 16 && found.size < wanted.size; credentialCounter += 1) {
        let derived = ""
        try {
          const credentialId = wallet.getCredentialId(identityProviderIndex, identityIndex, credentialCounter, parameters)
          derived = getAccountAddress(credentialId.toString("hex")).address
        } catch {
          continue
        }
        if (!wanted.has(derived) || found.has(derived)) continue
        const info = await client.getAccountInfo(AccountAddress.fromBase58(derived))
        const verifyKey = info.accountCredentials[0]?.value.contents.credentialPublicKeys.keys[0]?.verifyKey
        const derivedKey = wallet.getAccountPublicKey(identityProviderIndex, identityIndex, credentialCounter).toString("hex")
        if (!verifyKey || verifyKey.toLowerCase() !== derivedKey.toLowerCase()) {
          throw new Error(`Derived key for ${derived} does not match the account on chain.`)
        }
        found.set(derived, { address: derived, identityProviderIndex, identityIndex, credentialCounter })
      }
    }
  }

  for (const address of addresses) {
    if (!found.has(address)) throw new Error(`Seed does not derive ${address}.`)
  }
  return found
}

function signerFor(wallet: ConcordiumHdWallet, account: AccountPath) {
  const signingKey = wallet.getAccountSigningKey(account.identityProviderIndex, account.identityIndex, account.credentialCounter)
  return buildBasicAccountSigner(signingKey.toString("hex"))
}

export function accountSigningKey(wallet: ConcordiumHdWallet, account: AccountPath): Uint8Array {
  return wallet.getAccountSigningKey(account.identityProviderIndex, account.identityIndex, account.credentialCounter)
}

export async function submitUpdate(
  client: ConcordiumGRPCWebClient,
  wallet: ConcordiumHdWallet,
  sender: AccountPath,
  built: BuiltUpdate,
): Promise<string> {
  const senderAddress = AccountAddress.fromBase58(sender.address)
  const nonce = await client.getNextAccountNonce(senderAddress)
  const transaction: AccountTransaction = {
    type: AccountTransactionType.Update,
    header: {
      expiry: TransactionExpiry.fromDate(new Date(Date.now() + 10 * 60 * 1000)),
      nonce: nonce.nonce,
      sender: senderAddress,
    },
    payload: {
      amount: CcdAmount.zero(),
      address: ContractAddress.create(built.contract_address.index, built.contract_address.subindex),
      receiveName: ReceiveName.fromString(built.receive_name),
      message: Parameter.fromHexString(built.parameter_hex),
      maxContractExecutionEnergy: Energy.create(Math.max(built.suggested_energy, 100000)),
    },
  }
  const signature = await signTransaction(transaction, signerFor(wallet, sender))
  const hash = await client.sendAccountTransaction(transaction, signature)
  const hashText = hash.toString()
  console.log(`submitted ${built.receive_name} ${hashText}`)
  const finalized = await client.waitForTransactionFinalization(hash, 180000)
  const summary = finalized.summary
  if (!summary || summary.type !== "accountTransaction") {
    throw new Error(`Transaction ${hashText} finalized without an account-transaction summary.`)
  }
  if (summary.transactionType === "failed" || ("rejectReason" in summary && summary.rejectReason)) {
    throw new Error(`Transaction ${hashText} was rejected: ${JSON.stringify(summary.rejectReason)}`)
  }
  console.log(`finalized ${hashText} ${testnetTransactionUrl(hashText)}`)
  return hashText
}
