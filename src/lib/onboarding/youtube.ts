const ID = "[A-Za-z0-9_-]{11}";

/** Extrai o id de um link do YouTube (watch, youtu.be, embed ou shorts). Outro endereço devolve null. */
export function youtubeId(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  const host = url.hostname.replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = url.pathname.split("/")[1] ?? null;
  else if (host === "youtube.com") {
    if (url.pathname === "/watch") id = url.searchParams.get("v");
    else {
      const m = url.pathname.match(new RegExp(`^/(?:embed|shorts)/(${ID})`));
      id = m?.[1] ?? null;
    }
  }
  return id && new RegExp(`^${ID}$`).test(id) ? id : null;
}

/** Endereço para o `<iframe>` (sem cookies de rastreio e sem vídeos sugeridos de outros canais). */
export function youtubeEmbedUrl(raw: string | null | undefined): string | null {
  const id = youtubeId(raw);
  return id ? `https://www.youtube-nocookie.com/embed/${id}?rel=0` : null;
}
