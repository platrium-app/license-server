import type { Issuer } from "../license/license.ts"
import type { Identity } from "../license/request.ts"
import type { PaidSubscription, Payments } from "../payments/payments.ts"
import type { Installation, Subscription } from "../store/schema.ts"
import type { Store } from "../store/store.ts"
import type { Telemetry } from "../telemetry/telemetry.ts"
import type { AuditEvent } from "./audit.ts"
import { Failure } from "./failure.ts"
import { newId } from "./id.ts"
import { register } from "./installations.ts"
import { endOf } from "./terms.ts"

/** Buys subscriptions, follows what the payment provider says about them, and issues their licenses. */
export class Subscriptions {
  readonly #store: Store
  readonly #payments: Payments
  readonly #issuer: Issuer
  readonly #telemetry: Telemetry

  constructor(store: Store, payments: Payments, issuer: Issuer, telemetry: Telemetry) {
    this.#store = store
    this.#payments = payments
    this.#issuer = issuer
    this.#telemetry = telemetry
  }

  /** Returns the address to pay at. The subscription only exists once the provider tells us. */
  async checkout(who: Identity, order: { plan: string; users?: number; returnUrl: string }, now: Date) {
    const plan = (await this.#payments.plans()).find((p) => p.id === order.plan)
    if (!plan) throw new Failure(404, "NO_SUCH_PLAN", "This plan isn't offered any more.")
    if (plan.billing !== "unlimited" && order.users === undefined) {
      throw new Failure(400, "USERS_MISSING", "This plan needs a number of users.")
    }
    const installation = await register(this.#store, who, now)
    const before = await this.#store.subscriptionsOf(installation.id)
    if (before.some((s) => s.state !== "cancelled")) {
      throw new Failure(409, "ALREADY_SUBSCRIBED", "This installation has a subscription already.")
    }
    const url = await this.#payments.checkout({
      plan,
      users: order.users ?? 1,
      installation: installation.id,
      customerId: before[0]?.customerId,
      returnUrl: order.returnUrl,
    })
    await this.#store.commit({
      action: "checkout.started",
      actor: "installation",
      installation,
      details: { price: plan.id, billing: plan.billing, period: plan.period },
    })
    return url
  }

  async portal(who: Identity, returnUrl: string): Promise<string> {
    const { subscription } = await this.#current(who)
    if (!subscription) throw new Failure(404, "NO_SUBSCRIPTION", "This installation has no subscription.")
    return this.#payments.portal(subscription.customerId, returnUrl)
  }

  /** Returns a new license for what is paid, or none, and how the subscription is. */
  async renew(who: Identity, report: { version: string; activeUsers?: number }, now: Date) {
    let { installation, subscription } = await this.#current(who)
    if (installation) await this.#store.seen(installation.id, report.version, now)
    if (!installation || !subscription) return { license: null, subscription: null }

    // We may have missed a message about the payment.
    if (subscription.state !== "cancelled" && new Date(subscription.paidUntil) <= now) {
      subscription = (await this.sync(subscription.id, "installation", now)) ?? subscription
    }
    if (subscription.billing === "growing" && subscription.state !== "cancelled") {
      if (report.activeUsers === undefined) {
        throw new Failure(400, "USERS_MISSING", "This subscription is billed by the number of users.")
      }
      if (report.activeUsers !== subscription.users) {
        const changed = await this.#payments.setUsers(subscription.id, Math.max(1, report.activeUsers))
        if (changed) subscription = await this.#save(changed, installation, "installation", now)
      }
    }
    return { license: await this.#issue(installation, subscription, now), subscription }
  }

  /** Copies a subscription as it is now. Safe to repeat and in any order. */
  async sync(id: string, actor: AuditEvent["actor"], now: Date): Promise<Subscription | null> {
    const paid = await this.#payments.subscription(id)
    const installation = paid?.installation && (await this.#store.installationById(paid.installation))
    if (!paid || !installation) {
      this.#telemetry.warn("subscription.unknown", { "platrium.subscription.id": id })
      return null
    }
    return this.#save(paid, installation, actor, now)
  }

  async #current(who: Identity) {
    const installation = await this.#store.installation(who)
    const all = installation ? await this.#store.subscriptionsOf(installation.id) : []
    return { installation, subscription: all.find((s) => s.state !== "cancelled") ?? all[0] }
  }

  async #save(paid: PaidSubscription, installation: Installation, actor: AuditEvent["actor"], now: Date) {
    const before = await this.#store.subscription(paid.id)
    const { paidUntil, cancelsAt, createdAt, ...same } = paid
    const row: Subscription = {
      ...same,
      installation: installation.id,
      paidUntil: paidUntil.toISOString(),
      cancelsAt: cancelsAt?.toISOString() ?? null,
      createdAt: createdAt.toISOString(),
      updatedAt: before?.updatedAt ?? now.toISOString(),
    }
    const keys = Object.keys(row) as (keyof Subscription)[]
    if (before && keys.every((key) => before[key] === row[key])) return row
    row.updatedAt = now.toISOString()
    const others = before ? [] : await this.#store.subscriptionsOf(installation.id)
    if (others.some((s) => s.state !== "cancelled")) {
      // Two people paid at the same time. One of them needs a refund.
      this.#telemetry.warn("subscription.duplicate", { "platrium.subscription.id": paid.id })
    }
    await this.#store.commit(
      {
        action: before ? "subscription.changed" : "subscription.created",
        actor,
        installation,
        subscription: row.id,
        details: {
          plan: row.plan,
          billing: row.billing,
          period: row.period,
          users: row.users,
          state: row.state,
          paid_until: row.paidUntil,
          cancels_at: row.cancelsAt,
        },
      },
      this.#store.saveSubscription(row),
    )
    return row
  }

  async #issue(installation: Installation, s: Subscription, now: Date): Promise<string | null> {
    const endsAt = s.state !== "cancelled" && endOf(new Date(s.paidUntil), s.period, now, this.#issuer.endsAt)
    if (!endsAt) return null
    const terms = {
      id: newId("lic"),
      customer: s.customer,
      plan: s.plan,
      billing: s.billing,
    }
    const dates = {
      issued_at: now.toISOString(),
      paid_until: s.paidUntil,
      ends_at: endsAt.toISOString(),
    }
    const text = await this.#issuer.issue({
      ...terms,
      ...dates,
      installation: installation.installationId,
      installation_key: installation.publicKey,
      users: s.billing === "fixed" ? (s.users ?? 1) : undefined,
    })
    await this.#store.commit(
      {
        action: "license.issued",
        actor: "installation",
        installation,
        subscription: s.id,
        license: terms.id,
        details: { trial: false, billing: s.billing, users: s.users, ends_at: dates.ends_at },
      },
      this.#store.addLicense({
        ...terms,
        installation: installation.id,
        subscription: s.id,
        trial: false,
        users: s.users,
        issuedAt: dates.issued_at,
        paidUntil: dates.paid_until,
        endsAt: dates.ends_at,
      }),
    )
    return text
  }
}
