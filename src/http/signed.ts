import type { MiddlewareHandler } from "hono"
import { Failure } from "../core/failure.ts"
import { base64, base64url } from "../license/base64.ts"
import { readRequest } from "../license/request.ts"
import { verify } from "../license/signed-text.ts"
import type { Env } from "./context.ts"

/** How far the clock of an installation may be off. */
const MAX_AGE_MS = 5 * 60_000

/** What an installation signs for a call. */
export const callText = (method: string, path: string, time: string, body: string) =>
  `platrium_call_v1\n${method}\n${path}\n${time}\n${body}`

/**
 * Lets only installations in, which sign each call with the key that their license is for. So
 * there are no passwords or tokens to lose.
 */
export const signed: MiddlewareHandler<Env> = async (c, next) => {
  const refuse = (message: string) => new Failure(401, "UNAUTHENTICATED", message)
  const who = await readRequest(c.req.header("Platrium-Installation") ?? "")
  if (!who) throw refuse("Platrium-Installation isn't a whole license request.")

  const time = c.req.header("Platrium-Time") ?? ""
  if (!(Math.abs(Date.now() - Date.parse(time)) <= MAX_AGE_MS)) {
    throw refuse("The clock of this server is off by more than five minutes.")
  }
  const text = callText(c.req.method, c.req.path, time, await c.req.text())
  let ok = false
  try {
    const signature = base64url.decode(c.req.header("Platrium-Signature") ?? "")
    ok = await verify(base64.decode(who.installationKey), text, signature)
  } catch {
    // It isn't base64.
  }
  if (!ok) throw refuse("The signature of this call is wrong.")
  c.set("who", who)
  await next()
}

/** The headers of a signed call, for the description of the API. */
export const signedCall = [{ installation: [], time: [], signature: [] }]
