// Opções por clínica (Quadro #3428): o admin liga ou desliga cada novidade. Nova entrega = novo item em FEATURES.
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useClinicFeatures, useSetClinicFeature } from "@/hooks/useClinicFeatures";
import { STRUCTURED_CLOSING } from "@/lib/domain/closing";
import { AGREEMENTS_CHANNELS } from "../../../supabase/functions/_shared/comms/channels";
import { INTERPRETED_TRANSCRIPTION } from "../../../supabase/functions/_shared/clinical/transcript";

const FEATURES = [
  {
    key: STRUCTURED_CLOSING,
    title: "Fechamento estruturado da consulta",
    text: "Diagnósticos, hipóteses, condutas, exames e prazo de retorno em campos. A consulta só fecha com retorno e exames (ou “Nenhum exame”). Consultas passadas sem desfecho aparecem no Hoje.",
  },
  {
    key: INTERPRETED_TRANSCRIPTION,
    title: "Transcrição que separa quem fala",
    text: "A transcrição separa as vozes para você dizer quem é quem, usa os nomes de remédios e suplementos do paciente, marca o que não foi entendido e sugere itens do fechamento.",
  },
  {
    key: AGREEMENTS_CHANNELS,
    title: "Combinados pelo canal certo",
    text: "Os combinados ficam no app. Quem não usa o app recebe um aviso sem dado clínico pelo WhatsApp da clínica ou por e-mail, quando ligados.",
  },
];

export function ClinicFeaturesCard({ clinicId }: { clinicId: string | null }) {
  const q = useClinicFeatures(clinicId);
  const set = useSetClinicFeature(clinicId);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Novidades da clínica</CardTitle>
        <CardDescription>Ligue quando a equipe estiver pronta. Vale para a clínica toda.</CardDescription>
      </CardHeader>
      <CardContent className="divide-y divide-border pt-0">
        {q.isError ? <p role="alert" className="py-3 text-sm text-destructive">Não foi possível carregar as opções.</p> : null}
        {set.isError ? <p role="alert" className="py-3 text-sm text-destructive">Não foi possível salvar. Tente de novo.</p> : null}
        {FEATURES.map((f) => {
          const on = q.data?.[f.key] === true;
          return (
            <div key={f.key} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-medium text-foreground">{f.title}</p>
                <p className="text-sm text-muted-foreground">{f.text}</p>
              </div>
              <Button type="button" role="switch" aria-checked={on} aria-label={f.title} variant={on ? "default" : "outline"} className="shrink-0" disabled={!q.data || set.isPending}
                onClick={() => set.mutate({ key: f.key, enabled: !on })}>
                {!q.data ? (q.isError ? "Indisponível" : "Carregando…") : on ? "Ligado" : "Desligado"}
              </Button>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
