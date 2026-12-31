import { createRoute } from "@hono/zod-openapi"
import { failed, json, router, type Services } from "../context.ts"
import { issued, trialOrder } from "../schemas.ts"
import { signed, signedCall } from "../signed.ts"

const start = createRoute({
  method: "post",
  path: "/v1/trials",
  summary: "Start the trial of an installation",
  description: "There is one for each installation. Asking again returns a license with the same end.",
  security: signedCall,
  middleware: signed,
  request: { body: { required: true, content: json(trialOrder) } },
  responses: { 200: { description: "A license.", content: json(issued) }, ...failed },
})

export const trialRoutes = ({ trials }: Services) =>
  router().openapi(start, async (c) => {
    const { customer } = c.req.valid("json")
    return c.json({ license: await trials.start(c.get("who"), customer, new Date()) }, 200)
  })
