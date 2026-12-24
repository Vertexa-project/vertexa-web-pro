/** Documento da própria clínica com a marca dela (#3428 C25): capa, páginas do arquivo dentro do cabeçalho e rodapé padrão, sem mudar o conteúdo. */
import { Image, View } from "@react-pdf/renderer";

import type { BookletProfile } from "@/lib/api/clinicLibrary";
import { Text } from "./pdfText";
import { Document, HeroBlock, PageShell, type ReportBrand } from "./primitives";
import { QrPdf } from "./QrPdf";
import { TOKENS } from "./theme";

export interface LibraryPage { src: string; w: number; h: number }
export interface LibraryDocPdfProps { title: string; typeLabel: string; clinicName: string; brand: ReportBrand; profile: BookletProfile | null; code: string; emittedAt: string; pages: LibraryPage[] }

const BOX = { w: 515, h: 655 };

export function LibraryDocPdf({ title, typeLabel, clinicName, brand, profile, code, emittedAt, pages }: LibraryDocPdfProps) {
  const shell = {
    paper: "white" as const, brand,
    header: { clinicName, logoUri: brand.logoUri ?? null, code, typeLabel, dateLabel: emittedAt },
    footer: { professional: profile?.professional ?? null, registry: profile?.registry ?? null, emittedAt, clinicName },
  };
  const lines = [profile?.specialties, profile?.contact, profile?.site, profile?.instagram].filter((x): x is string => Boolean(x));
  return (
    <Document title={`${title} · ${clinicName}`} author={profile?.professional || clinicName}>
      <PageShell {...shell}>
        <HeroBlock label={typeLabel} title={title} subtitle={clinicName} />
        <View style={{ marginTop: 28 }}>
          {profile?.professional ? <Text style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.4 }}>{profile.professional}</Text> : null}
          {profile?.registry ? <Text style={{ fontSize: 11, lineHeight: 1.5 }}>{profile.registry}</Text> : null}
          {lines.map((l) => <Text key={l} style={{ fontSize: 11, lineHeight: 1.5, color: TOKENS.muted }}>{l}</Text>)}
        </View>
        {profile?.qr_link ? (
          <View style={{ marginTop: 28, alignItems: "center" }}>
            <QrPdf text={profile.qr_link} size={150} />
            {profile.qr_caption ? <Text style={{ fontSize: 11, lineHeight: 1.4, marginTop: 6 }}>{profile.qr_caption}</Text> : null}
          </View>
        ) : null}
      </PageShell>
      {pages.map((p, i) => {
        const k = Math.min(BOX.w / p.w, BOX.h / p.h);
        return <PageShell key={i} {...shell}><View style={{ alignItems: "center" }}><Image src={p.src} style={{ width: p.w * k, height: p.h * k }} /></View></PageShell>;
      })}
    </Document>
  );
}
