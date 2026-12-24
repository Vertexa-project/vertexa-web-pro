// Saída das mensagens e resposta pelo link do e-mail (Quadro #3428, C20). Rota /avisos/:token, SEM login: só as RPCs followup_public*.
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { BrandMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { supabase } from "@/lib/supabase";

interface PublicNotices { available: boolean; clinic_name?: string; stopped?: boolean; question?: { send_id: string } | null }

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
const ANSWERS = [["bem", "Bem"], ["mais_ou_menos", "Mais ou menos"], ["com_dificuldade", "Com dificuldade"]] as const;

export function PublicNoticesPage() {
  const { token = "" } = useParams();
  const qc = useQueryClient();
  const key = ["publicNotices", token];
  const q = useQuery({ queryKey: key, queryFn: () => rpc<PublicNotices>("followup_public", { p_token: token }) });
  const refresh = () => void qc.invalidateQueries({ queryKey: key });
  const stop = useMutation({ mutationFn: () => rpc<void>("followup_public_stop", { p_token: token }), onSuccess: refresh });
  const reply = useMutation({ mutationFn: (answer: string) => rpc<void>("followup_public_reply", { p_token: token, p_send: q.data?.question?.send_id, p_answer: answer }), onSuccess: refresh });
  const d = q.data;

  return (
    <div className="min-h-screen bg-muted/30">
      <main className="mx-auto w-full min-w-0 max-w-md space-y-5 px-4 py-8">
        <header className="flex min-w-0 items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <h1 className="min-w-0 break-words text-xl font-bold text-foreground">{d?.clinic_name ?? "Mensagens"}</h1>
        </header>
        <Card>
          <CardContent className="space-y-4 p-5">
            {q.isLoading ? <p role="status">Carregando…</p> : q.isError ? (
              <><p role="alert">Não foi possível abrir. Confira a internet.</p><Button variant="outline" className="h-11 w-full" onClick={() => void q.refetch()}>Tentar de novo</Button></>
            ) : !d?.available ? <p>Este link não vale mais. Fale com a clínica.</p> : (
              <>
                {reply.isSuccess ? <p role="status" className="font-medium">Obrigado pela resposta.{reply.variables === "com_dificuldade" ? " A equipe vai falar com você." : ""}</p> : d.question && !d.stopped ? (
                  <div className="space-y-2">
                    <p className="font-medium">Como está indo o seu plano?</p>
                    {ANSWERS.map(([value, label]) => <Button key={value} variant="outline" className="h-11 w-full" disabled={reply.isPending} onClick={() => reply.mutate(value)}>{label}</Button>)}
                  </div>
                ) : null}
                {d.stopped ? <p role="status">Pronto. Você não vai mais receber estas mensagens. Avisos de consulta marcada continuam.</p> : (
                  <>
                    <p className="text-sm text-muted-foreground">Se preferir não receber mais lembretes e mensagens de acompanhamento, toque abaixo.</p>
                    <Button className="h-11 w-full" disabled={stop.isPending} onClick={() => stop.mutate()}>Parar de receber</Button>
                  </>
                )}
                {stop.isError || reply.isError ? <p role="alert" className="text-sm text-destructive">Não deu certo. Tente de novo.</p> : null}
              </>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
