// X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(corpo CRU, App Secret). Compara em tempo constante.
const enc = new TextEncoder();

export async function hmacSha256Hex(secret: string, body: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, body as Uint8Array<ArrayBuffer>));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(body: Uint8Array, header: string | null | undefined, appSecret: string | null | undefined): Promise<boolean> {
  if (!appSecret || !header) return false;
  const m = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!m) return false;
  return timingSafeEqual((await hmacSha256Hex(appSecret, body)).toLowerCase(), m[1].toLowerCase());
}
