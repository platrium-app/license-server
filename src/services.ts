import { Subscriptions } from "./core/subscriptions.ts"
import { Trials } from "./core/trials.ts"
import type { Services } from "./http/context.ts"
import type { Issuer } from "./license/license.ts"
import type { Payments } from "./payments/payments.ts"
import type { Store } from "./store/store.ts"
import type { Telemetry } from "./telemetry/telemetry.ts"

/** Puts the parts together. Whatever runs the server brings the adapters. */
export function createServices(parts: {
  store: Store
  issuer: Issuer
  payments: Payments
  telemetry: Telemetry
  trialDays: number
  termsUrl: string
}): Services {
  const { store, issuer, payments, telemetry, trialDays, termsUrl } = parts
  return {
    trials: new Trials(store, issuer, trialDays),
    subscriptions: new Subscriptions(store, payments, issuer, telemetry),
    payments,
    telemetry,
    termsUrl,
    issuerEndsAt: issuer.endsAt,
  }
}
