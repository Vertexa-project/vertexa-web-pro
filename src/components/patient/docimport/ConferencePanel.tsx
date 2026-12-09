import { ExternalLink, FileText, Library, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  conferenceStatus, DEMO_BADGE, DOC_KIND_LABEL, emptyDietItem, fieldError, libraryForTipo, linkedExercise, LINK_NONE, markChecked, pickOption, setExerciseLink, setFieldValue,
  type ConferenceState, type DocKind, type DocReadResult, type ReadField,
} from "@/lib/domain/docImport";
import { BLOCK_REGIONS, ITEM_TYPES, ITEM_TYPE_LABEL, REGION_NAME } from "../../../../supabase/functions/_shared/docread/blocks";
import type { ExerciseLibraryItem } from "@/lib/domain/exerciseLibrary";
import { cn } from "@/lib/utils";
import { PdfPagesPreview } from "./PdfPagesPreview";

interface Props {
  kind: DocKind;
  result: DocReadResult;
  state: ConferenceState;
  onChange: (next: ConferenceState) => void;
  today: string;
  fileName: string;
  previewUrl: string | null;
  isImage: boolean;
  /** Treino: catálogo da biblioteca de exercícios (para ligar cada exercício). */
  library?: ExerciseLibraryItem[];
  /** PDF enviado: a prévia é desenhada a partir destes bytes (o iframe de PDF falha no celular). */
  pdfBytes?: ArrayBuffer | null;
  /** DOCX: texto extraído, no lugar da prévia do PDF. */
  docText?: string | null;
  busy: boolean;
  error: string | null;
  /** Aviso fixo acima do rodapé (ex.: "o plano atual será substituído"). */
  replaceWarning?: string | null;
  confirmLabel: string;
  onConfirm: () => void;
  onDiscard: () => void;
}

const SUB_LABEL: Record<string, string> = {
  sets: "Séries", reps: "Repetições", repsmax: "Repetições até", rir: "RIR", rirmax: "RIR até", restmax: "Descanso até (s)", load: "Carga (kg)", rest: "Descanso (s)", note: "Observação",
  tipo: "Tipo", min: "Tempo (min)", sec: "Tempo (s)", km: "Distância (km)", intensity: "Intensidade", hr: "Freq. cardíaca (bpm)", region: "Região do corpo",
  freq: "Vezes por semana", name: "Texto do documento",
};

/** Vínculo de um exercício do treino com a biblioteca: ligado, a conferir (parecidos) ou fora do catálogo. */
function LibraryLink({ ek, name, state, library, disabled, onChange }: {
  ek: string; name: string; state: ConferenceState; library: ExerciseLibraryItem[]; disabled: boolean; onChange: (n: ConferenceState) => void;
}) {
  const match = state.matches?.[ek];
  if (!match) return null;
  const choice = state.links?.[ek];
  const linked = linkedExercise(state, ek);
  const unresolved = (match.status === "ambiguous" || match.status === "similar") && !choice;
  const keep = choice === LINK_NONE || ((match.status === "none" || match.status === "region") && !choice);
  const value = choice ?? (match.status === "linked" && match.item ? match.item.id : "");
  const groups = [...new Set(library.map((i) => i.groupLabel))];
  const id = `lib-${ek}`;
  return (
    <div data-testid={`lib-${ek}`} data-state={linked ? "linked" : unresolved ? "pending" : "free"} className="mt-2 min-w-0 space-y-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Library className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        {linked ? (
          <Badge tone="success" className="max-w-full whitespace-normal break-words">Biblioteca: {linked.name}</Badge>
        ) : (
          <span className="text-xs font-semibold text-primary-ink">conferir</span>
        )}
        {linked && match.status === "linked" && match.via && match.via !== "nome" && !choice ? (
          <span className="text-xs text-muted-foreground">reconhecido por {match.via}</span>
        ) : null}
      </div>
      {unresolved ? (
        <p className="text-xs text-primary-ink">
          {match.status === "ambiguous" ? "Mais de um exercício da biblioteca combina" : "Achei exercícios parecidos na biblioteca"}: escolha um ou mantenha o nome do documento.
        </p>
      ) : null}
      {!linked && match.status === "region" && !choice ? (
        <p className="text-xs text-muted-foreground">Não achei «{name}» na biblioteca, mas há exercícios da mesma região do corpo. Se quiser, escolha um; senão fica com o nome do documento.</p>
      ) : null}
      {!linked && match.status === "none" && !choice ? (
        <p className="text-xs text-muted-foreground">Não achei «{name}» na biblioteca. Fica como texto livre, sem animação; se quiser, escolha um da lista.</p>
      ) : null}
      <label htmlFor={id} className="sr-only">Exercício da biblioteca para {name}</label>
      <NativeSelect
        id={id}
        className="h-9 text-xs"
        disabled={disabled}
        value={keep && !linked ? LINK_NONE : value}
        onChange={(e) => onChange(setExerciseLink(state, ek, e.target.value))}
      >
        {unresolved ? <option value="">Escolha na biblioteca…</option> : null}
        <option value={LINK_NONE}>Manter «{name}» como está no documento</option>
        {match.candidates.length > 0 ? (
          <optgroup label={match.status === "region" ? "Da mesma região" : "Parecidos"}>
            {match.candidates.map((c) => (
              <option key={`c-${c.id}`} value={c.id}>{c.name}</option>
            ))}
          </optgroup>
        ) : null}
        {groups.map((g) => (
          <optgroup key={g} label={g}>
            {library.filter((i) => i.groupLabel === g).map((i) => (
              <option key={i.id} value={i.id}>{i.name}</option>
            ))}
          </optgroup>
        ))}
      </NativeSelect>
    </div>
  );
}

