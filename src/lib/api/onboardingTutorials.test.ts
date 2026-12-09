import { describe, expect, it } from "vitest";

import { toTutorialVideo } from "./onboardingTutorials";

const url = (p: string) => `https://cdn/${p}`;

describe("toTutorialVideo", () => {
  it("sem linha ou sem vídeo válido, null", () => {
    expect(toTutorialVideo(undefined, url)).toBeNull();
    expect(toTutorialVideo({ title: "x", video_path: null, video_url: null }, url)).toBeNull();
    expect(toTutorialVideo({ title: "x", video_path: null, video_url: "https://evil.com/a" }, url)).toBeNull();
  });
  it("arquivo vira URL pública", () => {
    expect(toTutorialVideo({ title: "T", video_path: "clinic/1.mp4", video_url: null }, url)).toEqual({
      title: "T",
      kind: "file",
      src: "https://cdn/clinic/1.mp4",
    });
  });
  it("link do YouTube vira embed e vale mais que arquivo", () => {
    expect(
      toTutorialVideo({ title: null, video_path: "a.mp4", video_url: "https://youtu.be/dQw4w9WgXcQ" }, url),
    ).toEqual({ title: "", kind: "youtube", src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" });
  });
});
