// Montagem e validação do documento do guia de IC (Quadro #3183). Regras do cliente:
//  - dose, medicamento e horário só da prescrição cadastrada; o sistema compara e BLOQUEIA diferença;
//  - campo sem dado fica vazio com confirmar:true e o que falta; nada de inventar;
//  - a IA só preenche causa, líquidos, sal, atividade e vacinas, e só com o que está ESCRITO no prontuário (aterramento no texto);
//  - id_biblioteca e ilustracao_id precisam existir na biblioteca da clínica; textos adaptados são descartados na v1.
import {
  CAMPO_ROTULO,
  GUIA_DOC_VERSAO,
  IA_CAMPOS,
  PLANO_CAMPOS,
  type Biblioteca,
  type CampoValor,
  type GuiaDoc,
  type GuiaFacts,
  type IaSaida,
  type MedItem,
  type PlanoCampo,
  type SecaoDoc,
} from "./types.ts";

const norm = (s: string | null | undefined): string => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export const campoVazio = (falta: string | null): CampoValor => ({ valor: "", confirmar: true, falta, origem: "vazio" });

const fmtBr = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

// ------------------------------------------------------------------ medicamentos (só da prescrição)
export function medLinha(m: MedItem): string {
  return [m.nome, m.dose, m.via, m.frequencia].map((p) => (p ?? "").trim()).filter(Boolean).join(" · ");
}
export const medsTexto = (list: MedItem[]): string => list.map(medLinha).join("\n");
const medKey = (m: MedItem): string => [m.nome, m.dose, m.via, m.frequencia].map(norm).join("|");

/** Diferenças entre a lista do documento e a prescrição cadastrada ([] = iguais). Ordem não importa. */
export function medDiferencas(doc: MedItem[], cadastrado: MedItem[]): string[] {
  const out: string[] = [];
  const pool = new Map<string, number>();
  for (const m of cadastrado) pool.set(medKey(m), (pool.get(medKey(m)) ?? 0) + 1);
  for (const m of doc) {
    const k = medKey(m);
    if ((pool.get(k) ?? 0) > 0) pool.set(k, (pool.get(k) as number) - 1);
    else out.push(`"${medLinha(m)}" não confere com a prescrição cadastrada`);
  }
  const docKeys = new Map<string, number>();
  for (const m of doc) docKeys.set(medKey(m), (docKeys.get(medKey(m)) ?? 0) + 1);
  for (const m of cadastrado) {
    const k = medKey(m);
    if ((docKeys.get(k) ?? 0) > 0) docKeys.set(k, (docKeys.get(k) as number) - 1);
    else out.push(`"${medLinha(m)}" está na prescrição e não está no documento`);
  }
  return out;
}

// ------------------------------------------------------------------ campos preenchidos por código
export function camposDoProntuario(facts: GuiaFacts): Pick<Record<PlanoCampo, CampoValor>, "peso_referencia_kg" | "limite_alerta_peso" | "medicamentos" | "retorno" | "contato_equipe"> {
  const peso: CampoValor = facts.peso
    ? { valor: String(facts.peso.kg).replace(".", ","), confirmar: true, falta: `Última pesagem em ${fmtBr(facts.peso.data)}. Confirme se é o peso sem excesso de líquido.`, origem: "prontuario" }
    : campoVazio("Sem pesagem válida no prontuário.");
  const medicamentos: CampoValor = facts.medicamentos.length > 0
    ? { valor: medsTexto(facts.medicamentos), confirmar: false, falta: null, origem: "prontuario" }
    : campoVazio("Nenhum medicamento cadastrado para este paciente.");
  const retorno: CampoValor = facts.retorno
    ? { valor: `${fmtBr(facts.retorno.data)}${facts.retorno.titulo ? ` · ${facts.retorno.titulo}` : ""}`, confirmar: false, falta: null, origem: "prontuario" }
    : campoVazio("Sem consulta agendada nem marco do cronograma.");
  const contato: CampoValor = facts.contato.telefone
    ? { valor: facts.contato.telefone, confirmar: false, falta: "Informe também o horário de atendimento.", origem: "prontuario" }
    : campoVazio("Telefone ou WhatsApp da clínica não cadastrado.");
  return { peso_referencia_kg: peso, limite_alerta_peso: campoVazio("Definir com o paciente (o guia cita cerca de 2 kg em 3 dias, salvo outro limite)."), medicamentos, retorno, contato_equipe: contato };
}

