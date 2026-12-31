import { z } from "zod"

const config = z.object({
  /** What "platrium-license issuer" wrote. */
  ISSUER: z.string().min(1),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(1),
  /** Whether Stripe works out taxes, which has to be set up there first. */
  STRIPE_TAX: z.stringbool().default(false),
  TERMS_URL: z.url(),
  TRIAL_DAYS: z.coerce.number().int().min(1).max(45).default(30),
})

export type Config = z.infer<typeof config>

/** Reads the settings from wherever the server runs. Says which one is wrong, but not its value. */
export function readConfig(env: object): Config {
  const result = config.safeParse(env)
  if (result.success) return result.data
  const wrong = [...new Set(result.error.issues.map((i) => i.path.join(".")))]
  throw new Error(`These settings are missing or wrong: ${wrong.join(", ")}`)
}
