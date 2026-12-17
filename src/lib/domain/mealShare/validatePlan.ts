// Limpeza e validação do plano compartilhável ANTES de salvar/exportar (Quadro #3181).
// Espelha private.meal_share_plan_valid / meal_share_item_valid (supabase/migrations/20261216120000_c3181_plano_compartilhavel.sql):
// o banco recusa o rascunho inteiro (400, 23514 meal_share_plans_data_chk) por um único card vazio; aqui o card vazio é descartado
// e o que sobra de inválido vira uma frase que o profissional entende ("Preencha o título da orientação 3").
import type { ShareItem, SharePlan } from "./types";

const blank = (s: string | null | undefined) => !(s ?? "").trim();

const itemBlank = (it: ShareItem) => blank(it.nome);
const guidanceBlank = (g: { titulo: string; texto: string }) => blank(g.titulo) && blank(g.texto);

/** Tira orientações totalmente vazias e itens sem nome (opções e "Em todas"); renumera as orientações. Devolve o mesmo objeto se nada mudou. */
export function sanitizePlan(plan: SharePlan): SharePlan {
  let changed = false;
  const keepItems = (list: ShareItem[]): ShareItem[] => {
    const kept = list.filter((it) => !itemBlank(it));
    if (kept.length !== list.length) changed = true;
    return kept.length === list.length ? list : kept;
  };
  const refeicoes = plan.refeicoes.map((m) => {
    const itens_comuns = keepItems(m.itens_comuns);
    const opcoes = m.opcoes.map((o) => {
      const itens = keepItems(o.itens);
      return itens === o.itens ? o : { ...o, itens };
    });
    return itens_comuns === m.itens_comuns && opcoes.every((o, i) => o === m.opcoes[i]) ? m : { ...m, itens_comuns, opcoes };
  });
  const orientKept = plan.orientacoes.filter((g) => !guidanceBlank(g));
  if (orientKept.length !== plan.orientacoes.length) changed = true;
  if (!changed) return plan;
  return { ...plan, refeicoes, orientacoes: orientKept.map((g, i) => (g.ordem === i ? g : { ...g, ordem: i })) };
}

const len = (s: string | null | undefined) => (s ?? "").length;
const trimLen = (s: string | null | undefined) => (s ?? "").trim().length;

function itemProblem(it: ShareItem, where: string): string | null {
  if (trimLen(it.nome) < 1) return `Preencha o nome do alimento em ${where}.`;
  if (trimLen(it.nome) > 120) return `O nome do alimento "${it.nome.slice(0, 30)}…" em ${where} passa de 120 letras.`;
  if (it.quantidade != null && !(Number.isFinite(it.quantidade) && it.quantidade >= 0 && it.quantidade <= 100000)) return `A quantidade de ${it.nome} em ${where} precisa estar entre 0 e 100000.`;
  if (!["g", "ml", "un"].includes(it.unidade)) return `Escolha a unidade de ${it.nome} em ${where}.`;
  if (len(it.medida_caseira) > 120) return `A medida caseira de ${it.nome} em ${where} passa de 120 letras.`;
  return null;
}

/** Primeiro problema que o banco recusaria, em português; nulo = o banco aceita. Rode depois de sanitizePlan. */
export function planProblem(plan: SharePlan): string | null {
  if (plan.refeicoes.length > 15) return "O plano passa de 15 refeições.";
  if (plan.orientacoes.length > 40) return "O plano passa de 40 orientações.";
  if (len(plan.paciente_nome) > 120) return "O nome do paciente passa de 120 letras.";
  if (len(plan.saudacao) > 300) return "A saudação passa de 300 letras.";
  const { faixa_kcal_min: min, faixa_kcal_max: max } = plan;
  for (const v of [min, max]) if (v != null && !(v >= 0 && v <= 20000)) return "A faixa de kcal precisa estar entre 0 e 20000.";
  if (min != null && max != null && min > max) return "A faixa de kcal está invertida: o mínimo é maior que o máximo.";
  if (len(plan.rodape?.profissional_nome) > 120) return "O nome do profissional no rodapé passa de 120 letras.";
  if (len(plan.rodape?.registro) > 60) return "O registro no rodapé passa de 60 letras.";
  for (const [mi, m] of plan.refeicoes.entries()) {
    const label = `refeição ${mi + 1}`;
    if (trimLen(m.nome) < 1) return `Preencha o nome da ${label}.`;
    if (trimLen(m.nome) > 80) return `O nome da refeição "${m.nome.slice(0, 30)}…" passa de 80 letras.`;
    const mn = m.nome.trim();
    if (len(m.horario) > 10) return `O horário de ${mn} passa de 10 letras.`;
    if (len(m.emoji) > 16) return `O emoji de ${mn} é longo demais.`;
    if (len(m.aviso) > 500) return `O aviso de ${mn} passa de 500 letras.`;
    if (m.itens_comuns.length > 40) return `${mn} tem mais de 40 alimentos em "Em todas".`;
    if (m.opcoes.length > 8) return `${mn} tem mais de 8 opções.`;
    for (const it of m.itens_comuns) {
      const p = itemProblem(it, `${mn} (Em todas)`);
      if (p) return p;
    }
    for (const o of m.opcoes) {
      if (!/^[A-H]$/.test(o.letra)) return `A opção de ${mn} está sem letra válida (A a H).`;
      if (len(o.nome) > 80) return `O nome da opção ${o.letra} de ${mn} passa de 80 letras.`;
      if (len(o.observacao) > 400) return `A observação da opção ${o.letra} de ${mn} passa de 400 letras.`;
      if (typeof o.incluida !== "boolean") return `A opção ${o.letra} de ${mn} está sem o campo "incluída".`;
      if (o.itens.length > 40) return `A opção ${o.letra} de ${mn} tem mais de 40 alimentos.`;
      for (const it of o.itens) {
        const p = itemProblem(it, `${mn}, opção ${o.letra}`);
        if (p) return p;
      }
    }
  }
  for (const [gi, g] of plan.orientacoes.entries()) {
    if (trimLen(g.titulo) < 1) return `Preencha o título da orientação ${gi + 1}.`;
    if (trimLen(g.titulo) > 80) return `O título da orientação ${gi + 1} passa de 80 letras.`;
    if (len(g.texto) > 1000) return `O texto da orientação ${gi + 1} passa de 1000 letras.`;
    if (len(g.emoji) > 16) return `O emoji da orientação ${gi + 1} é longo demais.`;
  }
  if (JSON.stringify(plan).length > 200000) return "O plano ficou grande demais para salvar.";
  return null;
}

/** Limpa e valida de uma vez: o plano a gravar/exportar ou o motivo legível. */
export function preparePlan(plan: SharePlan): { ok: true; plan: SharePlan } | { ok: false; plan: SharePlan; reason: string } {
  const clean = sanitizePlan(plan);
  const reason = planProblem(clean);
  return reason ? { ok: false, plan: clean, reason } : { ok: true, plan: clean };
}
