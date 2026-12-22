// O documento original ao lado dos campos da Conferência (todos os tipos de leitura).
import { ExternalLink, FileText } from "lucide-react";

import { PdfPagesPreview, type PdfFocus } from "./PdfPagesPreview";

export function DocPreview({ previewUrl, isImage, pdfBytes, docText, focus = null, title = "Documento enviado" }: {
  previewUrl: string | null;
  isImage: boolean;
  /** PDF enviado: a prévia é desenhada a partir destes bytes (o iframe de PDF falha no celular). */
  pdfBytes?: ArrayBuffer | null;
  /** DOCX ou texto colado, no lugar da prévia. */
  docText?: string | null;
  focus?: PdfFocus | null;
  title?: string;
}) {
  return (
    <div data-testid="conf-documento" className="min-w-0 space-y-2 lg:sticky lg:top-3 lg:self-start">
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <div className="relative overflow-hidden rounded-md border bg-muted/30">
        {previewUrl && isImage ? (
          <img src={previewUrl} alt="Documento enviado" className="max-h-[480px] w-full object-contain lg:max-h-[calc(100vh-8rem)]" />
        ) : docText ? (
          <pre data-testid="conf-doc-text" className="max-h-72 overflow-auto whitespace-pre-wrap break-words p-3 text-xs text-foreground lg:max-h-[calc(100vh-8rem)]">{docText}</pre>
        ) : pdfBytes ? (
          <PdfPagesPreview bytes={pdfBytes} focus={focus} className="max-h-72 lg:h-[calc(100vh-8rem)] lg:max-h-none" />
        ) : previewUrl ? (
          <iframe src={previewUrl} title="Documento enviado" className="h-72 w-full lg:h-[calc(100vh-8rem)]" />
        ) : (
          <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
            <FileText className="h-6 w-6" aria-hidden />
            Não consegui mostrar o documento aqui.
          </div>
        )}
      </div>
      {previewUrl ? (
        <a href={previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-1 text-sm text-primary-ink underline-offset-4 hover:underline">
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
          Abrir o documento em outra aba
        </a>
      ) : null}
    </div>
  );
}
