// Quadro #3428 (D268): foto ou PDF escaneado não têm texto para completar. Se faltar campo comum do laudo, a IA lê o arquivo
// mais uma vez (nunca mais que uma), pedindo só o que faltou. O que vier entra para conferir; nada é calculado.
import { normalizeModelOutput, type ModelCtx } from "./model.ts";
import { crossCheckBio } from "./validate.ts";
import type { DocReadResult } from "./types.ts";

/** Faltando um destes, vale a segunda leitura. */
const EXPECTED = ["data", "peso", "gordura_pct", "massa_magra", "massa_muscular", "altura"];
/** Já que vai ler de novo, pede junto os outros campos comuns que ficaram vazios (sozinhos não disparam). */
const ALSO_ASK = ["agua", "tmb", "gordura_visceral", "imc", "massa_gorda"];
/** A primeira leitura leva 18 a 20 s; acima disto não se faz a pessoa esperar por outra. */
const MAX_FIRST_READ_MS = 30_000;

export async function completeBioFromImage(first: DocReadResult, ask: (keys: string[]) => Promise<unknown>, ctx: ModelCtx, elapsedMs: number): Promise<DocReadResult> {
  const empty = (k: string) => first.fields.some((f) => f.key === k && f.value == null);
  if (first.kind !== "bioimpedancia" || !first.legible || elapsedMs > MAX_FIRST_READ_MS || !EXPECTED.some(empty)) return first;
  const missing = [...EXPECTED, ...ALSO_ASK].filter(empty);
  try {
    const second = normalizeModelOutput("bioimpedancia", await ask(missing), ctx);
    if (!second) return first;
    const fields = first.fields.map((f) => {
      const s = missing.includes(f.key) ? second.fields.find((x) => x.key === f.key) : undefined;
      return s?.value != null && s.source ? { ...s, uncertain: true, reason: s.reason ?? "Lido numa segunda passagem do arquivo. Confira no documento." } : f;
    });
    return { ...first, fields: crossCheckBio(fields) };
  } catch (_e) {
    return first;
  }
}
