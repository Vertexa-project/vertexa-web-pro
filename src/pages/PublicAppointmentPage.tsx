// Consulta pelo link da mensagem (Quadro #3428, C18). Rota /consulta/:token, SEM login: confirmar, remarcar e ver o Pix da clínica.
import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, Check, Copy, Loader2, Video } from "lucide-react";

import { BrandMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { appointmentWhen, confirmByLink, getAppointmentByLink, getLinkSlots, linkErrorText, requestRescheduleByLink, rescheduleByLink, type PublicAppointment } from "@/lib/api/publicAppointment";
import { brtDayPlus, dayLabel, dayShort, groupSlotsByDay, PUBLIC_WINDOW_DAYS, slotTime } from "@/lib/domain/publicBooking";

const brl = (cents: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);

function Shell({ clinicName, children }: { clinicName?: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-muted/30">
      <div className="mx-auto w-full min-w-0 max-w-xl space-y-5 px-4 py-6 sm:py-10">
        <header className="flex min-w-0 items-center gap-3">
          <BrandMark className="h-10 w-10" />
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Sua consulta</p>
            <h1 className="break-words text-xl font-bold leading-tight text-foreground">{clinicName ?? "Consulta"}</h1>
          </div>
        </header>
        {children}
      </div>
    </div>
  );
}

function Pix({ payment }: { payment: NonNullable<PublicAppointment["payment"]> }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  async function copy() {
    try { await navigator.clipboard.writeText(payment.pix_key); setCopied("ok"); } catch { setCopied("fail"); }
  }
  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <h2 className="text-base font-semibold text-foreground">Pagamento por Pix</h2>
        <p className="text-2xl font-bold text-foreground">{brl(payment.amount_cents)}</p>
        <div className="min-w-0 rounded-md bg-muted/50 px-3 py-2">
          <p className="text-xs text-muted-foreground">Chave Pix{payment.pix_holder ? ` de ${payment.pix_holder}` : ""}</p>
          <p className="select-all break-all text-sm font-medium text-foreground">{payment.pix_key}</p>
        </div>
        <Button type="button" variant="outline" className="w-full" onClick={() => void copy()}>{copied === "ok" ? <Check aria-hidden /> : <Copy aria-hidden />}{copied === "ok" ? "Chave copiada" : "Copiar chave Pix"}</Button>
        {copied === "fail" ? <p role="alert" className="text-sm text-destructive">Não deu para copiar. Toque na chave e copie.</p> : null}
        <p className="text-sm text-muted-foreground">No app do seu banco, cole a chave, digite o valor e confira o nome antes de pagar. A clínica confirma o pagamento.</p>
      </CardContent>
    </Card>
  );
}

function Reschedule({ token, windowDays, onDone, onCancel }: { token: string; windowDays: number; onDone: (confirmed: boolean) => Promise<void>; onCancel: () => void }) {
  const [win, setWin] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const from = brtDayPlus(win * (PUBLIC_WINDOW_DAYS + 1));
  const to = brtDayPlus(win * (PUBLIC_WINDOW_DAYS + 1) + PUBLIC_WINDOW_DAYS);
  const slots = useQuery({ queryKey: ["publicAppointment", token, "slots", from, to], queryFn: () => getLinkSlots(token, from, to), staleTime: 15_000 });
  const days = useMemo(() => groupSlotsByDay(slots.data ?? []), [slots.data]);
  const picked = days.find((d) => d.day === day) ?? null;
  const move = useMutation({
    mutationFn: (startsAt: string) => rescheduleByLink(token, startsAt),
    onSuccess: (r) => onDone(r.confirmed),
    onError: () => { setSlot(null); void slots.refetch(); },
  });
  const go = (n: number) => { setWin(n); setDay(null); setSlot(null); };
  return (
    <section aria-label="Escolher novo horário" className="min-w-0 space-y-3 border-t pt-4">
      <h2 className="text-base font-semibold text-foreground">Escolha o novo horário</h2>
      {slots.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Buscando horários livres…</p>
        : slots.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível buscar os horários. <button type="button" className="underline" onClick={() => void slots.refetch()}>Tentar de novo</button></p>
        : days.length === 0 ? <p className="text-sm text-muted-foreground">Sem horários livres nestas datas.</p>
        : (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Dias com horário livre">
              {days.map((d) => <Button key={d.day} type="button" size="sm" variant={day === d.day ? "default" : "outline"} aria-pressed={day === d.day} aria-label={dayLabel(d.day)} onClick={() => { setDay(d.day); setSlot(null); }}>{dayShort(d.day)}</Button>)}
            </div>
            {picked ? (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label={`Horários de ${dayLabel(picked.day)}`}>
                {picked.slots.map((s) => <Button key={s.starts_at} type="button" size="sm" variant={slot === s.starts_at ? "default" : "outline"} aria-pressed={slot === s.starts_at} onClick={() => { move.reset(); setSlot(s.starts_at); }}>{slotTime(s.starts_at)}</Button>)}
              </div>
            ) : <p className="text-sm text-muted-foreground">Toque em um dia para ver os horários.</p>}
            <p className="text-xs text-muted-foreground">Horários de Brasília.</p>
          </>
        )}
      <div className="flex flex-wrap gap-2">
        {win > 0 ? <Button type="button" size="sm" variant="ghost" onClick={() => go(win - 1)}>← Datas anteriores</Button> : null}
        {(win + 1) * (PUBLIC_WINDOW_DAYS + 1) < windowDays ? <Button type="button" size="sm" variant="ghost" onClick={() => go(win + 1)}>Datas seguintes →</Button> : null}
      </div>
      {move.isError ? <p role="alert" className="text-sm text-destructive">{linkErrorText(move.error)}</p> : null}
      {slot ? <Button type="button" className="h-auto min-h-10 w-full whitespace-normal" disabled={move.isPending} onClick={() => move.mutate(slot)}>{move.isPending ? "Remarcando…" : `Remarcar para ${appointmentWhen(slot)}`}</Button> : null}
      <Button type="button" variant="ghost" className="w-full" disabled={move.isPending} onClick={onCancel}>Manter o horário atual</Button>
    </section>
  );
}

