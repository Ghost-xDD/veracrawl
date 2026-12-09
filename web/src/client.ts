import { createVeraCrawlClient } from "@protocol"

const configuredOrigin = typeof import.meta.env.VITE_EDGE_URL === "string" ? import.meta.env.VITE_EDGE_URL.trim() : ""

export const edgeClient = createVeraCrawlClient(configuredOrigin)
