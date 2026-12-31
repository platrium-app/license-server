import { callText } from "../src/http/signed.ts"
import { base64, base64url } from "../src/license/base64.ts"
import { sign } from "../src/license/signed-text.ts"

// Keys are made for each run, so there are none in this repository.

async function newKey() {
  const pair = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair
  const publicKey = new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer)
  const pkcs8 = new Uint8Array((await crypto.subtle.exportKey("pkcs8", pair.privateKey)) as ArrayBuffer)
  return { key: pair.privateKey, publicKey, pkcs8 }
}

/** What "platrium-license issuer" writes, and the public key of its root. */
export async function newIssuer(endsAt: string) {
  const [root, issuer] = [await newKey(), await newKey()]
  const content = { key: base64.encode(issuer.publicKey), root: "test", ends_at: endsAt }
  const text = await sign("platrium_issuer_v1.", content, root.key)
  const file = JSON.stringify({ issuer: text, private_key: base64.encode(issuer.pkcs8) })
  return { file, root: root.publicKey }
}

/** An installation, which signs its calls as the engine of Platrium does. */
export async function newInstallation(id: string) {
  const { key, publicKey } = await newKey()
  const installationKey = base64.encode(publicKey)
  const request = await sign(
    "platrium_request_v1.",
    { installation: id, installation_key: installationKey },
    key,
  )
  return {
    installationKey,
    async headers(method: string, path: string, body: string, time = new Date().toISOString()) {
      const text = new TextEncoder().encode(callText(method, path, time, body))
      const signature = new Uint8Array(await crypto.subtle.sign("Ed25519", key, text))
      return {
        "Content-Type": "application/json",
        "Platrium-Installation": request,
        "Platrium-Time": time,
        "Platrium-Signature": base64url.encode(signature),
      }
    },
  }
}
