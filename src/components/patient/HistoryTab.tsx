import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  FileText,
  FileUp,
  Loader2,
  Printer,
  Pill,
  Scale,
  StickyNote,
  Stethoscope,
  TestTube,
  type LucideIcon,
} from "lucide-react";

import { AsyncSection } from "./AsyncSection";
import { StartEncounterButton } from "@/components/clinical/StartEncounterButton";
import { DocumentViewDialog } from "@/components/documents/DocumentViewDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePatientHistory } from "@/hooks/usePatientHistory";
import { getMyClinicBrand } from "@/lib/api/clinicBrand";
import { getDocumentSignedUrl } from "@/lib/api/documents";
import { getEncountersForPrint, MAX_PRINT_ENCOUNTERS } from "@/lib/api/patientHistory";
import { dateTimeBR } from "@/lib/domain/clinicalDocs";
import { isSafeDocumentUrl } from "@/lib/domain/safeUrl";
import {
  countByType,
  diagnosisOptions,
  EMPTY_FILTER,
  filterHistory,
  HISTORY_TYPE_LABEL,
  HISTORY_TYPE_TAG,
  HISTORY_TYPES,
  monthLabel,
  pageOf,
  PERIOD_LABEL,
  periodText,
  printableEncounters,
  type HistoryFilter,
  type HistoryItem,
  type HistoryType,
  type PeriodPreset,
} from "@/lib/domain/patientHistory";
import { cn } from "@/lib/utils";
import { usePdfWarmup } from "@/hooks/usePdfWarmup";

const TYPE_ICON: Record<HistoryType, LucideIcon> = {
  textolivre: Stethoscope,
  modelo: Stethoscope,
  nota: StickyNote,
  receita: Pill,
  exame: TestTube,
  arquivo: FileText,
  medida: Scale,
  atividade: Activity,
};
const TYPE_TONE: Record<HistoryType, string> = {
  textolivre: "bg-primary/10 text-primary",
  modelo: "bg-primary/10 text-primary",
  nota: "bg-warning/15 text-warning-foreground dark:text-warning",
  receita: "bg-success/10 text-success",
  exame: "bg-info/10 text-info",
  arquivo: "bg-primary/10 text-primary",
  medida: "bg-info/10 text-info",
  atividade: "bg-muted text-muted-foreground",
};

const ALL_DIAGNOSES = "__todos__";
const dayTime = (iso: string) => dateTimeBR(iso);

interface Props {
  patientId: string;
  patientName: string;
  clinicId: string | null;
}

