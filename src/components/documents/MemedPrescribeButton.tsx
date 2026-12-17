// Quadro #2569 — «Prescrever com Memed»: aparece só quando a clínica está com a Memed ligada (fin_settings.doc_provider = 'memed').
// Fluxo: edge function (token + dados do paciente) → script da Memed 1x → setPaciente/setWorkplace → módulo aberto. prescricaoImpressa/Excluida registram no prontuário.
import { useState } from "react";
import { Loader2, Pill } from "lucide-react";

import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDocContext, useDocMutations } from "@/hooks/useClinicalDocs";
import { deleteMemedPrescription, registerMemedPrescription, getMemedSession, saveMemedProfile } from "@/lib/api/memed";
import { MemedApiError, memedErrorMessage, memedProfileErrorMessage, missingInForm } from "@/lib/domain/memed";
import { loadMemed, openMemed, setMemedHandlers } from "@/lib/memed/loader";

const TYPE_LABEL: Record<string, string> = { receita: "Receita registrada", exames: "Pedido de exames registrado", atestado: "Atestado registrado", relatorio: "Documento registrado" };

export function MemedPrescribeButton({ patientId }: { patientId: string; patientName?: string }) {
  const { clinicId, access } = useDocContext();
  const { refresh } = useDocMutations();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "error" | "ok"; text: string } | null>(null);
  const [formMissing, setFormMissing] = useState<string[] | null>(null);
  const [form, setForm] = useState({ cpf: "", birthDate: "", uf: "" });
  const [saving, setSaving] = useState(false);
  if (!clinicId || access.kind !== "clinical" || access.provider !== "memed") return null;
  const why = access.registry_missing ? "Cadastre seu conselho/registro no perfil para prescrever." : !access.can_emit ? "Só profissional com conselho/registro cadastrado prescreve." : undefined;

  async function start() {
    setBusy(true); setNotice(null);
    try {
      const s = await getMemedSession(patientId);
      setMemedHandlers({
        onPrinted: (p) => {
          registerMemedPrescription(patientId, p)
            .then((r) => { setNotice({ tone: "ok", text: `${TYPE_LABEL[r.doc_type] ?? "Documento registrado"} no prontuário${r.pdf ? " (PDF guardado)" : ""}.` }); void refresh(); })
            .catch((e) => setNotice({ tone: "error", text: `A Memed emitiu, mas ${memedErrorMessage(e).replace(/^./, (c) => c.toLowerCase())}` }));
        },
        onDeleted: (id) => {
          deleteMemedPrescription(id)
            .then((r) => { if (r.found) { setNotice({ tone: "ok", text: "Prescrição excluída na Memed: o documento foi marcado como invalidado." }); void refresh(); } })
            .catch((e) => setNotice({ tone: "error", text: memedErrorMessage(e) }));
        },
      });
      await loadMemed({ token: s.token, scriptUrl: s.script_url });
      await openMemed({ patient: s.patient, workplace: s.workplace });
      setFormMissing(null);
    } catch (e) {
      if (e instanceof MemedApiError && e.code === "perfil_incompleto") {
        const f = missingInForm(e.missing);
        setFormMissing(f.length ? f : null);
      }
      setNotice({ tone: "error", text: memedErrorMessage(e) });
    } finally { setBusy(false); }
  }

  async function saveProfile() {
    setSaving(true); setNotice(null);
    try { await saveMemedProfile(form); setFormMissing(null); await start(); }
    catch (e) { setNotice({ tone: "error", text: memedProfileErrorMessage(e) }); }
    finally { setSaving(false); }
  }

  return (
    <div className="min-w-0 space-y-2">
      <Button type="button" onClick={() => void start()} disabled={busy || !access.can_emit} title={why}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Pill className="h-4 w-4" aria-hidden />} Prescrever com Memed
      </Button>
      {formMissing ? (
        <form className="grid min-w-0 gap-3 rounded-md border p-3 sm:grid-cols-3" aria-label="Seus dados na Memed" onSubmit={(e) => { e.preventDefault(); void saveProfile(); }}>
          <p className="text-sm text-muted-foreground sm:col-span-3">A Memed exige estes dados do prescritor. Preencha uma vez; ficam no seu perfil.</p>
          {formMissing.includes("cpf") ? <Field label="CPF" htmlFor="memed-cpf"><Input id="memed-cpf" inputMode="numeric" maxLength={14} value={form.cpf} onChange={(e) => setForm({ ...form, cpf: e.target.value })} /></Field> : null}
          {formMissing.includes("birth_date") ? <Field label="Data de nascimento" htmlFor="memed-birth"><Input id="memed-birth" type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} /></Field> : null}
          {formMissing.includes("council_uf") ? <Field label="UF do conselho" htmlFor="memed-uf"><Input id="memed-uf" maxLength={2} placeholder="SP" value={form.uf} onChange={(e) => setForm({ ...form, uf: e.target.value.toUpperCase() })} /></Field> : null}
          <div className="sm:col-span-3"><Button type="submit" disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar e continuar</Button></div>
        </form>
      ) : null}
      <p className={`min-h-[1.25rem] text-sm ${notice?.tone === "error" ? "text-destructive" : "text-muted-foreground"}`} role="status" aria-live="polite">{notice?.text ?? ""}</p>
    </div>
  );
}
