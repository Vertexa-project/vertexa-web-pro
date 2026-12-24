// Plano sintético para a prévia e para as regras de PDF: todos os módulos ligados, com texto do profissional nos sem fonte.
import * as F from "./fixtures";
import { buildBlocks, emptyContent, printedSections, toggleModule } from "@/lib/domain/carePlan/model";
import { MODULES } from "@/lib/domain/carePlan/types";

export function previewSections() {
  let content = MODULES.filter((m) => m.mode !== "core").reduce((c, m) => toggleModule(c, m.key, true), emptyContent(null));
  content = { ...content, visibleDx: ["dx1"], modules: { ...content.modules, pele: { on: true, text: "Protetor solar todas as manhãs (texto de teste).", base: "x" } } };
  return printedSections(buildBlocks(F.PLAN_SOURCE, content));
}
