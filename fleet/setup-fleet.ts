import { createHash } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { ed25519 } from "@noble/curves/ed25519.js"
import { AccountAddress } from "@concordium/web-sdk"
import { TESTNET_EXPLORER } from "../protocol/format.js"
import { accountSigningKey, createClient, locateAccounts, submitUpdate, walletFromSeed, type AccountPath } from "./chain.js"
import { companyCardPath, fleetProgressPath, fleetStatePath, publisherCardPath, requireEnv } from "./env.js"
import { asBuiltUpdate, CIS8, collectTokenIds, edgeOrigin, hexField, NETWORK, registryCall } from "./registry.js"
import { KEY_NAMESPACE, KEY_TYPE, loadOrCreateWorkers, personalSign, type WorkerKey } from "./workers.js"

type Progress = {
  cis8?: Record<string, string>
  companyTokenId?: string
  companyRegisterTx?: string
  companyUriTx?: string
  companyCardHash?: string
  publisherTokenId?: string
  publisherRegisterTx?: string
  publisherWalletTx?: string
  publisherUriTx?: string
  publisherCardHash?: string
}

function readProgress(): Progress {
  try {
    return JSON.parse(readFileSync(fleetProgressPath, "utf8")) as Progress
  } catch {
    return {}
  }
}

function writeProgress(progress: Progress) {
  writeFileSync(fleetProgressPath, JSON.stringify(progress, null, 2))
}

function sha256Hex(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex")
}

async function tokenIds(owner: string): Promise<string[]> {
  const listed = await registryCall("agents_by_owner", { owner_account: owner, limit: 50 })
  return [...new Set(collectTokenIds(listed))]
}

async function registerWorker(company: AccountPath, worker: WorkerKey, progress: Progress) {
  const externalKey = { namespace: KEY_NAMESPACE, key_type: KEY_TYPE, public_key_hex: worker.publicKeyHex }
  const existing = await registryCall("owner_of_key", { external_key: externalKey }).catch(() => null)
  if (existing && JSON.stringify(existing).includes(company.address)) {
    console.log(`${worker.alias} is already bound in CIS-8`)
    return
  }
  const canonical = await registryCall("build_cis8_canonical_bytes", {
    concordium_account: company.address,
    external_namespace: KEY_NAMESPACE,
    external_key_namespace: KEY_NAMESPACE,
    external_key_type: KEY_TYPE,
    external_public_key_hex: worker.publicKeyHex,
    proof_scheme: "ethereum-personal-sign",
  })
  const message = Buffer.from(hexField(canonical, ["bytes_hex"]), "hex")
  const built = asBuiltUpdate(await registryCall("build_cis8_register", {
    external_key: externalKey,
    proof: { scheme: "ethereum-personal-sign", signature_hex: personalSign(worker.privateKeyHex, message) },
    sender: company.address,
  }))
  const tx = await submitUpdate(createClient(), walletFromSeed(requireEnv("WALLET_SEED")), company, built)
  progress.cis8 = { ...progress.cis8, [worker.alias]: tx }
  writeProgress(progress)
}

async function ensureAgent(owner: AccountPath, externalKey: WorkerKey | null, progress: Progress, slot: "company" | "publisher"): Promise<string> {
  const saved = slot === "company" ? progress.companyTokenId : progress.publisherTokenId
  if (saved) return saved
  const before = new Set(await tokenIds(owner.address))
  if (before.size === 1) {
    const only = [...before][0]
    if (!only) throw new Error(`Account ${owner.address} has an agent token id that could not be read.`)
    if (slot === "company") progress.companyTokenId = only
    else progress.publisherTokenId = only
    writeProgress(progress)
    console.log(`${slot} agent ${only} already registered`)
    return only
  }
  if (before.size > 1) {
    throw new Error(`Account ${owner.address} already has ${before.size} agents. Refusing to mint another.`)
  }
  const args: Record<string, unknown> = { sender: owner.address }
  if (externalKey) {
    args.external_reference = {
      contract_address: CIS8,
      kind: "Cis8",
      key: { namespace: KEY_NAMESPACE, key_type: KEY_TYPE, public_key_hex: externalKey.publicKeyHex },
    }
  }
  const built = asBuiltUpdate(await registryCall("build_register", args))
  const tx = await submitUpdate(createClient(), walletFromSeed(requireEnv("WALLET_SEED")), owner, built)
  let minted = ""
  for (let attempt = 0; attempt < 8 && !minted; attempt += 1) {
    const after = await tokenIds(owner.address)
    minted = after.find((tokenId) => !before.has(tokenId)) ?? (before.size === 0 && after.length === 1 ? after[0] : "")
    if (!minted) await new Promise((resolve) => setTimeout(resolve, 2000))
  }
  if (!minted) throw new Error(`Register finalized as ${tx}, but no new agent token id was visible for ${owner.address}.`)
  if (slot === "company") {
    progress.companyTokenId = minted
    progress.companyRegisterTx = tx
  } else {
    progress.publisherTokenId = minted
    progress.publisherRegisterTx = tx
  }
  writeProgress(progress)
  console.log(`${slot} agent ${minted}`)
  return minted
}

