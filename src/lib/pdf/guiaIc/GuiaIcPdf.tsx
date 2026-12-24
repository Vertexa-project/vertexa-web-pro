// PDF A4 do guia educativo de IC (Quadro #3183): "Coração em Equilíbrio" no padrão novo da Vertexa (Geist, cor e nome da clínica, nome e registro do
// profissional no rodapé, "via VERTEXA"). Uma página A4 por seção incluída do documento; as páginas são as do guia original, na ordem do documento.
import type { BookletProfile } from "@/lib/api/clinicLibrary";
import { Document, PageShell } from "../primitives";
import { docCode } from "../dataRules";
import type { Biblioteca, GuiaDoc } from "../../../../supabase/functions/_shared/guiaIc/types";
import { SectionPage, type Ctx } from "./sections";

export interface GuiaIcPdfProps {
  doc: GuiaDoc;
  lib: Biblioteca;
  clinicName: string;
  profile: BookletProfile | null;
  /** Logo da clínica (data URI) e cor da marca; sem cor vale o laranja Vertexa. */
  logoUri: string | null;
  color: string | null;
  /** Fonte da imagem por id de ilustração (URL do app ou caminho de disco). */
  illustrationSrc: (id: string) => string | null;
  /** Data de emissão já formatada (dd/mm/aaaa). */
  emittedAt: string;
  /** Semente do código do documento (id + versão). */
  codeSeed: string;
}

export function GuiaIcPdf({ doc, lib, clinicName, profile, logoUri, color, illustrationSrc, emittedAt, codeSeed }: GuiaIcPdfProps) {
  const secoes = doc.secoes.filter((s) => s.incluir);
  const code = docCode(codeSeed);
  const brand = { logoUri, color, clinicName };
  return (
    <Document title={`${lib.modelo.titulo} · ${clinicName}`} author={doc.profissional_nome || clinicName} subject={lib.modelo.nome}>
      {secoes.map((s) => {
        const ctx: Ctx = { profile, lib, doc, clinicName, ilustracao: s.ilustracao_id, src: (id) => (id ? illustrationSrc(id) : null) };
        return (
          <PageShell
            key={s.id_biblioteca}
            paper="white"
            brand={brand}
            header={{ clinicName, logoUri, code, typeLabel: "Guia · Insuficiência cardíaca", dateLabel: emittedAt }}
            footer={{ professional: doc.profissional_nome || null, registry: doc.profissional_registro || null, emittedAt, clinicName }}
          >
            <SectionPage c={ctx} id={s.id_biblioteca} />
          </PageShell>
        );
      })}
    </Document>
  );
}
