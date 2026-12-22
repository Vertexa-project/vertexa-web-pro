// Enquadramento da foto de evolução (Quadro #3428). PURO. O arquivo original nunca é regravado: guardamos só o ponto central e o zoom.
// Quadro 3:4. zoom 1 = a foto inteira (proporção original); x/y = ponto da foto (0 a 1) que fica no meio do quadro. Nulo = foto inteira.
export interface Crop { x: number; y: number; zoom: number }
export interface CropRow { crop_x?: number | string | null; crop_y?: number | string | null; crop_zoom?: number | string | null }

export const FRAME_RATIO = 3 / 4; // largura / altura
export const MAX_ZOOM = 5;
const H = 1 / FRAME_RATIO; // altura do quadro em "larguras de quadro"

/** A foto inteira, sem enquadramento. */
export const WHOLE_PHOTO: Crop = { x: 0.5, y: 0.5, zoom: 1 };

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export function cropOf(row: CropRow | null | undefined): Crop | null {
  if (!row || row.crop_x == null || row.crop_y == null || row.crop_zoom == null) return null;
  return { x: Number(row.crop_x), y: Number(row.crop_y), zoom: Number(row.crop_zoom) };
}

/** Tamanho da foto desenhada, em larguras de quadro. `ratio` = largura / altura da foto. */
function drawn(ratio: number, zoom: number): { w: number; h: number } {
  return ratio > FRAME_RATIO ? { w: zoom, h: zoom / ratio } : { w: H * ratio * zoom, h: H * zoom };
}

/** Mantém a foto cobrindo o quadro no eixo em que sobra foto; no eixo em que falta, centraliza. Zoom 1 vira "foto inteira". */
export function clampCrop(c: Crop, ratio: number): Crop {
  const zoom = clamp(c.zoom, 1, MAX_ZOOM);
  const d = drawn(ratio, zoom);
  const axis = (v: number, size: number, frame: number) => (size <= frame ? 0.5 : clamp(v, frame / 2 / size, 1 - frame / 2 / size));
  return { x: axis(c.x, d.w, 1), y: axis(c.y, d.h, H), zoom };
}

/** Arrastar `dx`/`dy` (em larguras de quadro) move a foto junto com o dedo. */
export function panCrop(c: Crop, ratio: number, dx: number, dy: number): Crop {
  const d = drawn(ratio, c.zoom);
  return clampCrop({ x: c.x - dx / d.w, y: c.y - dy / d.h, zoom: c.zoom }, ratio);
}

/** O que gravar: nulo quando é a foto inteira. */
export function storedCrop(c: Crop, ratio: number): Crop | null {
  const v = clampCrop(c, ratio);
  if (v.zoom <= 1.001) return null;
  const r = (n: number, p: number) => Math.round(n * p) / p;
  return { x: r(v.x, 10000), y: r(v.y, 10000), zoom: r(v.zoom, 1000) };
}

/** Posição e tamanho da foto dentro do quadro, em % (CSS). */
export function frameStyle(crop: Crop, ratio: number): { width: string; height: string; left: string; top: string } {
  const c = clampCrop(crop, ratio);
  const d = drawn(ratio, c.zoom);
  const left = d.w <= 1 ? (1 - d.w) / 2 : clamp(0.5 - c.x * d.w, 1 - d.w, 0);
  const top = d.h <= H ? (H - d.h) / 2 : clamp(H / 2 - c.y * d.h, H - d.h, 0);
  return { width: `${d.w * 100}%`, height: `${(d.h / H) * 100}%`, left: `${left * 100}%`, top: `${(top / H) * 100}%` };
}

/** Pedaço da foto original que aparece no quadro (para o PDF), em pixels. */
export function sourceRect(crop: Crop, width: number, height: number): { sx: number; sy: number; sw: number; sh: number } {
  const ratio = width / height;
  const c = clampCrop(crop, ratio);
  const d = drawn(ratio, c.zoom);
  const fw = Math.min(1, 1 / d.w);
  const fh = Math.min(1, H / d.h);
  const fx = d.w <= 1 ? 0 : clamp(c.x - fw / 2, 0, 1 - fw);
  const fy = d.h <= H ? 0 : clamp(c.y - fh / 2, 0, 1 - fh);
  return { sx: Math.round(fx * width), sy: Math.round(fy * height), sw: Math.round(fw * width), sh: Math.round(fh * height) };
}
