/** QR Code em vetor para os PDFs (#3428 C24 e C25). */
import { Path, Svg } from "@react-pdf/renderer";

import { qrMatrix } from "@/lib/promo/qr";

export function QrPdf({ text, size }: { text: string; size: number }) {
  const m = qrMatrix(text), n = m.length + 8;
  const d = m.map((row, y) => row.map((on, x) => (on ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("");
  return <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`}><Path d={`M0 0h${n}v${n}h-${n}z`} fill="#FFFFFF" /><Path d={d} fill="#000000" /></Svg>;
}
