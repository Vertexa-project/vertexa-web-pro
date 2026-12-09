import { useState } from "react";
import { Menu } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { footerNav } from "@/app/routes";
import { useVisibleMainNav } from "@/hooks/useVisibleNav";
import { Brand } from "@/components/Brand";
import { useUnreadMentions } from "@/hooks/useChat";
import { useMySupportUnread } from "@/hooks/useSupport";
import { NavRow } from "./NavRow";

export function MobileNav() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  const { data: mentions } = useUnreadMentions();
  const visibleMainNav = useVisibleMainNav();
  const { data: supportUnread } = useMySupportUnread();

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir menu de navegação" data-tour="menu-button">
          <Menu className="h-5 w-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72">
        <SheetTitle className="sr-only">Navegação</SheetTitle>
        <SheetDescription className="sr-only">Menu principal do VERTEXA</SheetDescription>

        <div className="flex h-16 items-center px-5">
          <Brand markClassName="h-8 w-8" />
        </div>

        <nav className="flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Navegação principal">
          {visibleMainNav.map((item) => (
            <NavRow
              key={item.path}
              item={item}
              onNavigate={close}
              badgeCount={item.path === "/relacionamento" ? mentions?.total : undefined}
            />
          ))}
        </nav>

        <div className="space-y-1 border-t border-sidebar-border px-3 py-3">
          {footerNav.map((item) => (
            <NavRow
              key={item.path}
              item={item}
              onNavigate={close}
              badgeCount={item.path === "/ajuda" ? supportUnread : undefined}
            />
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
}
