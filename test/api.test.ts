import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest"
import type { PaidSubscription } from "../src/payments/payments.ts"
import { newInstallation } from "./keys.ts"
import { startServer } from "./server.ts"

const DAY = 86_400_000
const inDays = (days: number) => new Date(Math.floor(Date.now() / 1000) * 1000 + days * DAY)
const daysUntil = (time: string) => Math.round((Date.parse(time) - Date.now()) / DAY)
const returnUrl = "https://files.example.com/admin/license"

let server: Awaited<ReturnType<typeof startServer>>
let who: Awaited<ReturnType<typeof newInstallation>>
let id: string
let count = 0

beforeAll(async () => {
  server = await startServer()
})
afterAll(() => server.dispose())
beforeEach(async () => {
  id = `installation-${++count}`
  who = await newInstallation(id)
})

/** Buys a plan and says that it was paid. */
async function buy(billing: PaidSubscription["billing"], changes: Partial<PaidSubscription> = {}) {
  const order = {
    plan: `price_${billing}`,
    users: billing === "unlimited" ? undefined : 20,
    return_url: returnUrl,
  }
  expect((await server.post(who, "/v1/checkouts", order)).body).toEqual({
    url: "https://pay.example.com/checkout",
  })
  const checkout = server.payments.checkouts.at(-1)
  const paid: PaidSubscription = {
    id: `sub_${count}`,
    installation: checkout?.installation ?? null,
    customerId: `cus_${count}`,
    customer: "Example Inc.",
    plan: "enterprise",
    billing,
    period: "month",
    users: billing === "unlimited" ? null : 20,
    state: "active",
    paidUntil: inDays(30),
    cancelsAt: null,
    createdAt: inDays(0),
    ...changes,
  }
  await tell(paid)
  return paid
}

async function tell(paid: PaidSubscription) {
  server.payments.paid.set(paid.id, paid)
  expect((await server.webhook(paid.id)).status).toBe(204)
}

const renew = (activeUsers?: number) =>
  server.post(who, "/v1/licenses", { version: "1.0.0", active_users: activeUsers })

describe("plans", () => {
  test("are public", async () => {
    const response = await server.app.request("/v1/plans")
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*")
    expect(await response.json()).toMatchObject({
      plans: [{ billing: "fixed" }, { billing: "growing" }, { billing: "unlimited" }],
      trial_days: 30,
      terms_url: "https://example.com/terms",
    })
  })
})

describe("calls", () => {
  const order = { customer: "Example Inc." }

  test("need a signature", async () => {
    const response = await server.app.request("/v1/trials", {
      method: "POST",
      body: JSON.stringify(order),
      headers: { "Content-Type": "application/json" },
    })
    expect(response.status).toBe(401)
  })

  test("can't be changed or sent elsewhere", async () => {
    const headers = await who.headers("POST", "/v1/trials", JSON.stringify(order))
    const send = (path: string, content: unknown) =>
      server.app.request(path, { method: "POST", body: JSON.stringify(content), headers })
    expect((await send("/v1/trials", { customer: "Other" })).status).toBe(401)
    expect((await send("/v1/licenses", order)).status).toBe(401)
  })

  test("are only good for five minutes", async () => {
    const old = new Date(Date.now() - 6 * 60_000).toISOString()
    expect((await server.post(who, "/v1/trials", order, old)).status).toBe(401)
    expect((await server.post(who, "/v1/trials", order, "never")).status).toBe(401)
  })

  test("say what is wrong with them", async () => {
    const { status, body } = await server.post(who, "/v1/trials", { customer: " " })
    expect(status).toBe(400)
    expect(body).toMatchObject({ code: "INVALID", message: expect.stringContaining("customer") })
  })
})

describe("trials", () => {
  test("last 30 days and can't be started again", async () => {
    const { body } = await server.post(who, "/v1/trials", { customer: "Example Inc." })
    const license = await server.open(body.license)
    expect(license).toMatchObject({
      installation: id,
      installation_key: who.installationKey,
      customer: "Example Inc.",
      trial: true,
      billing: "unlimited",
    })
    expect(license.users).toBeUndefined()
    expect(daysUntil(license.ends_at)).toBe(30)

    const again = await server.post(who, "/v1/trials", { customer: "Other" })
    expect((await server.open(again.body.license)).ends_at).toBe(license.ends_at)

    // Somebody with the same ID, but another key.
    const other = await newInstallation(id)
    expect((await server.post(other, "/v1/trials", { customer: "Other" })).body.code).toBe("TRIAL_USED")

    await server.db
      .prepare("UPDATE trials SET ends_at = ? WHERE installation_id = ?")
      .bind(inDays(-1).toISOString(), id)
      .run()
    expect((await server.post(who, "/v1/trials", { customer: "Example Inc." })).body.code).toBe("TRIAL_USED")
  })

  test("aren't for those who paid before", async () => {
    await buy("unlimited", { state: "cancelled" })
    expect((await server.post(who, "/v1/trials", { customer: "Example Inc." })).body.code).toBe(
      "ALREADY_SUBSCRIBED",
    )
  })
})

