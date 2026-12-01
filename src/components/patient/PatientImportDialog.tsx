import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Loader2, Upload } from "lucide-react";

import { FinTable, NativeSelect, type FinColumn } from "@/components/fin/FinUi";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ImportBatchUndo } from "@/components/patient/ImportBatchUndo";
import { useImportBatches, useImportDedupeKeys, useImportPatients } from "@/hooks/usePatientImportExport";
import { importExportErrorMessage } from "@/lib/api/patientImportExport";
import {
  IMPORT_FIELDS,
  IMPORT_FIELD_LABEL,
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MAX_ROWS,
  buildCandidates,
  buildImportPayload,
  buildPreview,
  canForceDuplicate,
  canUpdateDuplicate,
  countPreview,
  detectDuplicates,
  duplicateLabel,
  importButtonLabel,
  importResultMessage,
  suggestMapping,
  type DuplicateAction,
  type ImportField,
  type PreviewRow,
} from "@/lib/domain/patientImport";
import { ImportFileError, readImportFile, type ParsedImportFile } from "@/lib/domain/patientImportFile";
import { CSV_MIME, downloadBlob } from "@/lib/domain/tableExport";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clinicId: string | null;
  /** Chamado com a mensagem de resultado quando a importação termina (a tela de Pacientes mostra no aviso). */
  onDone?: (message: string) => void;
}

type Step = 1 | 2 | 3 | 4;

const TEMPLATE_HEADERS = IMPORT_FIELDS.map((f) => f.label);
const TEMPLATE_ROWS = [
  ["Ana Exemplo", "ana.exemplo@email.com", "(17) 99812-3344", "10/05/1990", "529.982.247-25", "Feminino", "Emagrecimento", "70,5", "165"],
  ["Bruno Exemplo", "bruno.exemplo@email.com", "(17) 99701-2201", "02/01/1985", "390.533.447-05", "Masculino", "Hipertrofia", "88", "178"],
];

function downloadTemplate() {
  const csv = [TEMPLATE_HEADERS, ...TEMPLATE_ROWS].map((r) => r.join(";")).join("\r\n");
  downloadBlob(`\uFEFF${csv}\r\n`, "modelo_importar_pacientes.csv", CSV_MIME);
}

const REASON_BADGE: Record<PreviewRow["status"], { label: string; tone: "success" | "destructive" | "warning" }> = {
  pronto: { label: "Pronto", tone: "success" },
  erro: { label: "Com erro", tone: "destructive" },
  duplicado: { label: "Possível duplicado", tone: "warning" },
};

