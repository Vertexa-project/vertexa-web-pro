import { Outlet } from "react-router-dom";

import { SectionTabs } from "./SectionTabs";
import { EXPEDICOES_TABS } from "@/lib/domain/expedicoes";
import { useExpedicoesAccess } from "@/hooks/useExpedicoesAccess";

/** Moldura de «Expedições» no painel: sub-abas sob um único item de menu. Abas em EXPEDICOES_TABS.
 *  Quem não tem acesso (Recepção, Financeiro, Estoque) não vê as abas, só a recusa da página. */
export function ExpedicoesLayout() {
  const { loading, allowed } = useExpedicoesAccess();
  return (
    <div className="min-w-0 space-y-6">
      {!loading && allowed && <SectionTabs tabs={EXPEDICOES_TABS} label="Seções de Expedições" dense />}
      <Outlet />
    </div>
  );
}
