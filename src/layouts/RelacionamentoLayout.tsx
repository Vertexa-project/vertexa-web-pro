import { Outlet } from "react-router-dom";

import { SectionTabs } from "./SectionTabs";
import { useCanManageNovidades } from "@/hooks/useCanManageNovidades";
import { useCanSeeWhatsapp } from "@/hooks/useWhatsapp";
import { relacionamentoTabs } from "@/lib/domain/gestaoNav";

/** Moldura de «Relacionamento»: sub-abas Mensagens e Campanhas (+ WhatsApp para quem atende, + Novidades do app para a equipe clínica) sobre as páginas de sempre. */
export function RelacionamentoLayout() {
  const { allowed } = useCanSeeWhatsapp();
  const novidades = useCanManageNovidades();
  return (
    <div className="min-w-0 space-y-6">
      <SectionTabs tabs={relacionamentoTabs(allowed, novidades.allowed)} label="Seções de Relacionamento" />
      <Outlet />
    </div>
  );
}
