import { describe, expect, it, vi } from "vitest";
import { pdf } from "@react-pdf/renderer";

import type { DocFull } from "@/lib/api/clinicalDocs";

vi.mock("@/lib/api/examRequest", () => ({ getExamBlocks: vi.fn() }));
vi.mock("@/lib/api/patientDocs", () => ({ getPdocHeader: vi.fn() }));
vi.mock("./reportBrand", () => ({ loadReportBrand: vi.fn() }));

import { clinicalDocFilename, patientDocFilename } from "./generateClinicalDocumentPdf";
import { PatientDocumentPdf } from "./PatientDocumentPdf";
import { registerDiskFonts } from "./preview/diskFonts";

registerDiskFonts();

const DOC: DocFull = {
  id: "d1", clinic_id: "c1", patient_id: "p1", patient_name: "Maria Fictícia", encounter_id: null, appointment_id: null, doc_type: "declaracao", title: "Declaração de comparecimento",
  signed_at: "2026-12-03T15:30:00Z", professional_name: "Dra. Fictícia", professional_registry: "CRM-SP 123456", provider: "vertexa", is_demo: false, sncr_number: null, item_count: 0,
  invalidated: false, invalidated_at: null, invalidated_reason: null, resend_count: 0, clinic_name: "Clínica Fictícia", content_hash: "b".repeat(64), items: [],
  content: "Declaro que Maria Fictícia esteve em consulta no dia 03/12/2026, das 09:15 às 10:00.",
  patient: { name: "Maria Fictícia", birth_date: "1990-05-17", cpf: "52998224725", address: null },
  professional: { name: "Dra. Fictícia", registry_number: "CRM-SP 123456", specialty: "Clínica médica" },
};
const HEADER = { professional_address: "Rua Fictícia, 100", professional_phone: "(17) 3000-0000", place: "Clínica Fictícia", event_start: null, event_end: null, template_title: "Declaração de comparecimento" };

async function bytesOf(el: React.ReactElement): Promise<Buffer> {
  const stream = await pdf(el).toBuffer();
  const chunks: Buffer[] = [];
  for await (const c of stream as unknown as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

describe("PDF da declaração ao paciente", () => {
  it("gera um PDF válido com cabeçalho, com e sem marca da clínica e sem cabeçalho", async () => {
    for (const [header, brand] of [[HEADER, { logoUri: null, color: "#0a7" }], [HEADER, null], [null, null]] as const) {
      const b = await bytesOf(<PatientDocumentPdf doc={DOC} header={header} brand={brand} />);
      expect(b.subarray(0, 5).toString()).toBe("%PDF-");
      expect(b.length).toBeGreaterThan(1500);
    }
  });
  it("documento invalidado também gera", async () => {
    const b = await bytesOf(<PatientDocumentPdf doc={{ ...DOC, invalidated: true, invalidated_at: "2026-12-04T10:00:00Z" }} header={HEADER} brand={null} />);
    expect(b.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("nome do arquivo sem acento, com título, paciente e data", () => {
    expect(patientDocFilename(DOC)).toBe("declaracao-de-comparecimento-maria-ficticia-2026-12-03");
    expect(clinicalDocFilename({ doc_type: "relatorio", is_demo: false, signed_at: "2026-12-03T10:00:00Z" })).toBe("relatorio-2026-12-03");
  });
});
