import Stripe from "stripe"
import { expect, test } from "vitest"
import { BadWebhook } from "../src/payments/payments.ts"
import { StripePayments } from "../src/payments/stripe.ts"

const SECRET = "whsec_test"

/** Answers calls to Stripe from a list, and keeps what was sent. */
function fake(answers: Record<string, unknown>) {
  const sent: { call: string; body: URLSearchParams }[] = []
  const reply = async (url: unknown, init?: RequestInit) => {
    const call = `${init?.method} ${new URL(String(url)).pathname}`
    sent.push({ call, body: new URLSearchParams(String(init?.body ?? "")) })
    const answer = answers[call]
    return Response.json(answer ?? { error: { message: call } }, { status: answer ? 200 : 404 })
  }
  const client = new Stripe("sk_test_x", { httpClient: Stripe.createFetchHttpClient(reply as typeof fetch) })
  return { sent, payments: new StripePayments({ secretKey: "", webhookSecret: SECRET, tax: false, client }) }
}

const price = (id: string, metadata: object, changes: object = {}) => ({
  id,
  object: "price",
  currency: "usd",
  unit_amount: 500,
  metadata,
  recurring: { interval: "month", interval_count: 1 },
  product: { name: "Enterprise", active: true, description: null, marketing_features: [{ name: "SAML" }] },
  ...changes,
})

const subscription = (status: string) => ({
  id: "sub_1",
  object: "subscription",
  status,
  created: 1_800_000_000,
  cancel_at: null,
  metadata: { installation: "ins_1" },
  customer: { id: "cus_1", name: "Jo", business_name: "Example Inc." },
  items: {
    data: [
      {
        id: "si_1",
        quantity: 20,
        current_period_start: 1_800_000_000,
        current_period_end: 1_802_592_000,
        price: price("price_1", { billing: "fixed" }),
      },
    ],
  },
})

test("only prices with our metadata are plans", async () => {
  const data = [
    price("price_1", { billing: "fixed" }),
    price("price_2", {}),
    price("price_3", { billing: "growing" }, { recurring: { interval: "week", interval_count: 1 } }),
  ]
  const { payments, sent } = fake({ "GET /v1/prices": { object: "list", data, has_more: false } })
  expect(await payments.plans()).toMatchObject([
    { id: "price_1", features: ["SAML"], amount: 500, period: "month" },
  ])
  await payments.plans()
  expect(sent).toHaveLength(1)
})

test("a checkout says which installation it is for", async () => {
  const { payments, sent } = fake({ "POST /v1/checkout/sessions": { url: "https://checkout.example.com" } })
  const plan = { id: "price_1", billing: "fixed" } as never
  await payments.checkout({ plan, users: 20, installation: "ins_1", returnUrl: "https://example.com" })
  expect(sent[0]?.body.get("subscription_data[metadata][installation]")).toBe("ins_1")
  expect(sent[0]?.body.get("line_items[0][quantity]")).toBe("20")
})

test("a failed payment means that the last period was the paid one", async () => {
  const read = (status: string) =>
    fake({ "GET /v1/subscriptions/sub_1": subscription(status) }).payments.subscription("sub_1")
  expect(await read("active")).toMatchObject({
    installation: "ins_1",
    customer: "Example Inc.",
    users: 20,
    state: "active",
    paidUntil: new Date(1_802_592_000_000),
  })
  expect(await read("past_due")).toMatchObject({ state: "past_due", paidUntil: new Date(1_800_000_000_000) })
  expect(await read("unpaid")).toMatchObject({ state: "cancelled" })
})

test("webhooks have to be signed", async () => {
  const { payments } = fake({})
  const payload = JSON.stringify({ id: "evt_1", object: "event", data: { object: subscription("active") } })
  const cryptoProvider = Stripe.createSubtleCryptoProvider()
  const signature = await Stripe.webhooks.generateTestHeaderStringAsync({
    payload,
    secret: SECRET,
    cryptoProvider,
  })
  expect(await payments.readWebhook(payload, signature)).toBe("sub_1")
  await expect(payments.readWebhook(`${payload} `, signature)).rejects.toThrow(BadWebhook)
})