describe("subscriptions", () => {
  test("give nothing before they are paid", async () => {
    expect((await renew()).body).toEqual({ license: null, subscription: null })
  })

  test("with a fixed number of users", async () => {
    await buy("fixed")
    const { body } = await renew()
    const license = await server.open(body.license)
    expect(license).toMatchObject({ billing: "fixed", users: 20, customer: "Example Inc." })
    expect(license.trial).toBeUndefined()
    expect(daysUntil(license.paid_until)).toBe(30)
    expect(daysUntil(license.ends_at)).toBe(44)
    expect(body.subscription).toMatchObject({ state: "active", users: 20 })
  })

  test("that grow bill the reported number", async () => {
    const paid = await buy("growing")
    expect((await renew()).body.code).toBe("USERS_MISSING")
    const { body } = await renew(31)
    expect((await server.open(body.license)).users).toBeUndefined()
    expect(body.subscription.users).toBe(31)
    expect(server.payments.paid.get(paid.id)?.users).toBe(31)
  })

  test("for a year still get licenses for 45 days", async () => {
    await buy("unlimited", { period: "year", paidUntil: inDays(365) })
    const license = await server.open((await renew()).body.license)
    expect(daysUntil(license.ends_at)).toBe(45)
    expect(daysUntil(license.paid_until)).toBe(365)
  })

  test("work for some more days if a payment fails, and then end", async () => {
    const paid = await buy("fixed")
    await tell({ ...paid, state: "past_due", paidUntil: inDays(-1) })
    const { body } = await renew()
    expect(body.subscription.state).toBe("past_due")
    expect(daysUntil((await server.open(body.license)).ends_at)).toBe(13)
    await tell({ ...paid, state: "past_due", paidUntil: inDays(-15) })
    expect((await renew()).body.license).toBeNull()
    await tell({ ...paid, state: "cancelled" })
    expect((await renew()).body).toMatchObject({ license: null, subscription: { state: "cancelled" } })
  })

  test("are asked about if a message got lost", async () => {
    const paid = await buy("fixed", { paidUntil: inDays(-1) })
    server.payments.paid.set(paid.id, { ...paid, paidUntil: inDays(29) })
    expect(daysUntil((await renew()).body.subscription.paid_until)).toBe(29)
  })

  test("can only be bought once at a time", async () => {
    const paid = await buy("fixed")
    const order = { plan: "price_unlimited", return_url: returnUrl }
    expect((await server.post(who, "/v1/checkouts", order)).body.code).toBe("ALREADY_SUBSCRIBED")
    await tell({ ...paid, state: "cancelled" })
    expect((await server.post(who, "/v1/checkouts", order)).status).toBe(200)
    expect(server.payments.checkouts.at(-1)?.customerId).toBe(paid.customerId)
  })

  test("refuse orders that make no sense", async () => {
    const order = async (content: object) =>
      (await server.post(who, "/v1/checkouts", { return_url: returnUrl, ...content })).body.code
    expect(await order({ plan: "price_other" })).toBe("NO_SUCH_PLAN")
    expect(await order({ plan: "price_fixed" })).toBe("USERS_MISSING")
    expect(await order({ plan: "price_unlimited", return_url: "javascript:alert(1)" })).toBe("INVALID")
  })

  test("are managed at the provider", async () => {
    expect((await server.post(who, "/v1/portal-sessions", { return_url: returnUrl })).body.code).toBe(
      "NO_SUBSCRIPTION",
    )
    const paid = await buy("fixed")
    const { body } = await server.post(who, "/v1/portal-sessions", { return_url: returnUrl })
    expect(body.url).toBe(`https://pay.example.com/portal/${paid.customerId}`)
  })

  test("belong to the key and not only to the ID", async () => {
    await buy("fixed")
    const other = await newInstallation(id)
    expect((await server.post(other, "/v1/licenses", { version: "1" })).body.license).toBeNull()
  })
})

describe("webhooks", () => {
  test("need the signature of the provider", async () => {
    expect((await server.webhook("sub_x", "bad")).status).toBe(400)
  })

  test("about other subscriptions are ignored", async () => {
    expect((await server.webhook("sub_unknown")).status).toBe(204)
    expect(server.events.at(-1)?.event).toBe("subscription.unknown")
  })
})

describe("records", () => {
  test("say who got which license", async () => {
    const paid = await buy("fixed")
    await tell(paid) // again, which changes nothing
    const { license } = (await renew()).body
    const { id: licenseId } = await server.open(license)

    const events = await server.db
      .prepare("SELECT action, actor, license FROM audit_events WHERE installation_id = ? ORDER BY id")
      .bind(id)
      .all()
    expect(events.results).toEqual([
      { action: "checkout.started", actor: "installation", license: null },
      { action: "subscription.created", actor: "stripe", license: null },
      { action: "license.issued", actor: "installation", license: licenseId },
    ])
    expect(server.events.at(-1)).toMatchObject({
      event: "license.issued",
      attributes: { "platrium.installation.id": id, "platrium.license.id": licenseId, "platrium.users": 20 },
    })
    const now = await server.db
      .prepare("SELECT * FROM current_licenses WHERE installation_id = ?")
      .bind(id)
      .all()
    expect(now.results).toMatchObject([
      { license: licenseId, customer: "Example Inc.", users: 20, version: "1.0.0" },
    ])
  })

  test("can't be changed", async () => {
    await expect(server.db.prepare("DELETE FROM audit_events").run()).rejects.toThrow("can not be deleted")
    await expect(server.db.prepare("UPDATE audit_events SET actor = 'x'").run()).rejects.toThrow(
      "can not be changed",
    )
  })
})
