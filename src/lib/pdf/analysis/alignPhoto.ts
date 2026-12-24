// Redesenha a foto no quadro comum, com cabeça e pés nas mesmas linhas. Sem canvas, vai a foto como está.
import { alignRect, FRAME, type BodyMarks } from "@/lib/domain/analysis/align";
import { TOKENS } from "../theme";

export async function alignPhoto(uri: string, marks: BodyMarks): Promise<string> {
  try {
    const img = new Image();
    img.src = uri;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = FRAME.width;
    canvas.height = FRAME.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return uri;
    ctx.fillStyle = TOKENS.white;
    ctx.fillRect(0, 0, FRAME.width, FRAME.height);
    const r = alignRect(marks, img.naturalWidth, img.naturalHeight);
    ctx.drawImage(img, r.x, r.y, r.w, r.h);
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return uri;
  }
}
