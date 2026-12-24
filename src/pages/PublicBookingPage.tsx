// Página pública de agendamento para paciente novo (Quadro #2570 · E3). Rota /agendar/:slug, SEM login: o link vai no Instagram, no Google e no site da clínica.
// Local → serviço → dia e horário livre → dados → confirmação. A autoridade (horário livre, limite, ligação ao paciente) é do servidor.
import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CalendarCheck, Loader2, MapPin, Video } from "lucide-react";

import { BrandMark } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { usePublicBook, usePublicPage, usePublicSlots } from "@/hooks/usePublicBooking";
import {
  birthToISO, brtDayPlus, dayLabel, dayShort, groupSlotsByDay, maskBirth, maskPhone, newIdemKey, PUBLIC_WINDOW_DAYS, publicBookingErrorText, slotTime, validateRequester, whenLabel,
  type PublicBooking, type PublicPage, type PublicSlot, type RequesterErrors,
} from "@/lib/domain/publicBooking";
import { clinicLogoUrl } from "@/lib/api/clinicBrand";
import { brandVars } from "@/lib/promo/promo";
import { cn } from "@/lib/utils";

const choice = (on: boolean) => cn("flex w-full min-w-0 items-start gap-3 rounded-lg border p-3 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", on ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50");

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section className="min-w-0 space-y-3" aria-labelledby={`step-${n}`}>
      <h2 id={`step-${n}`} className="flex items-center gap-2 text-base font-semibold text-foreground">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground" aria-hidden>{n}</span>{title}
      </h2>
      {children}
    </section>
  );
}

const PRO_TYPE: Record<string, string> = { doctor: "Médico(a)", nutritionist: "Nutricionista", trainer: "Educador(a) físico(a)", physio: "Fisioterapeuta", physiotherapist: "Fisioterapeuta", psychologist: "Psicólogo(a)" };

