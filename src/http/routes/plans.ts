import { createRoute } from "@hono/zod-openapi"
import { failed, json, router, type Services } from "../context.ts"
import { plans } from "../schemas.ts"

const list = createRoute({
  method: "get",
  path: "/v1/plans",
  summary: "What can be bought, for the License page and the website",
  responses: { 200: { description: "The plans.", content: json(plans) }, ...failed },
})

export const planRoutes = ({ payments, trials, termsUrl }: Services) =>
  router().openapi(list, async (c) => {
    c.header("Cache-Control", "public, max-age=300")
    // The website reads this in the browser. Nothing here is secret.
    c.header("Access-Control-Allow-Origin", "*")
    return c.json({ plans: await payments.plans(), trial_days: trials.days, terms_url: termsUrl }, 200)
  })
