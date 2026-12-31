import { OpenAPIHono } from "@hono/zod-openapi"
import { Failure } from "../core/failure.ts"
import type { Subscriptions } from "../core/subscriptions.ts"
import type { Trials } from "../core/trials.ts"
import type { Identity } from "../license/request.ts"
import type { Payments } from "../payments/payments.ts"
import type { Telemetry } from "../telemetry/telemetry.ts"
import { failure } from "./schemas.ts"

/** What the routes work with. */
export interface Services {
  trials: Trials
  subscriptions: Subscriptions
  payments: Payments
  telemetry: Telemetry
  termsUrl: string
  /** When nothing can be signed any more. */
  issuerEndsAt: Date
}

/** "who" is only there behind the middleware "signed". */
export type Env = { Variables: { who: Identity } }

/** A group of routes that refuses wrong input in the same way as everything else. */
export const router = () =>
  new OpenAPIHono<Env>({
    defaultHook: (result) => {
      if (result.success) return
      const [issue] = result.error.issues
      throw new Failure(400, "INVALID", `${issue?.path.join(".") || "The request"}: ${issue?.message}`)
    },
  })

export const json = <T>(schema: T) => ({ "application/json": { schema } })

/** What every route can also answer. */
export const failed = { default: { description: "It failed.", content: json(failure) } }
