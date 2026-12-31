import { readdirSync, readFileSync } from "node:fs"
import { getPlatformProxy } from "wrangler"
import { createApp } from "../src/http/app.ts"
import { base64, base64url } from "../src/license/base64.ts"
import { Issuer, type License } from "../src/license/license.ts"
import { verify } from "../src/license/signed-text.ts"
import {
  BadWebhook,
  type Checkout,
  type PaidSubscription,
  type Payments,
  type Plan,
} from "../src/payments/payments.ts"
import { createServices } from "../src/services.ts"
import { Store } from "../src/store/store.ts"
import type { Attributes, Telemetry } from "../src/telemetry/telemetry.ts"
import { type newInstallation, newIssuer } from "./keys.ts"

const plan = (billing: Plan["billing"]): Plan => ({
  id: `price_${billing}`,
  name: "Enterprise",
  description: null,
  features: ["Single sign-on"],
  billing,
  period: "month",
  amount: 500,
  currency: "usd",
})

/** Payments without a provider: tests say what was paid. */
export class FakePayments implements Payments {
  readonly paid = new Map<string, PaidSubscription>()
  readonly checkouts: Checkout[] = []

  async plans() {
    return [plan("fixed"), plan("growing"), plan("unlimited")]
  }
  async checkout(what: Checkout) {
    this.checkouts.push(what)
    return "https://pay.example.com/checkout"
  }
  async portal(customerId: string) {
    return `https://pay.example.com/portal/${customerId}`
  }
  async subscription(id: string) {
    return this.paid.get(id) ?? null
  }
  async setUsers(id: string, users: number) {
    const now = this.paid.get(id)
    if (!now) return null
    this.paid.set(id, { ...now, users })
    return this.subscription(id)
  }
  async readWebhook(body: string, signature: string) {
    if (signature !== "good") throw new BadWebhook("this isn't signed")
    return body
  }
}

/** The whole server with a real, empty D1 database, which only lives as long as the test. */
export async function startServer() {
  const { env, dispose } = await getPlatformProxy<{ DB: D1Database }>({ persist: false })
  for (const file of readdirSync("migrations").sort()) {
    const sql = readFileSync(`migrations/${file}`, "utf8").replaceAll(/--.*$/gm, "")
    // Statements end with ";" at the end of a line, but not inside a trigger.
    for (const statement of sql.split(/;\n(?!END)/)) {
      if (statement.trim()) await env.DB.prepare(statement).run()
    }
  }
  const events: { event: string; attributes?: Attributes }[] = []
  const note = (event: string, attributes?: Attributes) => void events.push({ event, attributes })
  const telemetry: Telemetry = {
    info: note,
    warn: note,
    error: (event, error, attributes) => note(event, { ...attributes, error: String(error) }),
  }
  const { file, root } = await newIssuer("2099-01-01T00:00:00Z")
  const payments = new FakePayments()
  const app = createApp(
    createServices({
      store: new Store(env.DB, telemetry),
      issuer: await Issuer.read(file),
      payments,
      telemetry,
      trialDays: 30,
      termsUrl: "https://example.com/terms",
    }),
  )

  const post = async (
    who: Awaited<ReturnType<typeof newInstallation>>,
    path: string,
    content: unknown,
    time?: string,
  ) => {
    const body = JSON.stringify(content)
    const response = await app.request(path, {
      method: "POST",
      body,
      headers: await who.headers("POST", path, body, time),
    })
    // biome-ignore lint/suspicious/noExplicitAny: tests look at what they expect.
    return { status: response.status, body: (await response.json()) as any }
  }
  const webhook = (id: string, signature = "good") =>
    app.request("/webhooks/stripe", { method: "POST", body: id, headers: { "Stripe-Signature": signature } })

  return {
    app,
    db: env.DB,
    dispose,
    events,
    payments,
    post,
    webhook,
    open: (text: string) => openLicense(text, root),
  }
}

/** Reads a license as Platrium does, starting from the root key. */
async function openLicense(text: string, root: Uint8Array<ArrayBuffer>): Promise<License> {
  const [prefix, body, signature, issuer, issuerSignature] = text.split(".") as [
    string,
    string,
    string,
    string,
    string,
  ]
  const read = (part: string) => JSON.parse(new TextDecoder().decode(base64url.decode(part)))
  const by = base64.decode(read(issuer).key)
  const vouched = await verify(root, `platrium_issuer_v1.${issuer}`, base64url.decode(issuerSignature))
  const signed = await verify(by, `${prefix}.${body}`, base64url.decode(signature))
  if (!vouched || !signed) throw new Error("the license isn't signed right")
  return read(body)
}
