# Platrium License Server

Sells subscriptions for the Enterprise Edition of [Platrium](https://github.com/platrium-app/platrium) and issues their licenses. It is a small TypeScript server on Cloudflare Workers with a D1 database. Customers never run it, and Platrium keeps working while it is down.

## How it works

1. An administrator picks a plan in Platrium. Platrium asks for a checkout and opens the payment page of Stripe.
2. Stripe tells this server that the subscription was paid.
3. Platrium asks for its license once a week. Each one is signed, and only works on the installation it was issued for.

There are no accounts or passwords. An installation signs each call with its own key, and Platrium only does that for its administrators. Card numbers stay at Stripe.

`openapi.json` describes the API. It is written from the code by `npm run openapi`. Old versions of Platrium keep calling it, so `/v1` only ever gets additions.

## Layout

| Folder          | What is in it                                                  |
| --------------- | -------------------------------------------------------------- |
| `src/core`      | The rules: trials, subscriptions, and how long a license lasts |
| `src/license`   | The text of a license, and how it is signed                    |
| `src/http`      | Routes, schemas, and checking who calls                        |
| `src/payments`  | `Payments`, and Stripe as the one implementation               |
| `src/telemetry` | `Telemetry`, and JSON logs as the one implementation           |
| `src/store`     | Everything that touches the database                           |
| `src/worker.ts` | Puts it together on Cloudflare                                 |

`core` knows nothing about Stripe or Cloudflare. To run it elsewhere, write another `worker.ts` and give `Store` another SQLite database.

## Development

You need Node.js 24 or newer. The tests make their own keys and database, and need no account anywhere.

```bash
npm install
npm test
npm run check
```

To run it, copy `.dev.vars.example` to `.dev.vars`, fill in keys from Stripe's test mode, and start it with `npm run dev`. `stripe listen --forward-to localhost:8787/webhooks/stripe` brings the webhooks. `npm run format` fixes the formatting.

## Plans

Plans are products at Stripe, so changing a price or a text needs no release. A price is offered if it is active, monthly or yearly, and has this metadata:

| Metadata  | Value                                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `billing` | `fixed`: up to the number of users that was bought<br>`growing`: any number, billed by how many there are<br>`unlimited`: any number for one price |
| `plan`    | What the license says. `enterprise` if it is missing                                                                                               |

The name, description and marketing features of the product are shown too.

## Deployment

1. Run `npx wrangler d1 create platrium-licenses` and put its ID into `wrangler.jsonc`.
2. Set the secrets with `npx wrangler secret put <name>`:
   - `ISSUER`: the file that `platrium-license issuer` wrote. The root key never goes on a server.
   - `STRIPE_SECRET_KEY`
   - `STRIPE_WEBHOOK_SECRET`
3. Run `npm run deploy`.
4. At Stripe, add a webhook to `/webhooks/stripe` with the events `customer.subscription.created`, `.updated` and `.deleted`, and set up the customer portal.

`TERMS_URL`, `TRIAL_DAYS` and `STRIPE_TAX` are in `wrangler.jsonc`. `/health` says when the issuer ends.

## Records

Every trial, checkout, subscription change and license is saved in `audit_events` together with the change itself. The database refuses to change or delete these. The view `current_licenses` shows who has which license now:

```bash
npx wrangler d1 execute DB --remote --command "SELECT * FROM current_licenses"
```

Each event is also logged as a line of JSON, with names from OpenTelemetry where it has one. Logs have IDs, but no names of customers. Workers Logs index the fields, and [can send them to any OTLP endpoint](https://developers.cloudflare.com/workers/observability/exporting-opentelemetry-data/). For anything else, implement `Telemetry`.
