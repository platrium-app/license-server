import { base64url } from "./base64.ts"

// The texts that Platrium signs and reads: "<prefix><JSON>.<signature>", both in base64url.
// The prefix is signed too, so none can pass as one of another kind. The other half of this is
// engine/internal/ee/licensing/licensekey in the repository of Platrium.

const ED25519 = "Ed25519"
const text = new TextEncoder()

export async function sign(prefix: string, content: unknown, key: CryptoKey): Promise<string> {
  const signed = prefix + base64url.encode(text.encode(JSON.stringify(content)))
  const signature = await crypto.subtle.sign(ED25519, key, text.encode(signed))
  return `${signed}.${base64url.encode(new Uint8Array(signature))}`
}

/** Reads a signed text, which is only to be trusted once verify says so. */
export function open(prefix: string, whole: string): { content: unknown; verify: Verify } | null {
  const end = whole.lastIndexOf(".")
  const signed = whole.slice(0, end)
  if (end < 0 || !signed.startsWith(prefix)) return null
  try {
    const signature = base64url.decode(whole.slice(end + 1))
    const content: unknown = JSON.parse(
      new TextDecoder().decode(base64url.decode(signed.slice(prefix.length))),
    )
    return { content, verify: (key) => verify(key, signed, signature) }
  } catch {
    return null
  }
}

type Verify = (publicKey: Uint8Array<ArrayBuffer>) => Promise<boolean>

/** Whether a signature is by the holder of a public key. */
export async function verify(
  publicKey: Uint8Array<ArrayBuffer>,
  signed: string,
  signature: Uint8Array<ArrayBuffer>,
): Promise<boolean> {
  if (publicKey.length !== 32 || signature.length !== 64) return false
  const key = await crypto.subtle.importKey("raw", publicKey, ED25519, false, ["verify"])
  return crypto.subtle.verify(ED25519, key, signature, text.encode(signed))
}

/** Reads a private key in PKCS #8. It can't be taken out of the program again. */
export function readPrivateKey(der: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  return crypto.subtle.importKey("pkcs8", der, ED25519, false, ["sign"])
}
