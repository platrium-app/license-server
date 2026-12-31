import { z } from "zod"
import { base64 } from "./base64.ts"
import { open, readPrivateKey, sign } from "./signed-text.ts"

const LICENSE = "platrium_license_v1."
const ISSUER = "platrium_issuer_v1."

export const BILLING = ["fixed", "growing", "unlimited"] as const
/** How a subscription follows the number of users. */
export type Billing = (typeof BILLING)[number]

/**
 * What an installation may use. Platrium ignores fields it doesn't know, so new ones can be
 * added at any time. If it must not ignore one, its name goes into a list called "critical".
 */
export interface License {
  id: string
  installation: string
  installation_key: string
  customer: string
  plan: string
  trial?: true
  billing: Billing
  /** Only if fixed. */
  users?: number
  issued_at: string
  /** When the next payment is due. */
  paid_until: string
  /** Some days later, and what counts. */
  ends_at: string
}

const issuerFile = z.object({ issuer: z.string(), private_key: z.string() })
const issuerContent = z.object({ key: z.string(), ends_at: z.iso.datetime({ offset: true }) })

/** The key that signs licenses, together with what a root key says about it. */
export class Issuer {
  readonly endsAt: Date
  readonly #certificate: string
  readonly #key: CryptoKey

  private constructor(certificate: string, key: CryptoKey, endsAt: Date) {
    this.#certificate = certificate
    this.#key = key
    this.endsAt = endsAt
  }

  /** Reads what "platrium-license issuer" wrote. */
  static async read(file: string): Promise<Issuer> {
    const { issuer, private_key } = issuerFile.parse(JSON.parse(file))
    const opened = open(ISSUER, issuer)
    if (!opened) throw new Error("ISSUER isn't what platrium-license wrote")
    const { key: publicKey, ends_at } = issuerContent.parse(opened.content)
    const key = await readPrivateKey(base64.decode(private_key))
    // Platrium would refuse every license if these two didn't belong together.
    const probe = open(ISSUER, await sign(ISSUER, {}, key))
    if (!(await probe?.verify(base64.decode(publicKey))))
      throw new Error("ISSUER has the private key of another one")
    return new Issuer(issuer.slice(ISSUER.length), key, new Date(ends_at))
  }

  /** Returns the text that an administrator could also paste into Platrium. */
  async issue(license: License): Promise<string> {
    if (new Date(license.ends_at) > this.endsAt) throw new Error("the license would end after its issuer")
    if ((license.billing === "fixed") !== (license.users !== undefined)) {
      throw new Error("a fixed license has a number of users, and no other has one")
    }
    return `${await sign(LICENSE, license, this.#key)}.${this.#certificate}`
  }
}