export function PublicAppointmentPage() {
  const { token = "" } = useParams();
  const qc = useQueryClient();
  const key = ["publicAppointment", token];
  const page = useQuery({ queryKey: key, queryFn: () => getAppointmentByLink(token), retry: 1, staleTime: 15_000 });
  const [moving, setMoving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  // O aviso só aparece com os dados novos na tela, nunca ao lado do horário antigo.
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const confirm = useMutation({ mutationFn: () => confirmByLink(token), onSuccess: async () => { await refresh(); setNotice("Presença confirmada. Até lá!"); }, onError: () => void refresh() });
  const request = useMutation({ mutationFn: () => requestRescheduleByLink(token), onSuccess: () => { setNotice(null); void refresh(); }, onError: () => void refresh() });
  const a = page.data;
  useEffect(() => { document.title = a?.clinic_name ? `Sua consulta · ${a.clinic_name}` : "Sua consulta"; }, [a?.clinic_name]);

  if (page.isLoading) return <Shell><Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground" role="status"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Carregando…</CardContent></Card></Shell>;
  if (page.isError && !a) return <Shell><Card><CardContent className="space-y-3 p-6 text-sm"><p role="alert" className="text-destructive">Não foi possível abrir sua consulta agora.</p><Button variant="outline" onClick={() => void page.refetch()}>Tentar de novo</Button></CardContent></Card></Shell>;
  if (!a?.available || !a.starts_at) return <Shell><Card><CardContent className="p-6 text-sm text-muted-foreground">Este link não vale mais. Fale com a clínica.</CardContent></Card></Shell>;

  const error = confirm.error ?? request.error;
  return (
    <Shell clinicName={a.clinic_name}>
      <Card>
        <CardContent className="space-y-4 p-5">
          {a.state === "cancelada" ? <p className="text-sm font-medium text-destructive">Esta consulta foi cancelada. Para marcar outra, fale com a clínica.</p> : null}
          {a.state === "passada" ? <p className="text-sm font-medium text-muted-foreground">O horário desta consulta já passou.</p> : null}
          <dl className="space-y-3 text-sm">
            <div><dt className="text-xs text-muted-foreground">Quando</dt><dd className="text-lg font-semibold text-foreground first-letter:uppercase">{appointmentWhen(a.starts_at, a.timezone)}</dd></div>
            {a.professional_name ? <div><dt className="text-xs text-muted-foreground">Com</dt><dd className="break-words font-medium text-foreground">{a.professional_name}</dd></div> : null}
            {a.unit_name ? <div><dt className="text-xs text-muted-foreground">Local</dt><dd className="break-words font-medium text-foreground">{a.unit_name}{a.unit_address ? ` · ${a.unit_address}` : ""}</dd></div> : null}
          </dl>
          {a.state === "aberta" && a.confirmed ? <p className="flex items-center gap-2 text-sm font-medium text-foreground"><CalendarCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden />Você já confirmou presença.</p> : null}
          {notice ? <p role="status" className="rounded-md bg-muted/50 px-3 py-2 text-sm text-foreground">{notice}</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{linkErrorText(error)}</p> : null}
          {!moving ? (
            <div className="space-y-2">
              {a.can_confirm ? <Button type="button" className="w-full" disabled={confirm.isPending} onClick={() => confirm.mutate()}>{confirm.isPending ? "Confirmando…" : "Confirmar presença"}</Button> : null}
              {a.can_reschedule ? <Button type="button" variant="outline" className="w-full" onClick={() => { setNotice(null); setMoving(true); }}>Remarcar</Button> : null}
              {a.requested ? <p className="text-sm text-muted-foreground">Você pediu para remarcar. A clínica vai entrar em contato. Até lá, este horário continua seu.</p>
                : a.can_request ? <Button type="button" variant="outline" className="w-full" disabled={request.isPending} onClick={() => request.mutate()}>{request.isPending ? "Enviando…" : "Pedir para remarcar"}</Button> : null}
              {a.video_url ? <Button asChild variant="outline" className="w-full"><a href={a.video_url} target="_blank" rel="noopener noreferrer"><Video aria-hidden />Abrir a sala de vídeo</a></Button> : null}
            </div>
          ) : (
            <Reschedule token={token} windowDays={a.max_window_days ?? 60} onCancel={() => setMoving(false)}
              onDone={async (ok) => { await refresh(); setMoving(false); setNotice(ok ? "Consulta remarcada." : "Consulta remarcada. A clínica vai confirmar o novo horário."); }} />
          )}
        </CardContent>
      </Card>
      {a.payment ? <Pix payment={a.payment} /> : null}
    </Shell>
  );
}
