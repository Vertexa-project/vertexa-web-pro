import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";

import { Field, NativeSelect } from "@/components/fin/FinUi";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getHistoryImports, importHistory, undoHistoryImport, type HistoryImport, type HistoryResult } from "@/lib/api/agendaReports";
import { HISTORY_TEMPLATE, readHistoryFile, type HistoryFile } from "@/lib/domain/agendaHistoryImport";
import { dateBRText, todayBR } from "@/lib/domain/agendaReports";
import { ImportFileError } from "@/lib/domain/patientImportFile";
import { CSV_MIME, downloadBlob } from "@/lib/domain/tableExport";

const STATUS = { novo: "Nova", repetido: "Repetida", problema: "Com problema" } as const;
const ORDER = { problema: 0, repetido: 1, novo: 2 } as const;
const PAGE = 100;
/** Importações mostradas de início; as anteriores ficam a um clique. */
const PAST = 5;

export function HistoryImportCard({ clinicId, professionals, defaultProfessionalId }: { clinicId: string; professionals: Array<{ id: string; fullName: string | null }>; defaultProfessionalId: string }) {
  const qc = useQueryClient();
  const history = useQuery({ queryKey: ["agendaReports", clinicId, "imports"], queryFn: () => getHistoryImports(clinicId), staleTime: 30_000 });
  const [chosenPro, setPro] = useState("");
  const pro = chosenPro || (professionals.some((p) => p.id === defaultProfessionalId) ? defaultProfessionalId : professionals[0]?.id ?? "");
  const [file, setFile] = useState<{ name: string; data: HistoryFile } | null>(null);
  const [preview, setPreview] = useState<HistoryResult | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [ask, setAsk] = useState<HistoryImport | null>(null);
  const [allPast, setAllPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(job: () => Promise<string | null>) {
    setBusy(true); setError(null); setMessage(null);
    try { setMessage(await job()); }
    catch (e) { setError(e instanceof ImportFileError ? e.message : /BILLING_PATIENT_CAPACITY/.test(String((e as { message?: string } | null)?.message ?? "")) ? `O plano da clínica não comporta os ${preview?.counts.new_patients ?? ""} pacientes novos desta planilha. Nada foi gravado. Veja o limite em Configurações › Faturamento.` : "Não foi possível concluir agora. Nada foi gravado; tente de novo."); }
    finally { setBusy(false); }
  }
  const see = (name: string, data: HistoryFile, professional: string) => run(async () => {
    setPreview(await importHistory(clinicId, data.rows, professional, name, false)); setShown(PAGE); return null;
  });
  function pick(f: File | undefined) {
    setFile(null); setPreview(null);
    if (!f) return;
    void run(async () => {
      const data = await readHistoryFile(f);
      setFile({ name: f.name, data });
      setPreview(await importHistory(clinicId, data.rows, pro, f.name, false)); setShown(PAGE);
      return null;
    });
  }
  const save = () => run(async () => {
    const r = await importHistory(clinicId, file!.data.rows, pro, file!.name, true);
    setFile(null); setPreview(null); await qc.invalidateQueries({ queryKey: ["agendaReports", clinicId] });
    return `${r.imported ?? 0} consulta(s) importada(s) e ${r.patients_created ?? 0} paciente(s) cadastrado(s).`;
  });
  const undo = (id: string) => run(async () => {
    const r = await undoHistoryImport(clinicId, id); await qc.invalidateQueries({ queryKey: ["agendaReports", clinicId] });
    const kept = r.kept_appointments + r.kept_patients;
    return `Importação desfeita: ${r.appointments} consulta(s) e ${r.patients} paciente(s) apagados${kept ? `; ${r.kept_appointments} consulta(s) e ${r.kept_patients} paciente(s) já em uso ficaram` : ""}.`;
  });

  const byLine = new Map(file?.data.rows.map((r) => [r.line, r]) ?? []);
  const rows = preview ? [...preview.rows].sort((a, b) => ORDER[a.status] - ORDER[b.status] || a.line - b.line) : [];

  return (
    <Card>
      <CardContent className="space-y-3 p-4 sm:p-6">
        <h3 className="font-display text-base font-medium">Importar histórico de consultas</h3>
        <p className="text-sm text-muted-foreground">
          Planilha .xlsx ou .csv (primeira aba) só com consultas que já aconteceram; Data e Paciente são obrigatórias. Antes de gravar você vê o que é novo, repetido ou tem problema.
          Consulta importada não gera mensagem, lembrete nem cobrança, e paciente novo entra sem acesso ao app e sem convite. Sem hora, entra ao meio-dia.
        </p>
        <Button type="button" variant="outline" className="min-h-11" onClick={() => downloadBlob(HISTORY_TEMPLATE, "modelo-historico-consultas.csv", CSV_MIME)}><Download aria-hidden />Baixar planilha modelo</Button>
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Profissional das linhas sem profissional" htmlFor="hi-pro">
            <NativeSelect id="hi-pro" value={pro} disabled={busy} onChange={(e) => { setPro(e.target.value); if (file) void see(file.name, file.data, e.target.value); }}>
              {professionals.map((p) => <option key={p.id} value={p.id}>{p.fullName ?? "Profissional"}</option>)}
            </NativeSelect>
          </Field>
          <Field label="Arquivo da planilha" htmlFor="hi-file">
            <Input id="hi-file" type="file" accept=".xlsx,.csv" disabled={busy || !pro} className="min-h-11" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          </Field>
        </div>
        {busy ? <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Trabalhando…</p> : null}
        {preview && file ? (
          <div className="space-y-3 rounded-md border p-3 text-sm">
            <p role="status"><strong>{file.name}</strong>: {preview.counts.novo} nova(s), {preview.counts.repetido} repetida(s), {preview.counts.problema} com problema. {preview.counts.new_patients} paciente(s) novo(s).</p>
            <p className="break-words text-muted-foreground">Colunas lidas: {file.data.recognized.join(", ")}.{file.data.ignored.length ? ` Não usadas: ${file.data.ignored.join(", ")}.` : ""}</p>
            <ul aria-label="Linhas da planilha" tabIndex={0} className="max-h-80 divide-y overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
              {rows.slice(0, shown).map((r) => {
                const source = byLine.get(r.line);
                return (
                  <li key={r.line} className="space-y-0.5 py-2">
                    <p className="break-words"><span className={r.status === "problema" ? "font-medium text-destructive" : "font-medium"}>{STATUS[r.status]}</span> · linha {r.line} · {source?.date ? dateBRText(source.date) : "sem data"} · {source?.name || "sem nome"}{r.status === "novo" && r.new_patient ? " · paciente novo" : ""}</p>
                    {r.reason ? <p className="text-muted-foreground">{r.reason}</p> : null}
                    {r.warnings.map((w) => <p key={w} className="text-muted-foreground">{w}</p>)}
                  </li>
                );
              })}
            </ul>
            {rows.length > shown ? <Button type="button" variant="outline" className="min-h-11" onClick={() => setShown(shown + PAGE)}>Mostrar mais ({rows.length - shown} linhas restantes)</Button> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="button" className="min-h-11" disabled={busy || preview.counts.novo === 0} onClick={() => void save()}>Gravar {preview.counts.novo} consulta(s)</Button>
              <Button type="button" variant="outline" className="min-h-11" disabled={busy} onClick={() => { setFile(null); setPreview(null); }}>Cancelar</Button>
            </div>
          </div>
        ) : null}
        {message ? <p role="status" className="text-sm font-medium">{message}</p> : null}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {history.data?.length ? (
          <ul aria-label="Importações feitas" className="divide-y text-sm">
            {history.data.slice(0, allPast ? undefined : PAST).map((h) => (
              <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-words">{dateBRText(todayBR(new Date(h.created_at)))} · {h.filename} · {h.appointments} consulta(s), {h.patients} paciente(s)</span>
                {h.undone_at ? <span className="text-muted-foreground">desfeita</span>
                  : <Button type="button" variant="outline" className="min-h-11" disabled={busy} aria-label={`Desfazer importação ${h.filename}`} onClick={() => setAsk(h)}>Desfazer</Button>}
              </li>
            ))}
          </ul>
        ) : null}
        {!allPast && (history.data?.length ?? 0) > PAST ? <Button type="button" variant="outline" className="min-h-11" onClick={() => setAllPast(true)}>Ver importações anteriores ({(history.data?.length ?? 0) - PAST})</Button> : null}
        <AlertDialog open={ask !== null} onOpenChange={(o) => { if (!o) setAsk(null); }}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Desfazer esta importação?</AlertDialogTitle>
              <AlertDialogDescription>{ask ? `Apaga ${ask.appointments} consulta(s) e ${ask.patients} paciente(s) que vieram de ${ask.filename}. O que já estiver em uso fica. Para voltar atrás, será preciso importar a planilha de novo.` : ""}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { if (ask) void undo(ask.id); }}>Apagar e desfazer</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </CardContent>
    </Card>
  );
}
