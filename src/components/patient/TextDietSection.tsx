// Modo "texto livre" do plano alimentar (Quadro #3428, C07): escreve → confere (a mesma tela da leitura de documento) → ajusta no editor → salva.
import { useState } from "react";
import { Loader2, Type } from "lucide-react";

import { ConferencePanel } from "./docimport/ConferencePanel";
import { useFoodCheck } from "./docimport/useFoodCheck";
import { NutritionPlanEditor } from "./NutritionPlanEditor";
import { emptyMeal, type PlanForm } from "./planEditor/model";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { friendlyDocReadError, readDietText, resolveDocRead } from "@/lib/api/docRead";
import { buildMeals, initConference, type ConferenceState, type DocReadResult } from "@/lib/domain/docImport";
import { todayIsoBR } from "@/lib/domain/stockMoves";
import type { NutritionPlanFull, PatientDetail } from "@/types/db";

interface Session { readId: string; text: string; result: DocReadResult; state: ConferenceState }

/** Refeições conferidas → formulário do editor. As calorias ficam automáticas: a conta é da base. */
export function textPlanForm(result: DocReadResult, state: ConferenceState, existing: NutritionPlanFull | null): PlanForm {
  return {
    title: existing?.title ?? "Plano alimentar",
    notes: existing?.notes ?? "",
    meals: buildMeals(result, state).filter((m) => m.items.length > 0).map((m) => ({
      ...emptyMeal(), time: m.time ?? "", name: m.name ?? "", items: m.items.join("\n"),
      options: (m.options ?? []).map((o) => ({ items: o.items.join("\n"), calories: null })),
    })),
  };
}

interface Props { patient: PatientDetail; existing: NutritionPlanFull | null; onClose: () => void }

export function TextDietSection({ open, ...props }: Props & { open: boolean }) {
  return open ? <TextDietPanel {...props} /> : null;
}

function TextDietPanel({ patient, existing, onClose }: Props) {
  const { data: reviewerName } = useCurrentProfessionalName();
  const [text, setText] = useState("");
  const [session, setSession] = useState<Session | null>(null);
  const [prefill, setPrefill] = useState<PlanForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const foods = useFoodCheck(session?.readId ?? null, session?.result ?? null);
  const state = session && foods ? { ...session.state, foods } : session?.state;

  async function organize() {
    setError(null);
    setBusy(true);
    try {
      const answer = await readDietText(patient.id, text);
      if (answer.result.fields.length === 0) setError(answer.result.notice ?? "Não encontrei refeições no texto.");
      else {
        // texto digitado não tem página: a fonte mostra só o trecho
        const result = { ...answer.result, fields: answer.result.fields.map((f) => ({ ...f, page: null })) };
        setSession({ readId: answer.read_id, text, result, state: { ...initConference(result), typed: true } });
      }
    } catch (e) {
      setError(friendlyDocReadError(e instanceof Error ? e.message : ""));
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    if (session) void resolveDocRead(session.readId, "descartado").catch(() => undefined);
    setSession(null);
    setPrefill(null);
  }

  return (
    <div className="space-y-3 rounded-lg border p-4" data-testid="text-diet">
      {session && state ? (
        <ConferencePanel
          kind="dieta" result={session.result} state={state} onChange={(s) => setSession((cur) => (cur ? { ...cur, state: s } : cur))}
          today={todayIsoBR()} fileName="texto digitado" previewUrl={null} isImage={false} docText={session.text} typed reviewerName={reviewerName}
          busy={false} error={null} replaceWarning={null} confirmLabel="Revisar no editor"
          onConfirm={() => setPrefill(textPlanForm(session.result, state, existing))} onDiscard={discard}
        />
      ) : (
        <>
          <Textarea
            value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} rows={6} aria-label="Plano em texto livre"
            placeholder={"Ex.: Café da manhã às 7h: 2 ovos, 1 fatia de pão integral e 1 banana.\nAlmoço: 100 g de arroz, 1 concha de feijão e 120 g de frango."}
          />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button className="h-10" onClick={() => void organize()} disabled={busy || text.trim().length < 3}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Type className="h-4 w-4" aria-hidden />}
              {busy ? "Organizando…" : "Organizar em refeições"}
            </Button>
            <Button variant="outline" className="h-10" onClick={onClose}>Fechar</Button>
          </div>
        </>
      )}
      <NutritionPlanEditor
        patient={patient} existing={existing} prefill={prefill} open={prefill != null}
        onOpenChange={(o) => { if (!o) setPrefill(null); }}
        onSaved={() => { if (session) void resolveDocRead(session.readId, "confirmado").catch(() => undefined); setSession(null); setText(""); onClose(); }}
      />
    </div>
  );
}
