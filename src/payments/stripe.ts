import Stripe from "stripe"
import { BILLING, type Billing } from "../license/license.ts"
import { BadWebhook, type Checkout, type PaidSubscription, type Payments, type Plan } from "./payments.ts"

/** How long the plans are kept in memory. */
const PLANS_FOR_MS = 5 * 60_000

const isBilling = (value: unknown): value is Billing => BILLING.includes(value as Billing)
const isPeriod = (value: unknown) => value === "month" || value === "year"
const time = (seconds: number) => new Date(seconds * 1000)

/**
 * Prices are ours if their metadata has "billing" (fixed, growing or unlimited). "plan" is
 * what the license says, and "enterprise" without it.
 */
export class StripePayments implements Payments {
  readonly #stripe: Stripe
  readonly #webhookSecret: string
  readonly #tax: boolean
  #plans?: { list: Plan[]; until: number }

  constructor(options: { secretKey: string; webhookSecret: string; tax: boolean; client?: Stripe }) {
    this.#stripe =
      options.client ?? new Stripe(options.secretKey, { httpClient: Stripe.createFetchHttpClient() })
    this.#webhookSecret = options.webhookSecret
    this.#tax = options.tax
  }

  async plans(): Promise<Plan[]> {
    if (this.#plans && this.#plans.until > Date.now()) return this.#plans.list
    const list: Plan[] = []
    const prices = this.#stripe.prices.list({ active: true, type: "recurring", expand: ["data.product"] })
    for await (const price of prices) {
      const { product, recurring, metadata, unit_amount } = price
      if (typeof product === "string" || product.deleted || !product.active) continue
      if (!isBilling(metadata.billing) || unit_amount === null) continue
      if (!isPeriod(recurring?.interval) || recurring?.interval_count !== 1) continue
      list.push({
        id: price.id,
        name: product.name,
        description: product.description,
        features: product.marketing_features.flatMap((f) => f.name ?? []),
        billing: metadata.billing,
        period: recurring.interval as Plan["period"],
        amount: unit_amount,
        currency: price.currency,
      })
    }
    list.sort((a, b) => a.name.localeCompare(b.name) || a.amount - b.amount)
    this.#plans = { list, until: Date.now() + PLANS_FOR_MS }
    return list
  }

  async checkout({ plan, users, installation, customerId, returnUrl }: Checkout): Promise<string> {
    const session = await this.#stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: plan.id, quantity: plan.billing === "unlimited" ? 1 : users }],
      client_reference_id: installation,
      subscription_data: { metadata: { installation } },
      ...(customerId
        ? { customer: customerId, customer_update: { address: "auto", name: "auto" } }
        : { name_collection: { business: { enabled: true, optional: true } } }),
      automatic_tax: { enabled: this.#tax },
      success_url: returnUrl,
      cancel_url: returnUrl,
    })
    if (!session.url) throw new Error("Stripe returned a checkout without an address")
    return session.url
  }

  async portal(customerId: string, returnUrl: string): Promise<string> {
    const session = await this.#stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl,
    })
    return session.url
  }

  async subscription(id: string): Promise<PaidSubscription | null> {
    return read(await this.#stripe.subscriptions.retrieve(id, { expand: ["customer"] }))
  }

  async setUsers(id: string, users: number): Promise<PaidSubscription | null> {
    const { items } = await this.#stripe.subscriptions.retrieve(id)
    const item = items.data[0]
    if (!item) return null
    const changed = await this.#stripe.subscriptions.update(id, {
      items: [{ id: item.id, quantity: users }],
      proration_behavior: "create_prorations",
      expand: ["customer"],
    })
    return read(changed)
  }

  async readWebhook(body: string, signature: string): Promise<string | null> {
    let event: Stripe.Event
    try {
      event = await this.#stripe.webhooks.constructEventAsync(
        body,
        signature,
        this.#webhookSecret,
        undefined,
        Stripe.createSubtleCryptoProvider(),
      )
    } catch (error) {
      throw new BadWebhook("this isn't signed by Stripe", { cause: error })
    }
    const { object } = event.data
    return "object" in object && object.object === "subscription" ? object.id : null
  }
}

function read(s: Stripe.Subscription): PaidSubscription | null {
  const item = s.items.data[0]
  const { customer } = s
  if (!item || !isBilling(item.price.metadata.billing) || !isPeriod(item.price.recurring?.interval))
    return null
  if (typeof customer === "string") throw new Error("the customer of a subscription wasn't expanded")
  const { billing, plan = "enterprise" } = item.price.metadata
  const state = stateOf(s.status)
  // Stripe begins the next period before it is paid. If that fails, the last one was the paid one.
  const paidUntil = state === "past_due" ? item.current_period_start : item.current_period_end
  return {
    id: s.id,
    installation: s.metadata.installation ?? null,
    customerId: customer.id,
    customer: (!customer.deleted && (customer.business_name || customer.name)) || "Customer",
    plan,
    billing,
    period: item.price.recurring?.interval as PaidSubscription["period"],
    users: billing === "unlimited" ? null : (item.quantity ?? 1),
    state,
    paidUntil: time(paidUntil),
    cancelsAt: s.cancel_at === null ? null : time(s.cancel_at),
    createdAt: time(s.created),
  }
}

function stateOf(status: Stripe.Subscription.Status): PaidSubscription["state"] {
  if (status === "active" || status === "trialing") return "active"
  return status === "past_due" ? "past_due" : "cancelled"
}
