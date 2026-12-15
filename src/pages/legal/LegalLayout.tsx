// Moldura das páginas públicas legais (sem login): marca no topo, texto simples, links cruzados no rodapé.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

import { Brand } from "@/components/Brand";

export const LEGAL_EMAIL = "admin@vertexa.app.br";

export function LegalLayout({ title, updated, children }: { title: string; updated: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70">
        <div className="mx-auto flex h-16 w-full max-w-3xl items-center px-4 md:px-6">
          <Link to="/login" aria-label="Vertexa" className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Brand markClassName="h-8 w-8" wordmarkClassName="text-lg" /></Link>
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10 md:px-6">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Atualizada em {updated}</p>
        </div>
        <div className="space-y-6 text-sm leading-relaxed text-foreground/90 [&_h2]:mb-2 [&_h2]:font-display [&_h2]:text-lg [&_h2]:font-semibold [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-5 [&_a]:text-primary [&_a]:underline">{children}</div>
      </main>
      <footer className="border-t border-border/70">
        <nav aria-label="Páginas legais" className="mx-auto flex w-full max-w-3xl flex-wrap gap-x-6 gap-y-2 px-4 py-6 text-sm text-muted-foreground md:px-6">
          <Link to="/privacidade" className="hover:text-foreground hover:underline">Política de privacidade</Link>
          <Link to="/exclusao-de-dados" className="hover:text-foreground hover:underline">Exclusão de dados</Link>
          <a href={`mailto:${LEGAL_EMAIL}`} className="hover:text-foreground hover:underline">{LEGAL_EMAIL}</a>
        </nav>
      </footer>
    </div>
  );
}