async function pinCard(input: {
  owner: AccountPath
  tokenId: string
  name: string
  description: string
  skillId: string
  skillName: string
  skillDescription: string
  cardPath: string
  cardUrl: string
  did: string
  agentWallet: string
  savedHash: string | undefined
}): Promise<{ hash: string; tx: string | undefined }> {
  const builtCard = await registryCall("build_agent_card", {
    name: input.name,
    description: input.description,
    agent_uri: input.cardUrl,
    owner_account: input.owner.address,
    agent_wallet: input.agentWallet,
    token_id: input.tokenId,
    skills: [{ id: input.skillId, name: input.skillName, description: input.skillDescription, tags: ["tdm"] }],
  }) as { agent_card_json?: string }
  if (typeof builtCard.agent_card_json !== "string") throw new Error("Agent registry did not return an agent card.")
  const card = JSON.parse(builtCard.agent_card_json) as Record<string, unknown>
  card.did = input.did
  card.agentId = input.tokenId
  const bytes = Buffer.from(`${JSON.stringify(card, null, 2)}\n`)
  const hash = sha256Hex(bytes)
  writeFileSync(input.cardPath, bytes)
  if (input.savedHash === hash) return { hash, tx: undefined }
  const built = asBuiltUpdate(await registryCall("build_set_agent_uri", {
    token_id: input.tokenId,
    agent_uri: input.cardUrl,
    metadata_hash_hex: hash,
    sender: input.owner.address,
  }))
  const tx = await submitUpdate(createClient(), walletFromSeed(requireEnv("WALLET_SEED")), input.owner, built)
  return { hash, tx }
}

async function bindRoyaltyWallet(publisher: AccountPath, royalty: AccountPath, tokenId: string, progress: Progress) {
  const current = await registryCall("get_agent_wallet", { token_id: tokenId })
  if (JSON.stringify(current).includes(royalty.address)) {
    console.log("publisher agentWallet is already the royalty account")
    return
  }
  const deadline = Date.now() + 60 * 60 * 1000
  const canonical = await registryCall("set_agent_wallet_canonical_bytes", {
    token_id: tokenId,
    new_wallet: royalty.address,
    deadline_unix_ms: deadline,
  })
  const message = Buffer.from(hexField(canonical, ["bytes_hex", "canonical_hex", "message_hex"]), "hex")
  const signature = ed25519.sign(message, accountSigningKey(walletFromSeed(requireEnv("WALLET_SEED")), royalty))
  const built = asBuiltUpdate(await registryCall("build_set_agent_wallet", {
    token_id: tokenId,
    new_wallet: royalty.address,
    deadline_unix_ms: deadline,
    signature_hex: Buffer.from(signature).toString("hex"),
    sender: publisher.address,
  }))
  progress.publisherWalletTx = await submitUpdate(createClient(), walletFromSeed(requireEnv("WALLET_SEED")), publisher, built)
  writeProgress(progress)
}