// ------------------------------------------------------------------ aterramento do que a IA escreveu
const WORD = /[a-z0-9]{5,}/g;
const NUM = /\d+(?:[.,]\d+)?/g;

/** O valor só vale se está escrito no prontuário: todo número dele aparece no texto e ao menos uma palavra de 5+ letras também. */
export function estaNoTexto(valor: string, fonte: string): boolean {
  const f = norm(fonte).replace(/\s+/g, " ");
  const v = norm(valor);
  const nums = v.match(NUM) ?? [];
  const fonteNums = new Set((f.match(NUM) ?? []).map((n) => n.replace(",", ".")));
  for (const n of nums) if (!fonteNums.has(n.replace(",", "."))) return false;
  const words = v.match(WORD) ?? [];
  if (words.length === 0) return nums.length > 0;
  return words.some((w) => f.includes(w.slice(0, Math.max(5, w.length - 2))));
}

export function textoFonte(facts: GuiaFacts): string {
  return facts.texto_clinico.map((t) => t.texto).join("\n");
}

// ------------------------------------------------------------------ documento a partir da saída da IA (ou do modo demonstração)
export interface Montagem {
  doc: GuiaDoc;
  /** O que foi descartado da resposta (para o log e a lista de pendências). */
  descartes: string[];
}

const ORDEM_FIXA_FIM = ["meu_plano_individual", "informacao_acompanhamento"];

export function montarDoc(lib: Biblioteca, facts: GuiaFacts, ia: IaSaida, opts: { profissionalNome: string; profissionalRegistro: string }): Montagem {
  const descartes: string[] = [];
  const known = new Map(lib.secoes.map((s) => [s.id, s]));
  const secoes: SecaoDoc[] = [];
  const seen = new Set<string>();
  const add = (id: string, ilustracao: string | null | undefined, incluir: boolean) => {
    const s = known.get(id);
    if (!s || seen.has(id)) return;
    seen.add(id);
    let il = ilustracao ?? null;
    if (il !== null && !s.ilustracoes_permitidas.includes(il)) {
      descartes.push(`Ilustração "${il}" não existe na biblioteca para a seção "${id}"`);
      il = null;
    }
    secoes.push({ id_biblioteca: id, ilustracao_id: il ?? s.ilustracao_padrao, texto_adaptado: null, incluir });
  };
  for (const s of ia.secoes) {
    if (!known.has(s.id_biblioteca)) descartes.push(`Seção "${s.id_biblioteca}" não existe na biblioteca`);
    else if (s.texto_adaptado) descartes.push(`Texto adaptado da seção "${s.id_biblioteca}" descartado: os textos do guia são os aprovados`);
    add(s.id_biblioteca, s.ilustracao_id, true);
  }
  // O guia sai inteiro, como a cartilha da Dra. (17 páginas, D242): a IA só escolhe as ilustrações; o profissional tira seções no editor se quiser.
  for (const s of lib.secoes) if (s.obrigatoria) add(s.id, s.ilustracao_padrao, true);
  for (const s of lib.secoes) add(s.id, s.ilustracao_padrao, false);

  // ordem: a da biblioteca (a do guia original), capa primeiro, plano individual e contracapa por último
  const libIndex = new Map(lib.secoes.map((s, i) => [s.id, i]));
  const byId = new Map(secoes.map((s) => [s.id_biblioteca, s]));
  const meio = secoes
    .filter((s) => s.id_biblioteca !== "capa" && !ORDEM_FIXA_FIM.includes(s.id_biblioteca))
    .sort((x, y) => (libIndex.get(x.id_biblioteca) ?? 0) - (libIndex.get(y.id_biblioteca) ?? 0));
  const ordered = [byId.get("capa"), ...meio, ...ORDEM_FIXA_FIM.map((id) => byId.get(id))].filter((s): s is SecaoDoc => Boolean(s));

  const code = camposDoProntuario(facts);
  const fonte = textoFonte(facts);
  const plano = { ...code } as Record<PlanoCampo, CampoValor>;
  for (const k of IA_CAMPOS) {
    const c = ia.meu_plano_individual?.[k];
    const valor = String(c?.valor ?? "").replace(/\s+/g, " ").trim();
    if (valor && estaNoTexto(valor, fonte)) {
      plano[k] = { valor, confirmar: true, falta: "Escrito pela VertexAI a partir do prontuário. Confira antes de aprovar.", origem: "ia" };
    } else {
      if (valor) descartes.push(`${CAMPO_ROTULO[k]}: o texto sugerido não está escrito no prontuário e foi descartado`);
      plano[k] = campoVazio(String(c?.falta ?? "").trim() || "Não está escrito no prontuário.");
    }
  }

  const doc: GuiaDoc = {
    versao: GUIA_DOC_VERSAO,
    modelo: lib.modelo.id,
    condicao: lib.modelo.condicao,
    secoes: ordered,
    meu_plano_individual: plano,
    medicamentos_lista: facts.medicamentos,
    pendencias: [],
    profissional_nome: opts.profissionalNome,
    profissional_registro: opts.profissionalRegistro,
  };
  doc.pendencias = calcularPendencias(doc, ia.pendencias ?? [], descartes);
  return { doc, descartes };
}