/** Marca da clínica: logo (ou nome) no topo e a cor dela nos botões. */
function Shell({ info, children }: { info?: PublicPage; children: React.ReactNode }) {
  const clinicName = info?.clinic?.name;
  const logo = clinicLogoUrl(info?.clinic?.logo_path);
  const pros = info?.professionals ?? [];
  return (
    <div className="min-h-screen bg-muted/30" style={brandVars(info?.clinic?.color)}>
      <div className="mx-auto w-full min-w-0 max-w-xl space-y-5 px-4 py-6 sm:py-10">
        <header className="flex min-w-0 items-center gap-3">
          {logo ? <img src={logo} alt="" className="h-12 w-auto max-w-[9rem] shrink-0 object-contain" /> : clinicName ? null : <BrandMark className="h-10 w-10" />}
          <div className="min-w-0">
            <p className="text-xs text-muted-foreground">Agendamento online</p>
            <h1 className="break-words text-xl font-bold leading-tight text-foreground">{clinicName ?? "Agendar consulta"}</h1>
          </div>
        </header>
        {pros.length ? (
          <ul aria-label="Quem atende" className="space-y-1 text-sm">
            {pros.map((p, i) => <li key={i} className="break-words text-muted-foreground"><span className="font-medium text-foreground">{p.name}</span>{[PRO_TYPE[p.type], p.registry].filter(Boolean).map((x) => ` · ${x}`).join("")}</li>)}
          </ul>
        ) : null}
        {children}
        {info?.review_url ? <p className="text-center text-sm"><a href={info.review_url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center underline underline-offset-2">Já é paciente? Avalie a clínica</a></p> : null}
        <p className="pt-2 text-center text-xs text-muted-foreground">Agendamento por Vertexa</p>
      </div>
    </div>
  );
}

function Confirmation({ booking, info }: { booking: PublicBooking; info: PublicPage }) {
  return (
    <Shell info={info}>
      <Card>
        <CardContent className="space-y-4 p-5" role="status">
          <div className="flex items-center gap-3">
            <CalendarCheck className="h-8 w-8 shrink-0 text-primary" aria-hidden />
            <h2 className="text-lg font-semibold text-foreground">Pedido de consulta registrado</h2>
          </div>
          <dl className="space-y-2 text-sm">
            <div><dt className="text-xs text-muted-foreground">Quando</dt><dd className="font-medium text-foreground">{whenLabel(booking.starts_at)} <span className="font-normal text-muted-foreground">(horário de Brasília)</span></dd></div>
            {booking.service_name ? <div><dt className="text-xs text-muted-foreground">Serviço</dt><dd className="font-medium text-foreground">{booking.service_name}</dd></div> : null}
            {booking.unit_name ? <div><dt className="text-xs text-muted-foreground">Local</dt><dd className="break-words font-medium text-foreground">{booking.unit_name}{booking.is_telemedicine ? " (online)" : ""}{booking.unit_address ? ` · ${booking.unit_address}` : ""}</dd></div> : null}
          </dl>
          <p className="text-sm text-muted-foreground">A clínica já reservou este horário para você e vai entrar em contato pelo celular ou e-mail informado para confirmar.</p>
        </CardContent>
      </Card>
    </Shell>
  );
}

export function PublicBookingPage() {
  const { slug = "" } = useParams();
  const page = usePublicPage(slug);
  const info = page.data;
  const book = usePublicBook();
  const [unitId, setUnitId] = useState<string | null>(null);
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [win, setWin] = useState(0);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<PublicSlot | null>(null);
  const [form, setForm] = useState({ name: "", phone: "", email: "", birth: "", accept: false });
  const [website, setWebsite] = useState("");   // honeypot: pessoa não vê nem preenche
  const [errors, setErrors] = useState<RequesterErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<PublicBooking | null>(null);
  const keyRef = useRef(newIdemKey());

  const units = useMemo(() => info?.units ?? [], [info]);
  const services = useMemo(() => info?.services ?? [], [info]);
  useEffect(() => { if (units.length === 1) setUnitId(units[0].id); }, [units]);
  useEffect(() => { if (services.length === 1) setServiceId(services[0].id); }, [services]);
  useEffect(() => { if (info?.clinic?.name) document.title = `Agendar consulta · ${info.clinic.name}`; }, [info]);

  const from = brtDayPlus(win * (PUBLIC_WINDOW_DAYS + 1));
  const to = brtDayPlus(win * (PUBLIC_WINDOW_DAYS + 1) + PUBLIC_WINDOW_DAYS);
  const slotsQ = usePublicSlots(slug, serviceId, unitId, from, to);
  const days = useMemo(() => groupSlotsByDay(slotsQ.data ?? []), [slotsQ.data]);
  const unit = units.find((u) => u.id === unitId) ?? null;
  const notice = unit?.notice ?? info?.notice ?? null;
  const hasMore = (win + 1) * (PUBLIC_WINDOW_DAYS + 1) < (info?.rules?.max_window_days ?? 60);
  const picked = days.find((d) => d.day === day) ?? null;

  function resetFrom(step: "unit" | "service") {
    setDay(null); setSlot(null); setWin(0);
    if (step === "unit") setServiceId(services.length === 1 ? services[0].id : serviceId);
  }

  if (page.isLoading) return <Shell><Card><CardContent className="flex items-center gap-3 p-6 text-sm text-muted-foreground" role="status"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />Carregando…</CardContent></Card></Shell>;
  if (page.isError) return <Shell><Card><CardContent className="space-y-3 p-6 text-sm"><p role="alert" className="text-destructive">Não foi possível carregar a página agora.</p><Button variant="outline" onClick={() => void page.refetch()}>Tentar novamente</Button></CardContent></Card></Shell>;
  if (!info?.available) return <Shell><Card><CardContent className="p-6 text-sm text-muted-foreground">O agendamento online não está disponível neste endereço. Confira o link com a clínica.</CardContent></Card></Shell>;
  if (done) return <Confirmation booking={done} info={info} />;
  if (units.length === 0 || services.length === 0) return <Shell info={info}><Card><CardContent className="p-6 text-sm text-muted-foreground">Não há horários para marcar online agora. Entre em contato diretamente com a clínica.</CardContent></Card></Shell>;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!unitId || !serviceId || !slot) return;
    const errs = validateRequester(form, Boolean(notice));
    setErrors(errs); setFormError(null);
    if (Object.keys(errs).length > 0) return;
    book.mutate(
      { slug, serviceId, unitId, startsAt: slot.starts_at, name: form.name, phone: form.phone, email: form.email, birthISO: birthToISO(form.birth) as string, acceptNotice: form.accept, key: keyRef.current, website },
      {
        onSuccess: (r) => { keyRef.current = newIdemKey(); setDone(r); },
        onError: (err) => {
          setFormError(publicBookingErrorText(err));
          if (String((err as { message?: string })?.message ?? "").includes("SLOT_UNAVAILABLE")) { setSlot(null); void slotsQ.refetch(); }
        },
      },
    );
  }
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  // a numeração segue só os passos que aparecem
  const first = units.length > 1 ? 1 : 0, second = first + (services.length > 1 ? 1 : 0);

  return (
    <Shell info={info}>
      <Card>
        <CardContent className="space-y-6 p-4 sm:p-5">
          {units.length > 1 ? (
            <Step n={1} title="Onde você quer ser atendido?">
              <div className="space-y-2" role="radiogroup" aria-label="Local de atendimento">
                {units.map((u) => (
                  <button key={u.id} type="button" role="radio" aria-checked={unitId === u.id} className={choice(unitId === u.id)} onClick={() => { setUnitId(u.id); resetFrom("unit"); }}>
                    {u.is_telemedicine ? <Video className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                    <span className="min-w-0"><span className="block break-words font-medium text-foreground">{u.name}{u.is_telemedicine ? " (online)" : ""}</span>{u.address ? <span className="block break-words text-xs text-muted-foreground">{u.address}</span> : null}</span>
                  </button>
                ))}
              </div>
            </Step>
          ) : null}

          {unitId && services.length > 1 ? (
            <Step n={first + 1} title="Qual serviço?">
              <div className="space-y-2" role="radiogroup" aria-label="Serviço">
                {services.map((s) => (
                  <button key={s.id} type="button" role="radio" aria-checked={serviceId === s.id} className={choice(serviceId === s.id)} onClick={() => { setServiceId(s.id); resetFrom("service"); }}>
                    <span className="min-w-0"><span className="block break-words font-medium text-foreground">{s.name}</span><span className="block text-xs text-muted-foreground">{s.duration_min} minutos</span></span>
                  </button>
                ))}
              </div>
            </Step>
          ) : null}

          {unitId && serviceId ? (
            <Step n={second + 1} title="Escolha o dia e o horário">
              {slotsQ.isLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Buscando horários livres…</p>
                : slotsQ.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível buscar os horários. <button type="button" className="underline" onClick={() => void slotsQ.refetch()}>Tentar de novo</button></p>
                : days.length === 0 ? <p className="text-sm text-muted-foreground">Sem horários livres nestas datas.</p>
                : (
                  <>
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Dias com horário livre">
                      {days.map((d) => (
                        <Button key={d.day} type="button" size="sm" variant={day === d.day ? "default" : "outline"} aria-pressed={day === d.day} className="min-w-0" aria-label={dayLabel(d.day)} onClick={() => { setDay(d.day); setSlot(null); }}>{dayShort(d.day)}</Button>
                      ))}
                    </div>
                    {picked ? (
                      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-label={`Horários de ${dayLabel(picked.day)}`}>
                        {picked.slots.map((s) => (
                          <Button key={s.starts_at} type="button" size="sm" variant={slot?.starts_at === s.starts_at ? "default" : "outline"} aria-pressed={slot?.starts_at === s.starts_at} onClick={() => { setSlot(s); setFormError(null); }}>{slotTime(s.starts_at)}</Button>
                        ))}
                      </div>
                    ) : <p className="text-xs text-muted-foreground">Toque em um dia para ver os horários.</p>}
                    <p className="text-xs text-muted-foreground">Horários de Brasília.</p>
                  </>
                )}
              <div className="flex flex-wrap gap-2">
                {win > 0 ? <Button type="button" size="sm" variant="ghost" onClick={() => { setWin(win - 1); setDay(null); setSlot(null); }}>← Datas anteriores</Button> : null}
                {hasMore ? <Button type="button" size="sm" variant="ghost" onClick={() => { setWin(win + 1); setDay(null); setSlot(null); }}>Datas seguintes →</Button> : null}
              </div>
            </Step>
          ) : null}

          {formError ? <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm font-medium text-destructive">{formError}</p> : null}

          {slot ? (
            <form onSubmit={submit} noValidate className="space-y-4">
              <Step n={second + 2} title="Seus dados">
                <p className="rounded-md bg-muted/50 px-3 py-2 text-sm text-foreground">{whenLabel(slot.starts_at)}{unit ? ` · ${unit.name}` : ""}</p>
                <div className="space-y-1.5"><Label htmlFor="pb-name">Nome completo</Label><Input id="pb-name" autoComplete="name" value={form.name} maxLength={120} aria-invalid={Boolean(errors.name)} onChange={(e) => set("name", e.target.value)} />{errors.name ? <p role="alert" className="text-xs font-medium text-destructive">{errors.name}</p> : null}</div>
                <div className="space-y-1.5"><Label htmlFor="pb-phone">Celular (com DDD)</Label><Input id="pb-phone" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="(11) 91234-5678" value={form.phone} aria-invalid={Boolean(errors.phone)} onChange={(e) => set("phone", maskPhone(e.target.value))} />{errors.phone ? <p role="alert" className="text-xs font-medium text-destructive">{errors.phone}</p> : null}</div>
                <div className="space-y-1.5"><Label htmlFor="pb-email">E-mail</Label><Input id="pb-email" type="email" inputMode="email" autoComplete="email" value={form.email} maxLength={120} aria-invalid={Boolean(errors.email)} onChange={(e) => set("email", e.target.value)} />{errors.email ? <p role="alert" className="text-xs font-medium text-destructive">{errors.email}</p> : null}</div>
                <div className="space-y-1.5"><Label htmlFor="pb-birth">Data de nascimento</Label><Input id="pb-birth" inputMode="numeric" autoComplete="bday" placeholder="dd/mm/aaaa" value={form.birth} aria-invalid={Boolean(errors.birth)} onChange={(e) => set("birth", maskBirth(e.target.value))} />{errors.birth ? <p role="alert" className="text-xs font-medium text-destructive">{errors.birth}</p> : null}</div>
                {/* Campo-armadilha: escondido de quem usa a página; só robô preenche. */}
                <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden"><label htmlFor="pb-website">Não preencha este campo</label><input id="pb-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} /></div>
                {notice ? (
                  <div className="space-y-2 rounded-md border p-3">
                    <p className="text-xs font-semibold text-foreground">Orientações importantes</p>
                    <p className="whitespace-pre-line break-words text-sm text-muted-foreground">{notice}</p>
                    <label className="flex items-start gap-2 text-sm text-foreground"><input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-primary" checked={form.accept} onChange={(e) => set("accept", e.target.checked)} />Li e aceito as orientações</label>
                    {errors.accept ? <p role="alert" className="text-xs font-medium text-destructive">{errors.accept}</p> : null}
                  </div>
                ) : null}
                <Button type="submit" className="w-full" disabled={book.isPending}>{book.isPending ? "Agendando…" : "Pedir este horário"}</Button>
                <p className="text-xs text-muted-foreground">Usamos seus dados só para a clínica confirmar a consulta e cadastrar você como paciente.</p>
              </Step>
            </form>
          ) : null}
        </CardContent>
      </Card>
    </Shell>
  );
}
