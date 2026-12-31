import type { Identity } from "../license/request.ts"
import type { Installation } from "../store/schema.ts"
import type { Store } from "../store/store.ts"
import { newId } from "./id.ts"

/** Returns the row of an installation, which its first trial or checkout adds. */
export async function register(store: Store, who: Identity, now: Date): Promise<Installation> {
  const known = await store.installation(who)
  if (known) return known
  const at = now.toISOString()
  await store.addInstallation({
    id: newId("ins"),
    installationId: who.installation,
    publicKey: who.installationKey,
    version: null,
    createdAt: at,
    lastSeenAt: at,
  })
  const added = await store.installation(who)
  if (!added) throw new Error("an installation wasn't saved")
  return added
}
