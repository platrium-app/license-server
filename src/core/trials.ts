import type { Issuer } from "../license/license.ts"
import type { Identity } from "../license/request.ts"
import type { Installation, Trial } from "../store/schema.ts"
import type { Store } from "../store/store.ts"
import { Failure } from "./failure.ts"
import { newId } from "./id.ts"
import { register } from "./installations.ts"
import { addDays } from "./terms.ts"

/** Gives an installation its only trial. Asking again returns a license with the same end. */
export class Trials {
  readonly days: number
  readonly #store: Store
  readonly #issuer: Issuer

  constructor(store: Store, issuer: Issuer, days: number) {
    this.#store = store
    this.#issuer = issuer
    this.days = days
  }

  async start(who: Identity, customer: string, now: Date): Promise<string> {
    const installation = await register(this.#store, who, now)
    if ((await this.#store.subscriptionsOf(installation.id)).length > 0) {
      throw new Failure(409, "ALREADY_SUBSCRIBED", "This installation had a subscription already.")
    }
    const known = await this.#store.trial(who.installation)
    if (known) {
      if (known.installation !== installation.id || new Date(known.endsAt) <= now) {
        throw new Failure(409, "TRIAL_USED", "This installation had its trial already.")
      }
      return this.#issue(installation, known, now)
    }
    const trial: Trial = {
      installationId: who.installation,
      installation: installation.id,
      customer,
      startedAt: now.toISOString(),
      endsAt: addDays(now, this.days).toISOString(),
    }
    await this.#store.commit(
      { action: "trial.started", actor: "installation", installation, details: { ends_at: trial.endsAt } },
      this.#store.addTrial(trial),
    )
    return this.#issue(installation, trial, now)
  }

  async #issue(installation: Installation, trial: Trial, now: Date): Promise<string> {
    const terms = {
      id: newId("lic"),
      customer: trial.customer,
      plan: "enterprise",
      billing: "unlimited",
    } as const
    const text = await this.#issuer.issue({
      ...terms,
      installation: installation.installationId,
      installation_key: installation.publicKey,
      trial: true,
      issued_at: now.toISOString(),
      paid_until: trial.endsAt,
      ends_at: trial.endsAt,
    })
    await this.#store.commit(
      {
        action: "license.issued",
        actor: "installation",
        installation,
        license: terms.id,
        details: { trial: true, billing: terms.billing, ends_at: trial.endsAt },
      },
      this.#store.addLicense({
        ...terms,
        installation: installation.id,
        trial: true,
        issuedAt: now.toISOString(),
        paidUntil: trial.endsAt,
        endsAt: trial.endsAt,
      }),
    )
    return text
  }
}
