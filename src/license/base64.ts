function encode(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

const decode = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

/** With padding, as Go writes bytes in JSON. */
export const base64 = { encode, decode }

/** Without padding, for texts that people copy. */
export const base64url = {
  encode: (bytes: Uint8Array) => encode(bytes).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", ""),
  decode: (text: string) => decode(text.replaceAll("-", "+").replaceAll("_", "/")),
}
