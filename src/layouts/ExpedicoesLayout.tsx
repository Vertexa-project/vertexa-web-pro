import { Outlet } from "react-router-dom";

import { SectionTabs } from "./SectionTabs";
import { EXPEDICOES_TABS } from "@/lib/domain/expedicoes";

/** Moldura de «Expedições» no painel: sub-abas sob um único item de menu. Hoje Moderação; a Entrega 5 acrescenta as suas em EXPEDICOES_TABS. */
export function ExpedicoesLayout() {
  return (
    <div className="min-w-0 space-y-6">
      <SectionTabs tabs={EXPEDICOES_TABS} label="Seções de Expedições" />
      <Outlet />
    </div>
  );
}
