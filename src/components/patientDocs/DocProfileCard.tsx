// «Seus dados nos documentos»: registro profissional, endereço e telefone que saem no cabeçalho dos documentos ao paciente.
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";

import { Field } from "@/components/fin/FinUi";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { usePdocProfile, useSavePdocProfile } from "@/hooks/usePatientDocs";
import { pdocErrorMessage } from "@/lib/domain/patientDocs";

export function DocProfileCard() {
  const q = usePdocProfile();
  const save = useSavePdocProfile();
  const [registry, setRegistry] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (q.data) { setRegistry(q.data.registry_number ?? ""); setAddress(q.data.address ?? ""); setPhone(q.data.phone ?? ""); }
  }, [q.data]);

  // quem não tem cadastro de profissional (ex.: só administra) não tem cabeçalho para preencher
  if (q.isError) return null;
  async function submit() {
    setNotice(null);
    try { await save.mutateAsync({ registry, address, phone }); setNotice({ kind: "ok", text: "Dados salvos. Os próximos documentos já saem com eles." }); }
    catch (e) { setNotice({ kind: "error", text: pdocErrorMessage(e) }); }
  }
  return (
    <Card aria-label="Seus dados nos documentos">
      <CardContent className="space-y-3 p-4">
        <div>
          <h2 className="text-lg font-semibold">Seus dados nos documentos</h2>
          <p className="text-sm text-muted-foreground">Saem no cabeçalho e na assinatura. Sem o registro (CRM etc.) não é possível emitir documentos.</p>
        </div>
        {q.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando…</p> : (
          <form className="grid min-w-0 gap-3 sm:grid-cols-2" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <Field label="Registro profissional" htmlFor="dp-registry" hint="Ex.: CRM-SP 123456"><Input id="dp-registry" value={registry} maxLength={40} onChange={(e) => setRegistry(e.target.value)} /></Field>
            <Field label="Telefone" htmlFor="dp-phone"><Input id="dp-phone" type="tel" inputMode="tel" value={phone} maxLength={30} placeholder="(17) 3000-0000" onChange={(e) => setPhone(e.target.value)} /></Field>
            <Field label="Endereço do consultório" htmlFor="dp-address" className="sm:col-span-2"><Input id="dp-address" value={address} maxLength={240} placeholder="Rua, número, sala — cidade/UF" onChange={(e) => setAddress(e.target.value)} /></Field>
            <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
              <Button type="submit" disabled={save.isPending}>{save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Salvar dados</Button>
              {notice ? <p role={notice.kind === "error" ? "alert" : "status"} className={`text-sm ${notice.kind === "error" ? "text-destructive" : "text-success"}`}>{notice.text}</p> : null}
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
