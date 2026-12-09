import { describe, expect, it } from "vitest";

import { youtubeEmbedUrl, youtubeId } from "./youtube";

describe("youtube", () => {
  const id = "dQw4w9WgXcQ";
  it.each([
    `https://www.youtube.com/watch?v=${id}`,
    `https://youtube.com/watch?v=${id}&t=10s`,
    `https://m.youtube.com/watch?feature=share&v=${id}`,
    `https://youtu.be/${id}?si=abc`,
    `https://www.youtube.com/embed/${id}`,
    `https://www.youtube.com/shorts/${id}`,
  ])("reconhece %s", (url) => {
    expect(youtubeId(url)).toBe(id);
    expect(youtubeEmbedUrl(url)).toBe(`https://www.youtube-nocookie.com/embed/${id}?rel=0`);
  });
  it.each([
    "",
    null,
    undefined,
    "não é link",
    `http://www.youtube.com/watch?v=${id}`,
    "https://evil.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=curto",
    "https://www.youtube.com/playlist?list=abc",
  ])("recusa %s", (url) => {
    expect(youtubeId(url as string)).toBeNull();
    expect(youtubeEmbedUrl(url as string)).toBeNull();
  });
});