interface FieldBoxProps {
  kind: DocKind;
  result: DocReadResult;
  state: ConferenceState;
  field: ReadField;
  today: string;
  label: string;
  disabled: boolean;
  onChange: (n: ConferenceState) => void;
  compact?: boolean;
}

/** Detalhes de um campo: motivo, alternativas, "Conferido" e fonte (página/trecho). */
function FieldExtras({ kind, result, state, field, today, label, disabled, onChange, showSource = true }: Omit<FieldBoxProps, "compact"> & { showSource?: boolean }) {
  const pending = (field.uncertain && !state.checked[field.key]) || emptyDietItem(kind, state, field.key);
  const err = fieldError(kind, field, state, today);
  const value = state.values[field.key] ?? "";
  const id = `conf-${field.key}`;
  return (
    <div id={`${id}-info`} className="mt-1.5 space-y-1">
      {pending ? <p className="text-xs text-primary-ink">{label ? `${label}: ` : ""}{field.reason ?? "Preencha a quantidade."}</p> : null}
      {err && value.trim() !== "" ? (
        <p className="text-xs text-destructive" role="alert">
          {err}
        </p>
      ) : null}
      {field.options && pending ? (
        <div className="flex flex-wrap gap-1.5" aria-label={`Valores lidos para ${label}`}>
          {field.options.map((o) => (
            <button
              key={o}
              type="button"
              disabled={disabled}
              onClick={() => onChange(pickOption(kind, result, state, field.key, o, today))}
              className="rounded-full border border-primary/50 px-2.5 py-0.5 text-xs font-medium text-primary-ink hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {o}
            </button>
          ))}
        </div>
      ) : null}
      {pending ? (
        <Button type="button" size="sm" variant="outline" aria-label={`Conferido, está certo: ${label}`} disabled={disabled || Boolean(err) || (field.required && value.trim() === "") || emptyDietItem(kind, state, field.key)} onClick={() => onChange(markChecked(kind, result, state, field.key, today))}>
          Conferido, está certo
        </Button>
      ) : null}
      {showSource ? (
        field.source ? (
          <p className="break-words text-xs text-muted-foreground">
            Fonte: {field.page ? `página ${field.page} · ` : ""}«{field.source}»
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">{field.value == null ? "Não encontrado no documento." : "Sem trecho de origem."}</p>
        )
      ) : null}
    </div>
  );
}