async function main() {
  const seed = requireEnv("WALLET_SEED")
  const publisherAddress = requireEnv("PUBLISHER_OWNER_ADDRESS")
  const royaltyAddress = requireEnv("PUBLISHER_ROYALTY_ADDRESS")
  const companyAddress = requireEnv("COMPANY_OWNER_ADDRESS")
  const crawlerAddress = requireEnv("CRAWLER_PAYMENT_ADDRESS")
  const client = createClient()
  const wallet = walletFromSeed(seed)
  const located = await locateAccounts(client, wallet, [publisherAddress, royaltyAddress, companyAddress, crawlerAddress])
  const publisher = located.get(publisherAddress)
  const royalty = located.get(royaltyAddress)
  const company = located.get(companyAddress)
  if (!publisher || !royalty || !company) throw new Error("Seed match did not return every account.")
  for (const [role, address] of [
    ["publisher owner", publisherAddress],
    ["publisher royalty", royaltyAddress],
    ["company owner", companyAddress],
    ["crawler payment", crawlerAddress],
  ] as const) {
    const path = located.get(address)
    const info = await client.getAccountInfo(AccountAddress.fromBase58(address))
    console.log(`${role} credential ${path?.credentialCounter} balance ${info.accountAmount.toString()} CCD`)
  }

  const workers = loadOrCreateWorkers()
  const alpha = workers.find((worker) => worker.alias === "worker-alpha")
  const rogue = workers.find((worker) => worker.alias === "worker-rogue")
  if (!alpha || !rogue) throw new Error("Worker keys are missing.")
  const progress = readProgress()
  for (const worker of [alpha, rogue]) await registerWorker(company, worker, progress)

  const companyTokenId = await ensureAgent(company, alpha, progress, "company")
  const publisherTokenId = await ensureAgent(publisher, null, progress, "publisher")
  await bindRoyaltyWallet(publisher, royalty, publisherTokenId, progress)

  const origin = edgeOrigin()
  const companyDid = `did:ccd:${NETWORK}:${company.address}`
  const publisherDid = `did:ccd:${NETWORK}:${publisher.address}`
  const companyCard = await pinCard({
    owner: company,
    tokenId: companyTokenId,
    name: "Northline Crawler",
    description: "Commercial crawl fleet. Worker keys are bound in CIS-8 under this company agent.",
    skillId: "verified-crawl",
    skillName: "Verified crawl",
    skillDescription: "Fetches publisher content under a CrawlPass.",
    cardPath: companyCardPath,
    cardUrl: `${origin}/.well-known/company-agent-card.json`,
    did: companyDid,
    agentWallet: company.address,
    savedHash: progress.companyCardHash,
  })
  progress.companyCardHash = companyCard.hash
  if (companyCard.tx) progress.companyUriTx = companyCard.tx
  const publisherCard = await pinCard({
    owner: publisher,
    tokenId: publisherTokenId,
    name: "Northline Archive",
    description: "Publisher origin. Crawl royalties settle to the decoupled agent wallet.",
    skillId: "license-content",
    skillName: "License content",
    skillDescription: "Serves articles and datasets behind the VeraCrawl HTTP 402 gate.",
    cardPath: publisherCardPath,
    cardUrl: `${origin}/.well-known/agent-card.json`,
    did: publisherDid,
    agentWallet: royalty.address,
    savedHash: progress.publisherCardHash,
  })
  progress.publisherCardHash = publisherCard.hash
  if (publisherCard.tx) progress.publisherUriTx = publisherCard.tx
  writeProgress(progress)

  writeFileSync(fleetStatePath, JSON.stringify({
    publisher: {
      name: "Northline Archive",
      did: publisherDid,
      agentId: publisherTokenId,
      ownerAccount: publisher.address,
      royaltyWallet: royalty.address,
    },
    company: { agentId: companyTokenId, ownerAccount: company.address },
    workers: workers.map((worker) => ({ alias: worker.alias, workerKeyId: worker.workerKeyId, status: "active" as const })),
    chain: {
      cis8: progress.cis8 ?? {},
      companyRegisterTx: progress.companyRegisterTx ?? null,
      publisherRegisterTx: progress.publisherRegisterTx ?? null,
      publisherWalletTx: progress.publisherWalletTx ?? null,
      companyUriTx: progress.companyUriTx ?? null,
      publisherUriTx: progress.publisherUriTx ?? null,
      explorer: TESTNET_EXPLORER,
    },
  }, null, 2))
  console.log(`fleet-state.json written. Company agent ${companyTokenId}. Publisher agent ${publisherTokenId}.`)
  process.exit(0)
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Fleet setup failed."
  console.error(message)
  process.exit(1)
})
