const service = (process.env.VERACRAWL_SERVICE || process.env.RAILWAY_SERVICE_NAME || "edge").trim().toLowerCase()

if (service === "verifier") {
  await import("../verifier/server.js")
} else if (service === "meridian") {
  await import("../meridian/server.js")
} else {
  await import("../edge/server.js")
}