/** Aba "Histórico": tudo o que já aconteceu com o paciente numa linha do tempo só, mais novo em cima. */
export function HistoryTab({ patientId, patientName, clinicId }: Props) {
  usePdfWarmup();
  const { data, isLoading, isError, refetch } = usePatientHistory(patientId, clinicId);
  const [filter, setFilter] = useState<HistoryFilter>(EMPTY_FILTER);
  const [pages, setPages] = useState(1);
  const [openDoc, setOpenDoc] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [printBusy, setPrintBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printed, setPrinted] = useState<string | null>(null);

  const all = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => countByType(all, filter), [all, filter]);
  const filtered = useMemo(() => filterHistory(all, filter), [all, filter]);
  const diagnoses = useMemo(() => diagnosisOptions(all), [all]);
  const printable = useMemo(() => printableEncounters(all, filter), [all, filter]);
  const { shown, hasMore, remaining } = pageOf(filtered, pages);

  const change = (next: Partial<HistoryFilter>) => {
    setFilter((f) => ({ ...f, ...next }));
    setPages(1);
  };
  const toggleType = (t: HistoryType) =>
    change({ types: filter.types.includes(t) ? filter.types.filter((x) => x !== t) : [...filter.types, t] });

  async function openFile(item: HistoryItem, path: string) {
    setNotice(null);
    setBusyKey(item.key);
    const win = window.open("about:blank", "_blank");
    if (win) win.opener = null;
    try {
      const url = await getDocumentSignedUrl(path);
      if (!isSafeDocumentUrl(url)) throw new Error("unsafe");
      if (win) win.location.href = url;
      else window.location.href = url;
    } catch {
      if (win) win.close();
      setNotice("Não foi possível abrir o arquivo. Tente novamente.");
    } finally {
      setBusyKey(null);
    }
  }

  async function printEncounters() {
    setNotice(null);
    setPrinted(null);
    setPrintBusy(true);
    try {
      const picked = printable.slice(0, MAX_PRINT_ENCOUNTERS);
      const [rows, brand, model, { downloadHistoryPrint }] = await Promise.all([
        getEncountersForPrint(picked.map((p) => p.encounter?.id ?? "")),
        getMyClinicBrand().catch(() => null),
        import("@/lib/pdf/historyPrintModel"),
        import("@/lib/pdf/generateHistoryPrint"),
      ]);
      const meta = new Map(picked.map((p) => [p.encounter?.id ?? "", { professional: p.author, kindLabel: p.badges.includes("Retorno") ? "Retorno" : "Consulta inicial", templateName: p.encounter?.templateName ?? null }]));
      await downloadHistoryPrint(
        model.buildHistoryPrintData({
          patientName,
          clinicName: brand?.name ?? "Clínica",
          periodText: periodText(filter),
          encounters: rows,
          meta,
        }),
      );
      if (printable.length > MAX_PRINT_ENCOUNTERS) setNotice(`O PDF leva os ${MAX_PRINT_ENCOUNTERS} atendimentos mais recentes do período. Escolha um período menor para imprimir os outros.`);
      else setPrinted(printable.length === 1 ? "PDF baixado com 1 atendimento." : `PDF baixado com ${printable.length} atendimentos.`);
    } catch {
      setNotice("Não foi possível gerar o PDF. Tente novamente.");
    } finally {
      setPrintBusy(false);
    }
  }

  const isCustom = filter.period === "custom";
  let lastMonth = "";

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-semibold text-foreground">Histórico do paciente</h2>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={printable.length === 0 || printBusy} onClick={() => void printEncounters()}>
            {printBusy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Printer className="h-4 w-4" aria-hidden />}
            Imprimir atendimentos{printable.length > 0 ? ` (${printable.length})` : ""}
          </Button>
          <StartEncounterButton patientId={patientId} label="+ Novo atendimento" icon={false} />
        </div>
      </div>
      {printed ? <p role="status" className="text-sm text-success">{printed}</p> : null}

      <Card>
        <CardContent className="min-w-0 space-y-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-0 flex-1 basis-48 space-y-1.5">
              <Label htmlFor="history-period">Período</Label>
              <Select value={filter.period} onValueChange={(v) => change({ period: v as PeriodPreset })}>
                <SelectTrigger id="history-period">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(PERIOD_LABEL) as PeriodPreset[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PERIOD_LABEL[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {isCustom ? (
              <>
                <div className="min-w-0 flex-1 basis-36 space-y-1.5">
                  <Label htmlFor="history-from">De</Label>
                  <Input id="history-from" type="date" value={filter.from ?? ""} max={filter.to || undefined} onChange={(e) => change({ from: e.target.value })} />
                </div>
                <div className="min-w-0 flex-1 basis-36 space-y-1.5">
                  <Label htmlFor="history-to">Até</Label>
                  <Input id="history-to" type="date" value={filter.to ?? ""} min={filter.from || undefined} onChange={(e) => change({ to: e.target.value })} />
                </div>
              </>
            ) : null}
            {diagnoses.length > 0 ? (
              <div className="min-w-0 flex-1 basis-48 space-y-1.5">
                <Label htmlFor="history-diagnosis">Diagnóstico</Label>
                <Select value={filter.diagnosis ?? ALL_DIAGNOSES} onValueChange={(v) => change({ diagnosis: v === ALL_DIAGNOSES ? undefined : v })}>
                  <SelectTrigger id="history-diagnosis">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_DIAGNOSES}>Todos os diagnósticos</SelectItem>
                    {diagnoses.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 text-sm text-muted-foreground">Mostrar</span>
            {/* Faixa com rolagem só dentro dela: a página nunca rola de lado. */}
            <div role="group" aria-label="Filtrar por tipo" className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
              <Chip active={filter.types.length === 0} onClick={() => change({ types: [] })}>
                Tudo
              </Chip>
              {HISTORY_TYPES.map((t) => (
                <Chip key={t} active={filter.types.includes(t)} onClick={() => toggleType(t)}>
                  {HISTORY_TYPE_LABEL[t]} <span className="text-muted-foreground">({counts[t]})</span>
                </Chip>
              ))}
            </div>
          </div>
          {printable.length === 0 && all.some((i) => i.encounter) ? (
            <p className="text-xs text-muted-foreground">Só atendimentos finalizados vão para o PDF. Nenhum no filtro escolhido.</p>
          ) : null}
        </CardContent>
      </Card>

      {notice ? (
        <p role="status" className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}
      {data && data.failed.length > 0 ? (
        <p role="alert" className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          Não foi possível carregar: {data.failed.join(", ")}.{" "}
          <button type="button" className="font-medium underline" onClick={() => void refetch()}>
            Tentar de novo
          </button>
        </p>
      ) : null}

      <AsyncSection
        isLoading={isLoading}
        isError={isError || (data !== undefined && data.failed.length > 0 && all.length === 0)}
        isEmpty={all.length === 0}
        onRetry={() => void refetch()}
        emptyIcon={FileUp}
        emptyTitle="Sem histórico ainda"
        emptyDescription="Atendimentos, receitas, exames, arquivos, medidas e o que o paciente registrar no app aparecerão aqui."
      >
        {filtered.length === 0 ? (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              Nada neste filtro.{" "}
              <button type="button" className="font-medium text-foreground underline" onClick={() => setFilter(EMPTY_FILTER)}>
                Limpar filtros
              </button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-4 sm:p-6">
              <ol className="space-y-4" aria-label="Histórico do paciente">
                {shown.map((item) => {
                  const month = monthLabel(item.at);
                  const heading = month !== lastMonth;
                  lastMonth = month;
                  const Icon = TYPE_ICON[item.type];
                  return (
                    <li key={item.key} className="min-w-0">
                      {heading ? <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground first-letter:uppercase">{month}</p> : null}
                      <div className="flex min-w-0 gap-3 sm:gap-4">
                        <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-full", TYPE_TONE[item.type])}>
                          <Icon className="h-5 w-5" aria-hidden />
                        </div>
                        <div className={cn("min-w-0 flex-1", item.encounter && "rounded-lg border p-3 sm:p-4")}>
                          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                            {item.encounter ? null : <Badge tone="outline">{HISTORY_TYPE_TAG[item.type]}</Badge>}
                            <p className={cn("min-w-0 break-words text-foreground", item.encounter ? "font-bold" : "font-medium")}>{item.title}</p>
                            {item.badges.map((b) => (
                              <Badge key={b} tone={b === "Demonstração" || b === "Invalidado" ? "warning" : "muted"}>
                                {b}
                              </Badge>
                            ))}
                          </div>
                          {item.summary ? <p className="mt-0.5 break-words text-sm text-muted-foreground">{item.summary}</p> : null}
                          {item.body ? <ExpandableText text={item.body} /> : null}
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                            {item.encounter ? null : (
                              <time dateTime={item.at} className="text-xs text-muted-foreground">
                                {dayTime(item.at)}
                              </time>
                            )}
                            <ItemAction
                              item={item}
                              patientId={patientId}
                              busy={busyKey === item.key}
                              onDocument={setOpenDoc}
                              onFile={(path) => void openFile(item, path)}
                            />
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              {hasMore ? (
                <div className="mt-5 flex justify-center">
                  <Button type="button" variant="outline" onClick={() => setPages((p) => p + 1)}>
                    Carregar mais ({remaining} {remaining === 1 ? "restante" : "restantes"})
                  </Button>
                </div>
              ) : null}
              {data && data.truncated.length > 0 ? (
                <p className="mt-4 text-xs text-muted-foreground">Mostrando os registros mais recentes de: {data.truncated.join(", ")}. Os mais antigos não estão nesta lista.</p>
              ) : null}
            </CardContent>
          </Card>
        )}
      </AsyncSection>

      {openDoc ? <DocumentViewDialog id={openDoc} onClose={() => setOpenDoc(null)} /> : null}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors",
        active ? "border-brand bg-brand/10 font-medium text-foreground" : "border-border text-muted-foreground hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

function ItemAction({
  item,
  patientId,
  busy,
  onDocument,
  onFile,
}: {
  item: HistoryItem;
  patientId: string;
  busy: boolean;
  onDocument: (id: string) => void;
  onFile: (path: string) => void;
}) {
  const a = item.action;
  if (!a) return null;
  const cls = "inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-2 hover:underline";
  if (a.kind === "encounter") {
    return (
      <Link to={`/pacientes/${patientId}/atendimento/${a.encounterId}`} className={cls}>
        Abrir atendimento
      </Link>
    );
  }
  if (a.kind === "document") {
    return (
      <button type="button" className={cls} onClick={() => onDocument(a.documentId)}>
        Abrir documento
      </button>
    );
  }
  return (
    <button type="button" className={cls} disabled={busy} onClick={() => onFile(a.filePath)}>
      {busy ? <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> : null}
      Abrir arquivo
    </button>
  );
}

const CLAMP_LINES = 8;
/** Texto do prontuário resumido em ~8 linhas, com "Mostrar mais" para abrir no lugar. */
function ExpandableText({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.split("\n").length > CLAMP_LINES || text.length > 600;
  return (
    <div className="mt-2">
      <p className={cn("whitespace-pre-line break-words text-sm text-foreground", !open && long && "line-clamp-[8]")}>{text}</p>
      {long ? (
        <button type="button" aria-expanded={open} className="mt-1 text-sm font-medium text-primary hover:underline" onClick={() => setOpen((o) => !o)}>
          {open ? "Mostrar menos" : "Mostrar mais"}
        </button>
      ) : null}
    </div>
  );
}
