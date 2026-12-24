// Consulta assistida: acertos finais, feitos por regra, sobre o rascunho que a IA devolveu (Quadro #3428 C10).
// A instrução dada ao modelo não basta: em cerca de 1 a cada 18 respostas ele descumpria uma destas.
import { isUnidentified, saysNothing } from "./aiSchema.ts";
import type { AiFields } from "./record.ts";

const TRIGGER_KEY = "historia.fatores_desencadeantes";
const COMPLAINT_KEY = "objetivo.queixa_principal";
const ADVICE_KEY = "conduta.orientacoes";
const AGREED_KEY = "combinados.combinados";
const DISEASES_KEY = "antecedentes_pessoais.doencas";
const VISIT_KEY = "identificacao.primeira_ou_retorno";
const IN_USE_KEYS = ["medicacoes.uso_atual", "medicacoes.uso_anterior", "suplementos.uso_atual", "suplementos.uso_anterior"];
/** Como a pessoa costuma dizer a doença: radical clínico → fala comum. */
const SAID_AS: Array<[string, RegExp]> = [
  ["hiper", /pressao|hiperten|colester|triglic|tireoi/], ["has", /pressao/], ["diabe", /diabe|acucar|glic/], ["resis", /insulin|acucar|glic/], ["disli", /colester|triglic|gordura no sangue/],
  ["hipot", /tireoi|pressao/], ["ansie", /ansi|nervos/], ["depre", /depre|triste/], ["insuf", /coracao|rim|rins|renal|insuf/], ["insom", /insonia|durm|dorm|sono/], ["reflu", /reflux|azia|queima/], ["obesi", /obes|peso/],
];

const plain = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const CAUSE = /\b(desde (que|a|o)|depois (que|da|de|do)|apos|quando|porque|por (causa|conta)|devido|comec\w*|surgi\w*|inici\w*|caus\w*|provoc\w*|dispar\w*|desencade\w*|gatilho\w*|pior\w*|culpa)\b/;
const UNSURE = /\b(pode(m|ria|riam)?( ser)?|talvez|suspeita( de)?|possivel|possivelmente|provavel|provavelmente|sera( que)?|acho( que)?|parece( ser)?|investigar|hipotese( de)?)\b/g;
const FILLER = new Set(["cerca", "umas", "uns", "mais", "menos", "para", "pela", "pelo", "pelas", "pelos", "estou", "esta", "muito", "paciente", "refere", "relata", "aproximadamente", "sintoma", "sintomas", "quadro", "queixa", "inicio", "iniciou", "iniciaram", "iniciado", "iniciados", "comecou", "comecaram", "surgiu", "surgiram", "duracao"]);
const stems = (t: string) => (plain(t).match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 3 && !FILLER.has(w)).map((w) => w.slice(0, 5));
const isUnsure = (t: string) => plain(t).search(UNSURE) >= 0;

export interface SettleInput { segments: Array<{ ord: number; text: string }>; said: unknown; hasGap: boolean }

export function settleAiFields(fields: AiFields, { segments, said, hasGap }: SettleInput): AiFields {
  const out: AiFields = { ...fields };
  const textOf = new Map(segments.map((s) => [s.ord, s.text]));

  // 1. "Fatores desencadeantes" que só repete a queixa: o que foi dito continua na queixa, nada se perde.
  const trigger = out[TRIGGER_KEY];
  if (trigger?.value) {
    const complaint = new Set(stems(out[COMPLAINT_KEY]?.value ?? ""));
    const words = stems(trigger.value);
    const causal = trigger.sources.some((o) => CAUSE.test(plain(textOf.get(o) ?? "")));
    if (!causal && words.length > 0 && words.every((w) => complaint.has(w))) out[TRIGGER_KEY] = { value: "", sources: [] };
  }

  // 2. Doença deduzida do remédio (losartana → "hipertensão") sai; a que alguém disse, mesmo em palavras comuns, fica.
  const diseases = out[DISEASES_KEY];
  const inUse = new Set(IN_USE_KEYS.flatMap((k) => out[k]?.sources ?? []));
  if (diseases?.value && diseases.sources.every((o) => inUse.has(o))) {
    const talk = plain(segments.map((s) => s.text).join(" "));
    const drugs = new Set([...IN_USE_KEYS.flatMap((k) => stems(out[k]?.value ?? "")), "nega", "outra", "outro", "doenc", "trata", "histo", "atual"]);
    const lines = diseases.value.split("\n").filter((l) => stems(l.replace(/\(.*?\)/g, " ")).some((w) => !drugs.has(w) && (talk.includes(w) || SAID_AS.some(([root, said]) => w.startsWith(root) && said.test(talk)))));
    out[DISEASES_KEY] = lines.length ? { ...diseases, value: lines.join("\n") } : { value: "", sources: [] };
  }

  // 3. Primeira consulta ou retorno: só quando o trecho citado fala disso.
  const visit = out[VISIT_KEY];
  if (visit?.value && !visit.sources.some((o) => /primeira|retorn|volt|ultima (consulta|vez)|segunda (consulta|vez)|de novo aqui|desde a consulta/.test(plain(textOf.get(o) ?? "")))) out[VISIT_KEY] = { value: "", sources: [] };

  // 4. "Nega ..." exige que o trecho citado traga uma negativa.
  for (const key of Object.keys(out)) {
    if (!/^nega/im.test(out[key].value) || out[key].sources.some((o) => /\b(nao|nunca|nenhum\w*|nada|nega\w*|sem)\b/.test(plain(textOf.get(o) ?? "")))) continue;
    const value = out[key].value.split("\n").filter((l) => !/^nega/i.test(l.trim())).join("\n");
    out[key] = value ? { ...out[key], value } : { value: "", sources: [] };
  }

  // 5. Suspeita dita com dúvida ("pode ser X") nunca vira diagnóstico afirmado.
  const doubts = (Array.isArray(said) ? said : [])
    .map((h) => (h as { value?: unknown } | null)?.value)
    .filter((v): v is string => typeof v === "string" && isUnsure(v))
    .map((value) => ({ value: value.trim(), core: stems(plain(value).replace(UNSURE, " ")).join(" ") }));
  for (const key of Object.keys(out)) {
    if (!key.startsWith("avaliacao.") || !out[key].value) continue;
    const lines = out[key].value.split("\n").map((l) => (isUnsure(l) ? l : doubts.find((d) => d.core && d.core === stems(l).join(" "))?.value ?? l));
    out[key] = { ...out[key], value: lines.join("\n") };
  }

  // 6. "Não informado" é campo vazio. "Não identificado" só existe quando houve trecho não entendido.
  for (const key of Object.keys(out)) if (saysNothing(out[key].value) || (!hasGap && isUnidentified(out[key].value))) out[key] = { value: "", sources: [] };

  // 7. Orientação dita à pessoa vale nos dois lugares: sem isso a conduta (ou o texto dos combinados) saía vazia de vez em quando.
  const advice = out[ADVICE_KEY];
  const agreed = out[AGREED_KEY];
  const usable = (f?: { value: string }) => Boolean(f?.value) && !isUnidentified(f!.value);
  if (advice && !advice.value && usable(agreed)) out[ADVICE_KEY] = { ...agreed };
  else if (agreed && !agreed.value && usable(advice)) out[AGREED_KEY] = { ...advice };
  return out;
}
