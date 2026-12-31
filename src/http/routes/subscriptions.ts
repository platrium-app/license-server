import { createRoute } from "@hono/zod-openapi"
import type { Subscription } from "../../store/schema.ts"
import { failed, json, router, type Services } from "../context.ts"
import { checkoutOrder, page, portalOrder, renewal, renewed } from "../schemas.ts"
import { signed, signedCall } from "../signed.ts"

const checkout = createRoute({
  method: "post",
  path: "/v1/checkouts",
  summary: "Buy a subscription for an installation",
  security: signedCall,
  middleware: signed,
  request: { body: { required: true, content: json(checkoutOrder) } },
  responses: { 200: { description: "The page to pay on.", content: json(page) }, ...failed },
})

const portal = createRoute({
  method: "post",
  path: "/v1/portal-sessions",
  summary: "Manage the subscription of an installation",
  security: signedCall,
  middleware: signed,
  request: { body: { required: true, content: json(portalOrder) } },
  responses: {
    200: { description: "The page with invoices, cards and cancelling.", content: json(page) },
    ...failed,
  },
})

const renew = createRoute({
  method: "post",
  path: "/v1/licenses",
  summary: "Get the license for what is paid",
  description: "Installations with a subscription ask once a week.",
  security: signedCall,
  middleware: signed,
  request: { body: { required: true, content: json(renewal) } },
  responses: { 200: { description: "A license, if anything is paid.", content: json(renewed) }, ...failed },
})

export const subscriptionRoutes = ({ subscriptions }: Services) =>
  router()
    .openapi(checkout, async (c) => {
      const { plan, users, return_url } = c.req.valid("json")
      const order = { plan, users, returnUrl: return_url }
      return c.json({ url: await subscriptions.checkout(c.get("who"), order, new Date()) }, 200)
    })
    .openapi(portal, async (c) => {
      return c.json({ url: await subscriptions.portal(c.get("who"), c.req.valid("json").return_url) }, 200)
    })
    .openapi(renew, async (c) => {
      const { version, active_users } = c.req.valid("json")
      const { license, subscription } = await subscriptions.renew(
        c.get("who"),
        { version, activeUsers: active_users },
        new Date(),
      )
      return c.json({ license, subscription: subscription && describe(subscription) }, 200)
    })

const describe = ({ state, billing, period, users, paidUntil, cancelsAt }: Subscription) => ({
  state,
  billing,
  period,
  users,
  paid_until: paidUntil,
  cancels_at: cancelsAt,
})
