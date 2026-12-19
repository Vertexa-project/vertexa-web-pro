// Cache da foto: chave = SHA-256 da imagem (e do texto, se houver). Mesma foto não chama o modelo de novo.
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new Uint8Array(bytes)));
}

/** Foto + texto escrito junto são um pedido diferente de só a foto. */
export async function cacheKey(imageBytes: Uint8Array, text: string): Promise<string> {
  const img = await sha256Hex(imageBytes);
  if (!text) return img;
  return sha256Hex(new TextEncoder().encode(`${img}|${text.trim().toLowerCase()}`));
}
