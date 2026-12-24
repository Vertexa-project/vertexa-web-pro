/** Cartaz A4 e cartão 85 x 55 mm da divulgação (#3428 C24): o desenho pronto (300 pontos por polegada) numa página do tamanho real. */
import { Document, Image, Page, pdf } from "@react-pdf/renderer";

export const promoPdf = (png: string, size: { w: number; h: number }, title: string): Promise<Blob> =>
  pdf(<Document title={title}><Page size={[size.w, size.h]}><Image src={png} style={{ width: size.w, height: size.h }} /></Page></Document>).toBlob();
