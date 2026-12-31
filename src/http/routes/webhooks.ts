import { Hono } from "hono"
import { Failure } from "../../core/failure.ts"
import { BadWebhook } from "../../payments/payments.ts"
import type { Services } from "../context.ts"

/** Where Stripe says that a subscription changed. It isn't in the description of the API. */
export const webhookRoutes = ({ payments, subscriptions }: Services) =>
  new Hono().post("/webhooks/stripe", async (c) => {
    let id: string | null
    try {
      id = await payments.readWebhook(await c.req.text(), c.req.header("Stripe-Signature") ?? "")
    } catch (error) {
      if (error instanceof BadWebhook) throw new Failure(400, "INVALID", error.message)
      throw error
    }
    // Stripe tries again later if this fails.
    if (id) await subscriptions.sync(id, "stripe", new Date())
    return c.body(null, 204)
  })
