import { z } from "@hono/zod-openapi"
import { BILLING } from "../license/license.ts"

// What goes over the wire. Old versions of Platrium call this for years: fields and routes are
// only ever added. Anything else gets a /v2.

const time = z.iso.datetime()
const users = z.int().min(1).max(1_000_000)
const returnUrl = z
  .url({ protocol: /^https?$/ })
  .max(2000)
  .describe("Where the browser goes afterwards, which is the License page.")

export const failure = z.object({ code: z.string(), message: z.string() }).openapi("Failure")

export const plans = z
  .object({
    plans: z.array(
      z
        .object({
          id: z.string(),
          name: z.string(),
          description: z.string().nullable(),
          features: z.array(z.string()),
          billing: z.enum(BILLING),
          period: z.enum(["month", "year"]),
          amount: z
            .int()
            .describe("In the smallest unit of the currency, for each user unless it is unlimited."),
          currency: z.string(),
        })
        .openapi("Plan"),
    ),
    trial_days: z.int(),
    terms_url: z.url(),
  })
  .openapi("Plans")

export const trialOrder = z
  .object({ customer: z.string().trim().min(1).max(200).describe("The name that the license shows.") })
  .openapi("TrialOrder")

export const issued = z.object({ license: z.string() }).openapi("Issued")

export const checkoutOrder = z
  .object({
    plan: z.string().max(200),
    users: users.optional().describe("Needed unless the plan is unlimited."),
    return_url: returnUrl,
  })
  .openapi("CheckoutOrder")

export const portalOrder = z.object({ return_url: returnUrl }).openapi("PortalOrder")

export const page = z.object({ url: z.url().describe("Where to send the browser.") }).openapi("Page")

export const renewal = z
  .object({
    version: z.string().max(100).describe("The version of Platrium."),
    active_users: z
      .int()
      .min(0)
      .max(1_000_000)
      .optional()
      .describe("How many people can sign in. Only for a growing subscription, others don't tell."),
  })
  .openapi("Renewal")

export const renewed = z
  .object({
    license: z
      .string()
      .nullable()
      .describe("Null if nothing is paid. The one from before works until its end."),
    subscription: z
      .object({
        state: z.enum(["active", "past_due", "cancelled"]),
        billing: z.enum(BILLING),
        period: z.enum(["month", "year"]),
        users: z.int().nullable(),
        paid_until: time,
        cancels_at: time.nullable(),
      })
      .openapi("Subscription")
      .nullable(),
  })
  .openapi("Renewed")
