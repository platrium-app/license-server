import { z } from "zod"
import { base64 } from "./base64.ts"
import { open } from "./signed-text.ts"

const REQUEST = "platrium_request_v1."

/** Which installation it is. The key is in base64, as in a license. */
export interface Identity {
  installation: string
  installationKey: string
}

const content = z.object({ installation: z.string().min(1).max(100), installation_key: z.string().max(64) })

/** Reads what an installation says about itself, which it signed with its own key. */
export async function readRequest(text: string): Promise<Identity | null> {
  const opened = open(REQUEST, text)
  const parsed = content.safeParse(opened?.content)
  if (!opened || !parsed.success) return null
  try {
    if (!(await opened.verify(base64.decode(parsed.data.installation_key)))) return null
  } catch {
    return null
  }
  return { installation: parsed.data.installation, installationKey: parsed.data.installation_key }
}
