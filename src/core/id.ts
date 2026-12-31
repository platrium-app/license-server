const ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz"

/** A new random ID, such as "lic_7k2m…", with 125 bits. */
export function newId(prefix: "ins" | "lic"): string {
  const bytes = crypto.getRandomValues(new Uint8Array(25))
  return `${prefix}_${Array.from(bytes, (b) => ALPHABET[b % 32]).join("")}`
}