// ------------------------------------------------------------------ pendências e validação
export function calcularPendencias(doc: GuiaDoc, extras: string[] = [], descartes: string[] = []): string[] {
  const out: string[] = [];
  for (const k of PLANO_CAMPOS) {
    const c = doc.meu_plano_individual[k];
    if (!c) continue;
    if (c.valor.trim() && c.confirmar) out.push(`${CAMPO_ROTULO[k]}: conferir${c.falta ? `. ${c.falta}` : ""}`);
    else if (!c.valor.trim() && c.confirmar) out.push(`${CAMPO_ROTULO[k]}: a confirmar${c.falta ? `. ${c.falta}` : ""}`);
  }
  for (const d of descartes) out.push(d);
  for (const e of extras) {
    const t = String(e ?? "").trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}

export interface Validacao {
  ok: boolean;
  /** Erros de estrutura ou de segurança clínica: impedem salvar/aprovar. */
  erros: string[];
  /** Campos com valor ainda por conferir: impedem aprovar. */
  bloqueios: string[];
  /** Campos em branco (ficam para preencher à mão): só aviso. */
  avisos: string[];
}

export function validarDoc(doc: GuiaDoc, lib: Biblioteca, cadastrado: MedItem[] | null): Validacao {
  const erros: string[] = [];
  const bloqueios: string[] = [];
  const avisos: string[] = [];
  const known = new Map(lib.secoes.map((s) => [s.id, s]));
  const ids = new Set<string>();
  for (const s of doc.secoes) {
    const lib1 = known.get(s.id_biblioteca);
    if (!lib1) erros.push(`Seção "${s.id_biblioteca}" não existe na biblioteca`);
    else {
      if (ids.has(s.id_biblioteca)) erros.push(`Seção "${s.id_biblioteca}" repetida`);
      if (s.ilustracao_id !== null && !lib1.ilustracoes_permitidas.includes(s.ilustracao_id)) erros.push(`Ilustração "${s.ilustracao_id}" não existe na biblioteca para "${s.id_biblioteca}"`);
      if (s.ilustracao_id !== null && !lib.ilustracoes[s.ilustracao_id]) erros.push(`Ilustração "${s.ilustracao_id}" não existe na biblioteca`);
      if (s.texto_adaptado) erros.push(`Seção "${s.id_biblioteca}" com texto fora da biblioteca aprovada`);
    }
    ids.add(s.id_biblioteca);
  }
  for (const s of lib.secoes) if (s.obrigatoria && !doc.secoes.some((d) => d.id_biblioteca === s.id && d.incluir)) erros.push(`A seção "${s.titulo}" é obrigatória`);
  if (cadastrado) for (const d of medDiferencas(doc.medicamentos_lista, cadastrado)) erros.push(`Medicamentos: ${d}`);
  const medTxt = medsTexto(doc.medicamentos_lista);
  if (norm(doc.meu_plano_individual.medicamentos?.valor) !== norm(medTxt)) erros.push("Medicamentos: o texto do campo difere da prescrição cadastrada");
  for (const k of PLANO_CAMPOS) {
    const c = doc.meu_plano_individual[k];
    if (!c) { erros.push(`Campo "${CAMPO_ROTULO[k]}" ausente`); continue; }
    if (c.valor.trim() && c.confirmar) bloqueios.push(`Confira "${CAMPO_ROTULO[k]}" antes de aprovar`);
    if (!c.valor.trim()) avisos.push(`"${CAMPO_ROTULO[k]}" fica em branco no PDF para preencher à mão`);
  }
  return { ok: erros.length === 0 && bloqueios.length === 0, erros, bloqueios, avisos };
}

/** Atualiza um campo à mão: valor novo = conferido pelo profissional. Medicamentos não se editam aqui (vêm da prescrição). */
export function editarCampo(doc: GuiaDoc, k: PlanoCampo, valor: string): GuiaDoc {
  if (k === "medicamentos") return doc;
  const cur = doc.meu_plano_individual[k];
  const v = valor.replace(/\s+$/g, "");
  const next: CampoValor = v.trim()
    ? { valor: v, confirmar: false, falta: null, origem: "manual" }
    : { valor: "", confirmar: true, falta: cur?.falta ?? "A confirmar", origem: "vazio" };
  const out = { ...doc, meu_plano_individual: { ...doc.meu_plano_individual, [k]: next } };
  return { ...out, pendencias: calcularPendencias(out, extrasDe(doc)) };
}

export function confirmarCampo(doc: GuiaDoc, k: PlanoCampo, conferido: boolean): GuiaDoc {
  const cur = doc.meu_plano_individual[k];
  if (!cur || !cur.valor.trim()) return doc;
  const out = { ...doc, meu_plano_individual: { ...doc.meu_plano_individual, [k]: { ...cur, confirmar: !conferido } } };
  return { ...out, pendencias: calcularPendencias(out, extrasDe(doc)) };
}

/** Pendências que não vêm dos campos (descartes e observações da IA) continuam na lista. */
function extrasDe(doc: GuiaDoc): string[] {
  const campos = new Set(PLANO_CAMPOS.map((k) => CAMPO_ROTULO[k]));
  return doc.pendencias.filter((p) => !campos.has(p.split(":")[0] ?? ""));
}

/** Troca a lista de medicamentos pela prescrição atual (botão "Atualizar da prescrição"). */
export function atualizarMedicamentos(doc: GuiaDoc, cadastrado: MedItem[]): GuiaDoc {
  const campo: CampoValor = cadastrado.length > 0
    ? { valor: medsTexto(cadastrado), confirmar: false, falta: null, origem: "prontuario" }
    : campoVazio("Nenhum medicamento cadastrado para este paciente.");
  const out = { ...doc, medicamentos_lista: cadastrado, meu_plano_individual: { ...doc.meu_plano_individual, medicamentos: campo } };
  return { ...out, pendencias: calcularPendencias(out, extrasDe(doc)) };
}