/** Campo de escolha fechada (tipo do item, região do corpo). Escolher já conta como conferido. */
function ChoiceBox({ field, label, options, placeholder, common, today }: {
  field: ReadField; label: string; options: Array<[string, string]>; placeholder: string; today: string;
  common: Pick<FieldBoxProps, "kind" | "result" | "state" | "disabled" | "onChange">;
}) {
  const { kind, result, state, disabled, onChange } = common;
  const pending = field.uncertain && !state.checked[field.key];
  const value = state.values[field.key] ?? "";
  const id = `conf-${field.key}`;
  return (
    <div data-testid={`field-${field.key}`} data-uncertain={pending ? "true" : "false"} className={cn("min-w-0 rounded-md border p-2", pending ? "border-primary bg-primary/5" : "border-border")}>
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <label htmlFor={id} className={cn("text-xs font-medium", pending ? "text-primary-ink" : "text-foreground")}>{label}</label>
        {pending ? <span className="text-xs font-semibold text-primary-ink">conferir</span> : null}
      </div>
      <NativeSelect id={id} className="mt-1.5 h-9 text-xs" disabled={disabled} value={value} onChange={(e) => onChange(pickOption(kind, result, state, field.key, e.target.value, today))}>
        {value === "" || !options.some(([v]) => v === value) ? <option value="">{placeholder}</option> : null}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </NativeSelect>
      {pending && field.reason ? <p className="mt-1 text-xs text-primary-ink">{field.reason}</p> : null}
      {pending && value !== "" && options.some(([v]) => v === value) ? (
        <Button type="button" size="sm" variant="outline" className="mt-1.5" aria-label={`Conferido, está certo: ${label}`} disabled={disabled}
          onClick={() => onChange(markChecked(kind, result, state, field.key, today))}>
          Conferido, está certo
        </Button>
      ) : null}
    </div>
  );
}

/** Um campo: valor editável, fonte (página/trecho) e, se incerto, laranja + "conferir" até o profissional confirmar. */
function FieldBox(props: FieldBoxProps) {
  const { kind, result, state, field, today, label, disabled, onChange, compact } = props;
  const pending = (field.uncertain && !state.checked[field.key]) || emptyDietItem(kind, state, field.key);
  const done = field.uncertain && state.checked[field.key] && !emptyDietItem(kind, state, field.key);
  const err = fieldError(kind, field, state, today);
  const id = `conf-${field.key}`;
  const value = state.values[field.key] ?? "";
  return (
    <div
      data-testid={`field-${field.key}`}
      data-uncertain={pending ? "true" : "false"}
      className={cn("min-w-0 rounded-md border p-3", compact && "p-2", pending ? "border-primary bg-primary/5" : "border-border")}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <label htmlFor={id} className={cn("text-sm font-medium", compact && "text-xs", pending ? "text-primary-ink" : "text-foreground")}>
          {label}
          {field.unit && !compact ? <span className="font-normal text-muted-foreground"> ({field.unit})</span> : null}
        </label>
        {pending ? <span className="text-xs font-semibold text-primary-ink">conferir</span> : null}
        {done ? <Badge tone="success">conferido</Badge> : null}
      </div>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        inputMode={field.options || /(time|data|note)$/.test(field.key) ? "text" : "decimal"}
        aria-invalid={err ? true : undefined}
        aria-describedby={`${id}-info`}
        className={cn("mt-1.5 h-9", compact && "px-2", pending && "border-primary")}
        onChange={(e) => onChange(setFieldValue(result, state, field.key, e.target.value))}
      />
      {compact ? null : <FieldExtras {...props} />}
    </div>
  );
}

