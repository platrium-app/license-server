import type { Billing } from "../license/license.ts"
import type { Period, SubscriptionState } from "../store/schema.ts"

/** Something that can be bought. All of it is entered at Stripe, so changing it needs no release. */
export interface Plan {
  /** The ID of the price. */
  id: string
  name: string
  description: string | null
  features: string[]
  billing: Billing
  period: Period
  /** In the smallest unit of the currency, for each user unless it is unlimited. */
  amount: number
  currency: string
}

/** A subscription as the payment provider has it at the moment. */
export interface PaidSubscription {
  id: string
  /** Which row of installations it was bought for. Null if it isn't one of ours. */
  installation: string | null
  customerId: string
  customer: string
  plan: string
  billing: Billing
  period: Period
  users: number | null
  state: SubscriptionState
  paidUntil: Date
  cancelsAt: Date | null
  createdAt: Date
}

export interface Checkout {
  plan: Plan
  users: number
  /** The row of the installation, which comes back with the subscription. */
  installation: string
  /** Who bought something before. */
  customerId?: string
  returnUrl: string
}

/** Whoever takes the money. Only this folder knows that it is Stripe. */
export interface Payments {
  plans(): Promise<Plan[]>
  /** Returns the address of the page to pay on. */
  checkout(what: Checkout): Promise<string>
  /** Returns the address where customers see invoices, change their card or cancel. */
  portal(customerId: string, returnUrl: string): Promise<string>
  subscription(id: string): Promise<PaidSubscription | null>
  /** Bills another number of users from now on, on the next invoice. */
  setUsers(id: string, users: number): Promise<PaidSubscription | null>
  /**
   * Reads a message of the provider, which has to be signed. Returns the subscription that it
   * is about, if any. Messages can come twice or late, so only its ID counts.
   */
  readWebhook(body: string, signature: string): Promise<string | null>
}

export class BadWebhook extends Error {}