export function PatientImportDialog({ open, onOpenChange, clinicId, onDone }: Props) {
  const [step, setStep] = useState<Step>(1);
  const [file, setFile] = useState<ParsedImportFile | null>(null);
  const [mapping, setMapping] = useState<(ImportField | null)[]>([]);
  const [manual, setManual] = useState<Set<number>>(new Set());
  const [forced, setForced] = useState<Set<number>>(new Set());
  const [updates, setUpdates] = useState<Set<number>>(new Set());
  const [batch, setBatch] = useState<{ id: string; count: number } | null>(null);
  const [onlyProblems, setOnlyProblems] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [resultMessage, setResultMessage] = useState<string | null>(null);
  const [leftOut, setLeftOut] = useState<{ line: number; text: string }[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const keys = useImportDedupeKeys(clinicId, open && step >= 3);
  const importMut = useImportPatients(clinicId);
  const batches = useImportBatches(clinicId, open && step === 1);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setFile(null);
    setMapping([]);
    setManual(new Set());
    setForced(new Set());
    setUpdates(new Set());
    setBatch(null);
    setOnlyProblems(false);
    setFileError(null);
    setSubmitError(null);
    setResultMessage(null);
    setLeftOut([]);
    importMut.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function handleFile(f: File | undefined | null) {
    if (!f) return;
    setFileError(null);
    setReading(true);
    try {
      const parsed = await readImportFile(f);
      setFile(parsed);
      setMapping(suggestMapping(parsed.headers));
      setManual(new Set());
      setForced(new Set());
      setUpdates(new Set());
      setStep(2);
    } catch (e) {
      setFileError(e instanceof ImportFileError ? e.message : "Não consegui ler este arquivo. Confira se é um .csv ou .xlsx.");
    } finally {
      setReading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const recognized = mapping.filter((m) => m !== null).length;
  const nameMapped = mapping.includes("name");

  function setColumnField(index: number, value: ImportField | null) {
    setMapping((prev) => prev.map((m, i) => (i === index ? value : value !== null && m === value ? null : m)));
    setManual((prev) => new Set(prev).add(index));
  }

  const preview = useMemo<PreviewRow[]>(() => {
    if (!file || step < 3 || !keys.data) return [];
    const candidates = buildCandidates(file.rows, mapping);
    return buildPreview(candidates, detectDuplicates(candidates, keys.data));
  }, [file, mapping, step, keys.data]);

  const counts = useMemo(() => countPreview(preview, forced, updates), [preview, forced, updates]);
  const shown = useMemo(() => (onlyProblems ? preview.filter((p) => p.status !== "pronto") : preview), [preview, onlyProblems]);

  /** Pular (padrão), atualizar o cadastro existente ou importar mesmo assim: uma escolha só por linha. */
  function chooseAction(line: number, action: DuplicateAction) {
    setForced((prev) => {
      const next = new Set(prev);
      if (action === "criar") next.add(line);
      else next.delete(line);
      return next;
    });
    setUpdates((prev) => {
      const next = new Set(prev);
      if (action === "atualizar") next.add(line);
      else next.delete(line);
      return next;
    });
  }

  /** Escolha para todos os duplicados de uma vez (só vale onde a ação existe: atualizar exige cadastro na clínica). */
  function chooseAll(action: "pular" | "atualizar") {
    setForced(new Set());
    setUpdates(new Set(action === "atualizar" ? preview.filter((p) => p.status === "duplicado" && p.duplicate && canUpdateDuplicate(p.duplicate)).map((p) => p.candidate.line) : []));
  }

  const actionOf = (line: number): DuplicateAction => (updates.has(line) ? "atualizar" : forced.has(line) ? "criar" : "pular");

  async function confirm() {
    if (!file || counts.toImport + counts.updateCount === 0) return;
    setSubmitError(null);
    try {
      const rows = buildImportPayload(preview, forced, updates);
      const res = await importMut.mutateAsync({ filename: file.filename, rows });
      // Ficaram de fora: duplicados que a prévia segurou (e a pessoa não liberou) + os que o servidor ainda barrou.
      const msg = importResultMessage({
        imported: res.imported,
        updated: res.updated ?? 0,
        duplicates: counts.skipped + res.duplicates,
        errors: counts.errors + res.errors,
      });
      setBatch(res.imported > 0 ? { id: res.batch_id, count: res.imported } : null);
      const byLine = new Map(preview.map((p) => [p.candidate.line, p]));
      const out: { line: number; text: string }[] = [];
      for (const p of preview) {
        if (p.status === "erro") out.push({ line: p.candidate.line, text: `${p.candidate.values.name || "Sem nome"} — ${p.candidate.errors.join(", ")}` });
        else if (p.status === "duplicado" && actionOf(p.candidate.line) === "pular") out.push({ line: p.candidate.line, text: `${p.candidate.values.name} — ${duplicateLabel(p.duplicate!)}` });
      }
      for (const r of res.results) {
        if (r.status === "importado" || r.status === "atualizado") continue;
        const p = byLine.get(r.line);
        out.push({ line: r.line, text: `${p?.candidate.values.name ?? "Linha " + r.line} — ${r.status === "duplicado" ? "já cadastrado (conferido pelo servidor)" : "dado inválido"}` });
      }
      out.sort((a, b) => a.line - b.line);
      setLeftOut(out);
      setResultMessage(msg);
      setStep(4);
      onDone?.(msg);
    } catch (e) {
      setSubmitError(importExportErrorMessage(e, "Não foi possível importar. Nada foi gravado. Tente de novo."));
    }
  }

  const columns: FinColumn<PreviewRow>[] = [
    { header: "Linha", cell: (p) => p.candidate.line, nowrap: true },
    { header: "Nome", role: "title", className: "min-w-[8rem] whitespace-normal break-words", cell: (p) => p.candidate.values.name || <span className="text-muted-foreground">Sem nome</span> },
    { header: "Contato", wide: true, className: "min-w-[10rem] whitespace-normal [overflow-wrap:anywhere]", cell: (p) => [p.candidate.values.email, p.candidate.values.phone].filter(Boolean).join(" · ") || "—" },
    {
      header: "Situação",
      role: "badge",
      cell: (p) => <Badge tone={REASON_BADGE[p.status].tone}>{REASON_BADGE[p.status].label}</Badge>,
    },
    {
      header: "Detalhe",
      wide: true,
      className: "min-w-[12rem] whitespace-normal break-words",
      cell: (p) => {
        if (p.status === "erro") return <span className="text-destructive">{p.candidate.errors.join(" · ")}</span>;
        if (p.status === "duplicado" && p.duplicate) {
          return (
            <div className="space-y-1.5">
              <p className="text-warning-foreground dark:text-warning">{duplicateLabel(p.duplicate)}</p>
              <label htmlFor={`action-${p.candidate.line}`} className="sr-only">
                O que fazer com a linha {p.candidate.line}
              </label>
              <NativeSelect
                id={`action-${p.candidate.line}`}
                className="h-9 text-xs"
                value={actionOf(p.candidate.line)}
                onChange={(e) => chooseAction(p.candidate.line, e.target.value as DuplicateAction)}
              >
                <option value="pular">Pular (não importar)</option>
                {canUpdateDuplicate(p.duplicate) ? <option value="atualizar">Atualizar o cadastro existente</option> : null}
                {canForceDuplicate(p.duplicate) ? <option value="criar">Importar mesmo assim</option> : null}
              </NativeSelect>
              {!canForceDuplicate(p.duplicate) ? <p className="text-xs text-muted-foreground">{p.duplicate.reason === "cpf" ? "CPF" : "E-mail"} repetido não vira cadastro novo.</p> : null}
            </div>
          );
        }
        return <span className="text-muted-foreground">—</span>;
      },
    },
  ];

  const title = "Importar pacientes";
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {step === 4 ? "Importação concluída" : `Passo ${step} de 3`} · nada é gravado sem a sua confirmação
          </DialogDescription>
        </DialogHeader>

        <DialogBody className="min-w-0 space-y-4">
          {step === 1 ? (
            <div className="space-y-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  void handleFile(e.dataTransfer.files?.[0]);
                }}
                className={`flex flex-col items-center gap-2 rounded-lg border-2 border-dashed p-6 text-center ${dragging ? "border-primary bg-primary/5" : "border-border"}`}
              >
                <FileSpreadsheet className="h-8 w-8 text-muted-foreground" aria-hidden />
                <p className="font-medium text-foreground">Solte aqui o CSV ou a planilha</p>
                <p className="text-sm text-muted-foreground">Exportado da Doctoralia, Dietbox, WebDiet ou de uma planilha sua.</p>
                <input
                  ref={inputRef}
                  id="import-file"
                  type="file"
                  accept=".csv,.xlsx,.txt,.tsv"
                  className="sr-only"
                  aria-label="Arquivo de pacientes (CSV ou XLSX)"
                  onChange={(e) => void handleFile(e.target.files?.[0])}
                />
                <Button type="button" disabled={reading} onClick={() => inputRef.current?.click()}>
                  {reading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Upload className="h-4 w-4" aria-hidden />}
                  Escolher arquivo
                </Button>
              </div>
              {fileError ? (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {fileError}
                </p>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Até {IMPORT_MAX_ROWS} pacientes e {Math.round(IMPORT_MAX_FILE_BYTES / 1024 / 1024)} MB por arquivo. Linhas em branco são ignoradas.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
                Baixar modelo de planilha
              </Button>
              {batches.data && batches.data.length > 0 ? (
                <div className="min-w-0 space-y-2 border-t pt-3">
                  <p className="text-sm font-medium text-foreground">Importações anteriores</p>
                  <ul aria-label="Importações anteriores" className="min-w-0 space-y-2">
                    {batches.data.map((b) => (
                      <li key={b.id} className="min-w-0 space-y-1.5 rounded-lg border p-3 text-sm">
                        <p className="break-words font-medium text-foreground">{b.source_filename}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(b.created_at).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} · {b.imported_count} {b.imported_count === 1 ? "paciente criado" : "pacientes criados"}
                          {b.updated_count > 0 ? ` · ${b.updated_count} atualizados` : ""}
                        </p>
                        {b.undone_at ? (
                          <p className="text-xs text-muted-foreground">Lote desfeito: {b.undone_count} {b.undone_count === 1 ? "paciente removido" : "pacientes removidos"}.</p>
                        ) : (
                          <ImportBatchUndo clinicId={clinicId} batchId={b.id} count={b.imported_count} filename={b.source_filename} />
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === 2 && file ? (
            <div className="space-y-3">
              <div className="min-w-0 rounded-lg border p-3 text-sm">
                <p className="break-words font-medium text-foreground">{file.filename}</p>
                <p className="text-muted-foreground">
                  {file.rows.length} {file.rows.length === 1 ? "linha" : "linhas"} · {file.headers.length} {file.headers.length === 1 ? "coluna" : "colunas"} ·{" "}
                  {recognized} {recognized === 1 ? "ligada" : "ligadas"}
                </p>
              </div>
              <ul aria-label="Colunas do arquivo" className="min-w-0 space-y-2">
                {file.headers.map((h, i) => {
                  const field = mapping[i] ?? null;
                  const example = file.rows.find((r) => (r.cells[i] ?? "").trim() !== "")?.cells[i]?.trim();
                  return (
                    <li key={`${h}-${i}`} className="grid min-w-0 gap-2 rounded-lg border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-medium text-foreground">{h || `Coluna ${i + 1}`}</p>
                        {example ? <p className="truncate text-xs text-muted-foreground">ex.: {example}</p> : null}
                      </div>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <NativeSelect
                          aria-label={`Campo para a coluna ${h || i + 1}`}
                          value={field ?? ""}
                          className="min-w-0 flex-1"
                          onChange={(e) => setColumnField(i, (e.target.value || null) as ImportField | null)}
                        >
                          <option value="">Sem campo (ignorar)</option>
                          {IMPORT_FIELDS.map((f) => (
                            <option key={f.key} value={f.key}>
                              {f.label}
                            </option>
                          ))}
                        </NativeSelect>
                        {field ? (
                          <Badge tone={manual.has(i) ? "primary" : "success"}>{manual.has(i) ? "Ajustada" : "Ligada"}</Badge>
                        ) : (
                          <Badge tone="muted">Ignorada</Badge>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {!nameMapped ? (
                <p role="alert" className="text-sm font-medium text-warning-foreground dark:text-warning">
                  Ligue uma coluna a “{IMPORT_FIELD_LABEL.name}” para continuar.
                </p>
              ) : null}
            </div>
          ) : null}

          {step === 3 ? (
            keys.isLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Conferindo duplicados na sua clínica…
              </p>
            ) : keys.isError ? (
              <div className="space-y-2">
                <p role="alert" className="text-sm font-medium text-destructive">
                  Não consegui conferir os pacientes já cadastrados, então não é seguro importar agora.
                </p>
                <Button type="button" variant="outline" size="sm" onClick={() => void keys.refetch()}>
                  Tentar de novo
                </Button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2" aria-label="Resumo da prévia">
                  <Badge tone="success">{counts.ready} {counts.ready === 1 ? "pronto" : "prontos"}</Badge>
                  <Badge tone="destructive">{counts.errors} com erro</Badge>
                  <Badge tone="warning">{counts.duplicates} {counts.duplicates === 1 ? "possível duplicado" : "possíveis duplicados"}</Badge>
                  {counts.updateCount > 0 ? <Badge tone="primary">{counts.updateCount} {counts.updateCount === 1 ? "cadastro a atualizar" : "cadastros a atualizar"}</Badge> : null}
                  <Button type="button" variant="ghost" size="sm" onClick={() => setOnlyProblems((v) => !v)} aria-pressed={onlyProblems}>
                    {onlyProblems ? "Mostrar todas as linhas" : "Mostrar só as com problema"}
                  </Button>
                </div>
                {counts.duplicates > 0 ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-2" aria-label="Escolha para todos os duplicados">
                    <span className="text-sm text-muted-foreground">Duplicados:</span>
                    <Button type="button" variant="outline" size="sm" onClick={() => chooseAll("pular")}>
                      Pular todos
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => chooseAll("atualizar")}>
                      Atualizar os que já têm cadastro
                    </Button>
                  </div>
                ) : null}
                {shown.length > 0 ? (
                  <FinTable label="Prévia da importação" rows={shown} rowKey={(p) => String(p.candidate.line)} columns={columns} />
                ) : (
                  <p className="text-sm text-muted-foreground">Nenhuma linha com problema.</p>
                )}
                <p className="text-sm text-muted-foreground">
                  Duplicado é pulado por padrão. Em cada um você escolhe pular, atualizar o cadastro existente (só completa o que está vazio, nunca troca o que já está preenchido) ou importar mesmo assim (só telefone ou nome e nascimento repetidos). E-mail e CPF repetidos nunca viram cadastro novo. Nenhum paciente é juntado a outro. Linha com erro não entra.
                  Não enviamos convite nem e-mail: o convite do app continua sendo uma ação sua, paciente a paciente.
                </p>
                {submitError ? (
                  <p role="alert" className="text-sm font-medium text-destructive">
                    {submitError}
                  </p>
                ) : null}
              </div>
            )
          ) : null}

          {step === 4 ? (
            <div className="space-y-3">
              <p role="status" className="text-base font-medium text-foreground">
                {resultMessage}
              </p>
              <p className="text-sm text-muted-foreground">Cada paciente importado mostra “Importado de {file?.filename}” na Timeline da ficha.</p>
              {batch ? (
                <div className="min-w-0 space-y-1 border-t pt-3">
                  <p className="text-xs text-muted-foreground">Importou o arquivo errado? Desfaça só este lote.</p>
                  <ImportBatchUndo clinicId={clinicId} batchId={batch.id} count={batch.count} filename={file?.filename ?? "este arquivo"} />
                </div>
              ) : null}
              {leftOut.length > 0 ? (
                <div className="min-w-0 space-y-1">
                  <p className="text-sm font-medium text-foreground">Ficaram de fora</p>
                  <ul aria-label="Linhas que ficaram de fora" className="min-w-0 space-y-1 text-sm text-muted-foreground">
                    {leftOut.map((l) => (
                      <li key={l.line} className="break-words">
                        Linha {l.line}: {l.text}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </DialogBody>

        <DialogFooter>
          {step === 1 ? (
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
          ) : null}
          {step === 2 ? (
            <>
              <Button type="button" variant="outline" onClick={() => setStep(1)}>
                Voltar
              </Button>
              <Button type="button" disabled={!nameMapped} onClick={() => setStep(3)}>
                Conferir prévia
              </Button>
            </>
          ) : null}
          {step === 3 ? (
            <>
              <Button type="button" variant="outline" disabled={importMut.isPending} onClick={() => setStep(2)}>
                Voltar
              </Button>
              <Button type="button" disabled={counts.toImport + counts.updateCount === 0 || importMut.isPending || keys.isLoading || keys.isError} onClick={() => void confirm()}>
                {importMut.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {importButtonLabel(counts.toImport, counts.updateCount)}
              </Button>
            </>
          ) : null}
          {step === 4 ? (
            <Button type="button" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