export function ConferencePanel(p: Props) {
  const status = conferenceStatus(p.kind, p.result, p.state, p.today);
  const common = { kind: p.kind, result: p.result, state: p.state, today: p.today, disabled: p.busy, onChange: p.onChange };
  const groups = p.result.groups;

  function body() {
    if (p.kind === "bioimpedancia") {
      return (
        <div className="grid gap-3 sm:grid-cols-2">
          {p.result.fields.map((f) => (
            <FieldBox key={f.key} {...common} field={f} label={f.label} />
          ))}
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {p.kind === "treino" ? (
          <div data-testid="conf-divisoes" className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label="Divisões do treino">
            <span className="text-xs text-muted-foreground">
              {groups.length} {groups.length === 1 ? "divisão" : "divisões"} no documento:
            </span>
            {groups.map((g) => (
              <Badge key={g.id} tone="muted" className="max-w-full whitespace-normal break-words">
                {g.title}{g.subtitle ? ` · ${g.subtitle}` : ""} ({new Set(p.result.fields.filter((f) => f.group === g.id).map((f) => f.key.split(".")[1])).size})
              </Badge>
            ))}
          </div>
        ) : null}
        {groups.map((g) => {
          const fields = p.result.fields.filter((f) => f.group === g.id);
          const optCount = g.option === 1 ? 1 + groups.filter((o) => o.parent === g.id).length : 0;
          return (
            <section
              key={g.id}
              aria-label={g.subtitle ? `${g.title} · ${g.subtitle}` : g.title}
              data-testid={g.parent ? "conf-opcao" : "conf-refeicao"}
              className={g.parent ? "space-y-2 border-l-2 border-primary/30 pl-3" : "space-y-2"}
            >
              <h4 className="text-sm font-semibold text-foreground">
                {g.title}
                {g.subtitle ? <span className="font-normal text-muted-foreground"> · {g.subtitle}</span> : null}
              </h4>
              {g.id.startsWith("w") ? (
                <p className="text-xs text-muted-foreground">Blocos da semana toda, que não são de um dia só. Vão para o plano como «vezes por semana».</p>
              ) : null}
              {optCount > 1 ? (
                <p className="text-xs text-muted-foreground">
                  {optCount} opções nesta refeição: o paciente segue uma delas, e as calorias não se somam.
                </p>
              ) : null}
              {p.kind === "dieta" ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  {fields.map((f) => (
                    <div key={f.key} className={(p.state.values[f.key] ?? "").length > 22 ? "min-w-0 sm:col-span-2" : "min-w-0"}>
                      <FieldBox {...common} field={f} label={f.label} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {[...new Set(fields.map((f) => f.key.split(".").slice(0, 2).join(".")))].map((ek) => {
                    const subs = fields.filter((f) => f.key.startsWith(`${ek}.`));
                    const tipoField = subs.find((f) => f.key === `${ek}.tipo`);
                    const tipo = tipoField ? (p.state.values[tipoField.key] ?? "") : "forca";
                    const name = (p.state.values[`${ek}.name`] ?? "").trim() || subs[0]?.label.split(" · ")[0] || ek;
                    const suffix = (f: ReadField) => f.key.split(".")[2];
                    const main = subs.filter((f) => /^(?:sets|reps|repsmax|rir|rirmax|load|min|sec|km|freq)$/.test(suffix(f)));
                    const mid = subs.filter((f) => /^(?:intensity|hr)$/.test(suffix(f)));
                    const extra = subs.filter((f) => /^(?:rest|restmax|note|name)$/.test(suffix(f)));
                    const regionField = subs.find((f) => suffix(f) === "region");
                    const subLabel = (f: ReadField) => SUB_LABEL[suffix(f)] ?? f.label;
                    const itemLibrary = p.library ? libraryForTipo(tipo, p.library) : undefined;
                    return (
                      <div key={ek} data-testid={`item-${ek}`} data-tipo={tipo || "sem-tipo"} className="min-w-0 rounded-md border p-2" role="group" aria-label={name}>
                        <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={tipo === "forca" || tipo === "" || tipo === "ignorar" ? "muted" : "success"}>{tipo === "" || (tipoField?.uncertain && !p.state.checked[tipoField.key]) ? "A conferir" : ITEM_TYPE_LABEL[tipo as keyof typeof ITEM_TYPE_LABEL] ?? tipo}</Badge>
                          <p className="min-w-0 break-words text-sm font-medium text-foreground">{name}</p>
                        </div>
                        {tipoField ? (
                          <div className="mb-2">
                            <ChoiceBox field={tipoField} label={subLabel(tipoField)} placeholder="Escolha o tipo…" today={p.today} common={common}
                              options={ITEM_TYPES.map((t) => [t, ITEM_TYPE_LABEL[t]] as [string, string])} />
                          </div>
                        ) : null}
                        {tipo === "ignorar" ? <p className="text-xs text-muted-foreground">Esta linha não vai para o plano.</p> : (
                          <>
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                              {main.map((f) => (
                                <FieldBox key={f.key} {...common} field={f} compact label={subLabel(f)} />
                              ))}
                              {mid.map((f) => (
                                <FieldBox key={f.key} {...common} field={f} compact label={subLabel(f)} />
                              ))}
                              {regionField ? (
                                <ChoiceBox field={regionField} label={subLabel(regionField)} placeholder="Escolha a região…" today={p.today} common={common}
                                  options={BLOCK_REGIONS.map((r) => [r, REGION_NAME[r]] as [string, string])} />
                              ) : null}
                              {extra.map((f) => (
                                <div key={f.key} className={cn("min-w-0", /^(?:note|name)$/.test(suffix(f)) ? "col-span-2 sm:col-span-3" : "col-span-1")}>
                                  <FieldBox {...common} field={f} compact label={subLabel(f)} />
                                </div>
                              ))}
                            </div>
                            {subs.filter((f) => f.uncertain && !p.state.checked[f.key] && f.key !== tipoField?.key && f.key !== regionField?.key).map((f) => (
                              <FieldExtras key={f.key} {...common} field={f} label={subLabel(f)} showSource={false} />
                            ))}
                            {itemLibrary && p.state.matches?.[ek] ? <LibraryLink ek={ek} name={name} state={p.state} library={itemLibrary} disabled={p.busy} onChange={p.onChange} /> : null}
                          </>
                        )}
                        {subs[0]?.source ? (
                          <p className="mt-1.5 break-words text-xs text-muted-foreground">
                            Fonte: {subs[0].page ? `página ${subs[0].page} · ` : ""}«{subs[0].source}»
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <Card className="border-primary/40" data-testid="conferencia" role="region" aria-label="Conferência da leitura">
      <CardHeader className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Conferência · lido pela Vertexa IA</CardTitle>
          <div className="flex flex-wrap gap-1.5">
            <Badge tone="warning">Nada foi salvo ainda</Badge>
            {p.result.mode === "demo" ? <Badge tone="muted">Modo demonstração</Badge> : null}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">
          Leitura de {DOC_KIND_LABEL[p.kind].toLowerCase()} a partir do arquivo <span className="break-all font-medium text-foreground">{p.fileName}</span>. Confira cada valor com o
          {" "}documento ao lado antes de confirmar. A Vertexa IA não diagnostica nem prescreve.
        </p>
        {p.result.mode === "demo" ? <p className="text-xs text-muted-foreground">{DEMO_BADGE}</p> : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {p.result.notice ? (
          <p role="status" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning">
            {p.result.notice}
          </p>
        ) : null}
        {p.result.warnings.map((w) => (
          <p key={w} role="alert" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning">
            {w}
          </p>
        ))}
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Documento enviado</h3>
            <div className="relative overflow-hidden rounded-md border bg-muted/30">
              {p.previewUrl && p.isImage ? (
                <img src={p.previewUrl} alt="Documento enviado" className="max-h-[480px] w-full object-contain" />
              ) : p.docText ? (
                <pre data-testid="conf-doc-text" className="max-h-72 overflow-auto whitespace-pre-wrap break-words p-3 text-xs text-foreground lg:max-h-[480px]">{p.docText}</pre>
              ) : p.pdfBytes ? (
                <PdfPagesPreview bytes={p.pdfBytes} />
              ) : p.previewUrl ? (
                <iframe src={p.previewUrl} title="Documento enviado" className="h-72 w-full lg:h-[480px]" />
              ) : (
                <div className="flex h-40 flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
                  <FileText className="h-6 w-6" aria-hidden />
                  Não consegui mostrar o documento aqui.
                </div>
              )}
            </div>
            {p.previewUrl ? (
              <a href={p.previewUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sm text-primary-ink underline-offset-4 hover:underline">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                Abrir o documento em outra aba
              </a>
            ) : null}
          </div>
          <div className="min-w-0 space-y-2">
            <h3 className="text-sm font-semibold text-foreground">Campos lidos</h3>
            {p.result.fields.length === 0 ? <p className="text-sm text-muted-foreground">Nenhum campo foi lido.</p> : body()}
            {p.result.unrecognized.length > 0 ? (
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">{p.result.unrecognized.length} {p.result.unrecognized.length === 1 ? "linha não entendida" : "linhas não entendidas"}</summary>
                <ul className="mt-1 list-inside list-disc break-words">
                  {p.result.unrecognized.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </div>

        {p.replaceWarning ? (
          <p role="alert" className="rounded-md border border-warning/40 bg-warning/15 px-3 py-2 text-sm text-warning-foreground dark:text-warning">
            {p.replaceWarning}
          </p>
        ) : null}
        {p.error ? (
          <p role="alert" className="text-sm text-destructive">
            {p.error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t pt-3">
          <span className="mr-auto min-w-0 text-sm text-muted-foreground" aria-live="polite">
            {status.hint}
          </span>
          <Button type="button" variant="outline" disabled={p.busy} onClick={p.onDiscard}>
            Descartar
          </Button>
          <Button type="button" disabled={!status.canConfirm || p.busy} onClick={p.onConfirm}>
            {p.busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {p.confirmLabel}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
