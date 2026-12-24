// Prévia ao vivo do PDF (mesmo modelo de exibição e mesmas cores/medidas do PDF 104 x 225 mm). Atualiza a cada edição.
import { blockColor } from "@/lib/domain/mealShare/brandColor";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { ViewItem, ViewMeal, ViewOption, ViewPlan } from "@/lib/domain/mealShare/view";
import { C } from "@/lib/pdf/mealShare/tokens";
import { Emoji } from "./Emoji";

const W = 393; // 104 mm em px de CSS
const H = 850; // 225 mm em px de CSS
const mono: CSSProperties = { fontFamily: "ui-monospace, 'Geist Mono', monospace" };

export interface PlanPreviewProps {
  view: ViewPlan;
  clinicName: string;
  logoUri: string | null;
  color: string | null;
  /** Muda quando a coluna da prévia aparece (aba Prévia no celular): refaz a medida. */
  active?: unknown;
}

function useScale(active: unknown): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.8);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setScale(Math.min(1, Math.max(0.5, w / W)));
    };
    fit();
    const raf = requestAnimationFrame(fit); // a coluna da prévia pode estar escondida no primeiro cálculo (aba Editar)
    window.addEventListener("resize", fit);
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    ro?.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", fit);
      ro?.disconnect();
    };
  }, [active]);
  return [ref, scale];
}

function Page({ n, total, scale, view, clinicName, logoUri, children, label }: { n: number; total: number; scale: number; view: ViewPlan; clinicName: string; logoUri: string | null; children: ReactNode; label: string }) {
  return (
    <div style={{ width: W * scale, minHeight: H * scale }} className="mx-auto overflow-hidden rounded-md shadow-sm ring-1 ring-black/10" data-testid="preview-page" aria-label={label}>
      <div style={{ width: W, minHeight: H, transform: `scale(${scale})`, transformOrigin: "top left", background: C.bg, color: C.ink, padding: "16px 12px 0", display: "flex", flexDirection: "column", fontFamily: "Geist, Inter, Arial, sans-serif" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 500 }}>
          {logoUri ? <img src={logoUri} alt="" style={{ width: 28, height: 28, borderRadius: 4, background: "#fff", objectFit: "contain" }} /> : null}
          <span style={{ flex: 1 }}>{clinicName}</span>
          <span style={{ ...mono, fontSize: 8.5, letterSpacing: ".1em", color: C.mute }}>PLANO ALIMENTAR</span>
        </div>
        {children}
        <div style={{ marginTop: "auto", padding: "8px 2px 12px", display: "flex", justifyContent: "space-between", fontSize: 9.5, color: C.mute }}>
          <span>{[view.rodape.nome, view.rodape.registro].filter((s) => s.trim()).join(" · ") || "Profissional responsável"}</span>
          <span>
            via <b style={{ ...mono, color: C.ink }}>VERTEXA</b> · <b style={{ ...mono, color: C.ink }}>{n} / {total}</b>
          </span>
        </div>
      </div>
    </div>
  );
}

const card: CSSProperties = { background: C.card, borderRadius: 4 };
const chip: CSSProperties = { ...mono, fontSize: 8.5, letterSpacing: ".08em", color: "#fff", background: C.ink, padding: "3px 6px", borderRadius: 3 };

function Item({ it }: { it: ViewItem }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 0", borderTop: `1px solid ${C.line}` }}>
      <span style={{ fontSize: 15, width: 20, textAlign: "center" }}>{it.emoji ? <Emoji value={it.emoji} /> : null}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: "block", fontSize: 11.5, fontWeight: 500 }}>{it.nome || "Alimento"}</b>
        {it.medida ? <span style={{ fontSize: 9.5, color: C.mute }}>{it.medida}</span> : null}
      </div>
      <div style={{ textAlign: "right", whiteSpace: "nowrap" }}>
        {it.porcao ? <b style={{ display: "block", fontSize: 11.5, fontWeight: 600 }}>{it.porcao}</b> : null}
        {it.kcal ? <span style={{ fontSize: 9.5, color: C.mute }}>{it.kcal}</span> : null}
      </div>
    </div>
  );
}

