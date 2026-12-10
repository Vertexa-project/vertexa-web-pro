import { Outlet } from "react-router-dom";

import { SectionTabs } from "./SectionTabs";
import { useCanSeeWhatsapp } from "@/hooks/useWhatsapp";
import { relacionamentoTabs } from "@/lib/domain/gestaoNav";

/** Moldura de «Relacionamento»: sub-abas Mensagens e Campanhas (+ WhatsApp para quem atende) sobre as páginas de sempre. */
export function RelacionamentoLayout() {
  const { allowed } = useCanSeeWhatsapp();
  return (
    <div className="min-w-0 space-y-6">
      <SectionTabs tabs={relacionamentoTabs(allowed)} label="Seções de Relacionamento" />
      <Outlet />
    </div>
  );
}
