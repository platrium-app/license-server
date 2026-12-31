// Runs the server on Cloudflare. This is the only file that knows about it, next to the store,
// which uses its database.
import { readConfig } from "./config.ts"
import { createApp } from "./http/app.ts"
import { Issuer } from "./license/license.ts"
import { StripePayments } from "./payments/stripe.ts"
import { createServices } from "./services.ts"
import { Store } from "./store/store.ts"
import { ConsoleTelemetry } from "./telemetry/console.ts"

interface Env {
  DB: D1Database
  RATE_LIMIT: RateLimit
}

const telemetry = new ConsoleTelemetry({ "service.name": "platrium-license-server" })

async function start(env: Env) {
  const config = readConfig(env)
  return createApp(
    createServices({
      store: new Store(env.DB, telemetry),
      issuer: await Issuer.read(config.ISSUER),
      payments: new StripePayments({
        secretKey: config.STRIPE_SECRET_KEY,
        webhookSecret: config.STRIPE_WEBHOOK_SECRET,
        tax: config.STRIPE_TAX,
      }),
      telemetry,
      trialDays: config.TRIAL_DAYS,
      termsUrl: config.TERMS_URL,
    }),
  )
}

// Cloudflare keeps this between requests. New settings come with a new one.
let app: ReturnType<typeof start> | undefined

const reply = (status: number, code: string, message: string) => Response.json({ code, message }, { status })

export default {
  async fetch(request, env, context) {
    // Stripe sends many messages at once, and signs them.
    if (!new URL(request.url).pathname.startsWith("/webhooks/")) {
      const { success } = await env.RATE_LIMIT.limit({ key: request.headers.get("CF-Connecting-IP") ?? "" })
      if (!success) return reply(429, "TOO_MANY_REQUESTS", "Too many requests. Try again in a minute.")
    }
    try {
      app ??= start(env)
      return await (await app).fetch(request, env, context)
    } catch (error) {
      app = undefined
      telemetry.error("start.failed", error)
      return reply(500, "INTERNAL", "Something went wrong. Try again later.")
    }
  },
} satisfies ExportedHandler<Env>