function Opt({ o }: { o: ViewOption }) {
  return (
    <div style={{ ...card, padding: "10px 12px 6px", marginTop: 3 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
        <span style={chip}>OPÇÃO {o.letra}</span>
        <b style={{ fontSize: 14, fontWeight: 500, flex: 1 }}>{o.nome}</b>
        {o.kcal ? <span style={{ fontSize: 13, fontWeight: 600 }}>{o.kcal}</span> : null}
      </div>
      {o.macros ? <div style={{ ...mono, fontSize: 9.5, color: C.ink2, margin: "5px 0 4px" }}>{o.macros}</div> : <div style={{ height: 5 }} />}
      {o.itens.map((it) => (
        <Item key={it.id} it={it} />
      ))}
      {o.observacao ? <div style={{ fontSize: 10, color: C.obs, padding: "4px 0 2px", fontWeight: 500 }}>{o.observacao}</div> : null}
    </div>
  );
}

function Note({ g }: { g: { id: string; emoji: string; titulo: string; texto: string } }) {
  return (
    <div style={{ ...card, display: "flex", gap: 10, alignItems: "flex-start", padding: "10px 12px", marginTop: 3 }}>
      <span style={{ fontSize: 17 }}>
        <Emoji value={g.emoji} />
      </span>
      <p style={{ margin: 0, fontSize: 10.8, lineHeight: 1.45, color: C.ink2 }}>
        <b style={{ color: C.ink, fontWeight: 600 }}>{/[.?!:]$/.test(g.titulo.trim()) ? g.titulo.trim() : `${g.titulo.trim()}.`}</b> {g.texto}
      </p>
    </div>
  );
}

function Orange({ color, children }: { color: string; children: ReactNode }) {
  return <div style={{ marginTop: 12, background: color, color: "#fff", borderRadius: 8, padding: "14px 16px", display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>{children}</div>;
}

function MealPage({ m, color }: { m: ViewMeal; color: string }) {
  return (
    <>
      <Orange color={color}>
        <div>
          <div style={{ ...mono, fontSize: 9, letterSpacing: ".1em", textTransform: "uppercase" }}>{[m.horario, m.opcoesLabel].filter(Boolean).join(" · ")}</div>
          <h2 style={{ margin: "6px 0 0", fontSize: 26, fontWeight: 300, letterSpacing: "-.03em" }}>
            {m.nome} <Emoji value={m.emoji} />
          </h2>
        </div>
        {m.kcalA ? (
          <div style={{ textAlign: "right" }}>
            <b style={{ display: "block", fontSize: 30, fontWeight: 300, letterSpacing: "-.03em", lineHeight: 1 }}>{m.kcalA}</b>
            <span style={{ fontSize: 9.5 }}>kcal na opção {m.letraA}{m.kcalANota ? ` · ${m.kcalANota}` : ""}</span>
          </div>
        ) : null}
      </Orange>
      {m.opcoes.length > 1 ? <div style={{ fontSize: 11, color: C.mute, margin: "8px 2px 5px" }}>Escolha uma opção. Todas valem a mesma refeição.</div> : <div style={{ height: 8 }} />}
      {m.aviso ? <div style={{ fontSize: 10, color: C.obs, margin: "0 2px 5px", fontWeight: 500 }}>{m.aviso}</div> : null}
      {m.opcoes.map((o) => (
        <Opt key={o.letra} o={o} />
      ))}
      {m.comuns.length > 0 ? (
        <div style={{ ...card, padding: "10px 12px 6px", marginTop: 3 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <span style={chip}>EM TODAS</span>
            <b style={{ fontSize: 14, fontWeight: 500, flex: 1 }}>Em todas as opções</b>
            {m.comunsKcal ? <span style={{ fontSize: 13, fontWeight: 600 }}>{m.comunsKcal}</span> : null}
          </div>
          <div style={{ ...mono, fontSize: 9.5, color: C.ink2, margin: "5px 0 4px" }}>Já somado em cada opção.</div>
          {m.comuns.map((it) => (
            <Item key={it.id} it={it} />
          ))}
        </div>
      ) : null}
      {m.orientacoes.map((g) => (
        <Note key={g.id} g={g} />
      ))}
    </>
  );
}

function Ring({ frac, color, g, label }: { frac: number; color: string; g: string; label: string }) {
  const f = Math.min(Math.max(frac, 0), 0.999);
  const a = 2 * Math.PI * f;
  return (
    <div style={{ ...card, flex: 1, display: "flex", alignItems: "center", gap: 6, padding: 8, color: C.ink }}>
      <svg width={40} height={40} viewBox="0 0 36 36" aria-hidden>
        <circle cx={18} cy={18} r={15} fill="none" stroke={C.line} strokeWidth={4} />
        {f > 0.001 ? <path d={`M 18 3 A 15 15 0 ${f > 0.5 ? 1 : 0} 1 ${(18 + 15 * Math.sin(a)).toFixed(2)} ${(18 - 15 * Math.cos(a)).toFixed(2)}`} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" /> : null}
      </svg>
      <div>
        <b style={{ display: "block", fontSize: 14, fontWeight: 500 }}>{g} g</b>
        <span style={{ fontSize: 9, color: C.mute }}>{label}</span>
      </div>
    </div>
  );
}

function CoverPage({ v, color }: { v: ViewPlan; color: string }) {
  const agua = v.rotina.find((g) => /^[aá]gua/i.test(g.titulo));
  const rows = [...v.refeicoes, ...v.extras];
  const multi = v.refeicoes.some((m) => m.opcoes.length > 1);
  return (
    <>
      <div style={{ marginTop: 12, background: color, color: "#fff", borderRadius: "8px 8px 0 0", padding: "16px 16px 6px" }}>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 300, letterSpacing: "-.03em" }}>{v.saudacao || "Seu plano alimentar"}</h1>
        <p style={{ margin: "6px 0 0", fontSize: 12, lineHeight: 1.45 }}>
          {v.faixa ? `Faixa inicial de ${v.faixa} kcal por dia. ` : ""}
          {multi ? `Siga a ${v.todasA ? "opção A" : "primeira opção"} ou troque por outra da mesma refeição.` : "Siga as refeições nos horários indicados."}
        </p>
      </div>
      <div style={{ background: color, color: "#fff", borderRadius: "0 0 8px 8px", padding: "6px 16px 14px" }}>
        {v.kcalDia ? (
          <div style={{ display: "flex", alignItems: "flex-start", gap: 6 }}>
            <span style={{ ...mono, fontSize: 9, letterSpacing: ".1em", marginTop: 12 }}>KCAL</span>
            <b style={{ fontSize: 56, fontWeight: 300, letterSpacing: "-.05em", lineHeight: 1, whiteSpace: "nowrap" }} data-testid="preview-kcal">
              {v.kcalDia}
            </b>
            <em style={{ fontStyle: "normal", fontSize: 11, marginTop: 14 }}>/ dia com {v.todasA ? "as opções A" : "a 1ª opção de cada refeição"}{v.kcalNota ? ` · ${v.kcalNota}` : ""}</em>
          </div>
        ) : (
          <div style={{ fontSize: 18, fontWeight: 300, margin: "8px 0 4px" }}>Sem valores calculados</div>
        )}
        {v.macros ? (
          <div style={{ display: "flex", gap: 3, marginTop: 3 }}>
            <Ring frac={v.macros.proteina.frac} color={color} g={v.macros.proteina.g} label={`proteína · ${v.macros.proteina.pct}%`} />
            <Ring frac={v.macros.carbo.frac} color={C.ink} g={v.macros.carbo.g} label={`carbo · ${v.macros.carbo.pct}%`} />
            <Ring frac={v.macros.gordura.frac} color={C.mute2} g={v.macros.gordura.g} label={`gordura · ${v.macros.gordura.pct}%`} />
          </div>
        ) : null}
      </div>
      <div style={{ ...mono, fontSize: 9, letterSpacing: ".1em", color: C.mute, margin: "12px 2px 5px" }}>SEU DIA</div>
      <div style={{ ...card, padding: "2px 12px" }}>
        {rows.map((m, i) => (
          <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: i === 0 ? 0 : `1px solid ${C.line}` }}>
            <span style={{ fontSize: 19, width: 26, textAlign: "center" }}>
              <Emoji value={m.emoji} />
            </span>
            <div style={{ flex: 1 }}>
              <b style={{ display: "block", fontSize: 13, fontWeight: 500 }}>{m.nome}</b>
              <span style={{ fontSize: 10, color: C.mute }}>{m.extra ? [m.horario, "livre"].filter(Boolean).join(" · ") : [m.horario, m.opcoesLabel].filter(Boolean).join(" · ")}</span>
            </div>
            <div style={{ textAlign: "right" }}>
              {m.kcalA ? <b style={{ display: "block", fontSize: 12.5, fontWeight: 500 }}>{m.kcalA} kcal{m.kcalANota ? ` (${m.kcalANota})` : ""}</b> : null}
              {m.proteinaA ? <span style={{ fontSize: 10, color: C.mute }}>{m.proteinaA} g proteína</span> : null}
            </div>
          </div>
        ))}
      </div>
      {agua ? <Note g={agua} /> : null}
    </>
  );
}

function RoutinePage({ v, color }: { v: ViewPlan; color: string }) {
  const agua = v.rotina.find((g) => /^[aá]gua/i.test(g.titulo));
  return (
    <>
      <Orange color={color}>
        <div>
          <div style={{ ...mono, fontSize: 9, letterSpacing: ".1em" }}>TODOS OS DIAS</div>
          <h2 style={{ margin: "6px 0 0", fontSize: 26, fontWeight: 300, letterSpacing: "-.03em" }}>
            Na sua rotina <Emoji value="🌿" />
          </h2>
        </div>
      </Orange>
      <div style={{ height: 8 }} />
      {v.extras.map((m) => (
        <div key={m.id} style={{ ...card, padding: "10px 12px 8px", marginTop: 3 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
            <span style={chip}>EXTRA</span>
            <b style={{ fontSize: 14, fontWeight: 500, flex: 1 }}>
              <Emoji value={m.emoji} /> {m.nome}
            </b>
            {m.kcalA ? <span style={{ fontSize: 13, fontWeight: 600 }}>{m.kcalA} kcal{m.kcalANota ? ` (${m.kcalANota})` : ""}</span> : null}
          </div>
          {m.opcoes
            .flatMap((o) => o.itens)
            .map((it) => (
              <Item key={it.id} it={it} />
            ))}
        </div>
      ))}
      {v.rotina
        .filter((g) => g !== agua || v.refeicoes.length === 0)
        .map((g) => (
          <Note key={g.id} g={g} />
        ))}
      <div style={{ fontSize: 9.5, color: C.mute, margin: "10px 2px 0", lineHeight: 1.4 }}>{v.fonte}</div>
    </>
  );
}

export function PlanPreview({ view, clinicName, logoUri, color, active }: PlanPreviewProps) {
  const [ref, scale] = useScale(active);
  const c = blockColor(color);
  const total = view.refeicoes.length + 2;
  const common = { scale, view, clinicName, logoUri, total };
  return (
    <div ref={ref} className="space-y-4" aria-label="Prévia do PDF" data-testid="plan-preview">
      <Page {...common} n={1} label="Prévia: capa">
        <CoverPage v={view} color={c} />
      </Page>
      {view.refeicoes.map((m, i) => (
        <Page key={m.id} {...common} n={i + 2} label={`Prévia: ${m.nome}`}>
          <MealPage m={m} color={c} />
        </Page>
      ))}
      <Page {...common} n={total} label="Prévia: Na sua rotina">
        <RoutinePage v={view} color={c} />
      </Page>
      <p className="text-center text-xs text-muted-foreground">Prévia aproximada: se uma opção não couber na página, o PDF a passa inteira para a próxima.</p>
    </div>
  );
}
