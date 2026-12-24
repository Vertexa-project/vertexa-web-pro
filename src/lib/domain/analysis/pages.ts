// Módulo sem dado vira uma linha "não registrado"; página sem nenhum módulo com dado não existe, e as linhas dela vão
// para a primeira. Assim nunca sai página em branco. Puro.
export interface ModuleSpec { key: string; title: string; has: boolean }
export interface PagePlan<M extends ModuleSpec> { title: string; modules: M[]; missing: string[] }

export function planPages<M extends ModuleSpec>(pages: ReadonlyArray<{ title: string; modules: M[] }>): Array<PagePlan<M>> {
  const out = pages
    .map((p, i) => ({ title: p.title, modules: p.modules.filter((m) => m.has), missing: p.modules.filter((m) => !m.has).map((m) => m.title), keep: i === 0 || p.modules.some((m) => m.has) }));
  const dropped = out.filter((p) => !p.keep).flatMap((p) => p.missing);
  const kept = out.filter((p) => p.keep).map(({ title, modules, missing }) => ({ title, modules, missing }));
  if (kept[0]) kept[0].missing = [...new Set([...kept[0].missing, ...dropped])];
  return kept;
}
