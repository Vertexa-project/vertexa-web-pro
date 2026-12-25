import { useNavigate } from "react-router-dom";
import { CircleHelp, CreditCard, LogOut, MessageCircle, Moon, PlayCircle, Settings, Sun, LifeBuoy } from "lucide-react";

import { ProfilePhoto } from "@/components/avatar/ProfilePhoto";
import { ClinicIdentity } from "@/components/ClinicIdentity";
import { StaffNotificationsBell } from "@/components/notifications/StaffNotificationsBell";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { VertexaAiButton } from "@/components/vertexa-ai/VertexaAiButton";
import { MobileNav } from "./MobileNav";
import { useOnboardingTutorialControls } from "@/components/onboarding/tutorialContext";
import { useIdentity } from "@/hooks/useIdentity";
import { useMyProfileAvatar } from "@/hooks/useProfileAvatar";
import { useAuth } from "@/providers/auth-context";
import { useRole } from "@/providers/role-context";
import { useFinContext } from "@/hooks/useFin";
import { FIN_ROLE_LABEL } from "@/lib/domain/finAccess";
import { useTheme } from "@/providers/theme-context";

export function Topbar() {
  const navigate = useNavigate();
  const { signOut, session } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const { roleLabel: baseRoleLabel, role } = useRole();
  const { access, isLoading: accessLoading } = useFinContext();
  // Quem é só equipe (Recepção, Financeiro, Estoquista, Gestor) aparece com o papel dele, não "Profissional".
  const staffRole = access.roles[0]?.role;
  const identity = useIdentity();
  // Enquanto o papel carrega não dá para saber se é "Profissional": mostra a espera, não um papel errado.
  const rolePending = role === "other" && !staffRole && (accessLoading || identity.status === "loading");
  const roleLabel = rolePending ? "Carregando…" : role === "other" && staffRole ? FIN_ROLE_LABEL[staffRole] : baseRoleLabel;
  const tutorial = useOnboardingTutorialControls();
  const myAvatar = useMyProfileAvatar(identity.actingProfileId);

  const userName =
    identity.status === "active"
      ? identity.displayName ?? "Profissional"
      : session?.user?.email ?? "Profissional";

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border bg-card px-4 md:px-[22px]">
      <MobileNav />

      {/* Marca só no mobile (no desktop ela vive na sidebar). */}
      <div className="md:hidden">
        <ClinicIdentity compact markClassName="h-8 w-8" />
      </div>

      {/* Busca global fica oculta até funcionar (redesign P1 · item 7). */}

      <div className="ml-auto flex items-center gap-1">
        <VertexaAiButton variant="topbar" />
        {/* Tutorial (cartão 2578): sempre visível. Abre a escolha entre o passo a passo e, se houver, o vídeo. */}
        <Button
          variant="ghost"
          className="gap-1.5 px-2.5 text-muted-foreground hover:text-foreground"
          onClick={tutorial.open}
          aria-label="Tutorial"
          title="Tutorial: passo a passo de como usar o sistema"
          data-tour="tutorial-button"
        >
          <CircleHelp className="h-5 w-5" aria-hidden />
          <span className="hidden md:inline">Tutorial</span>
        </Button>
        <StaffNotificationsBell />
        <Button
          variant="ghost"
          size="icon"
          className="hidden text-muted-foreground sm:inline-flex"
          aria-label="WhatsApp (em breve)"
          title="WhatsApp (em breve)"
        >
          <MessageCircle className="h-5 w-5" />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          onClick={toggleTheme}
          aria-label="Alternar tema"
          title="Alternar tema"
        >
          {resolvedTheme === "dark" ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="ml-1 gap-2 px-2" aria-label={`Conta · papel ${roleLabel}`}>
              <ProfilePhoto
                name={userName}
                avatarPath={myAvatar.data?.avatar_path ?? null}
                legacyUrl={myAvatar.data?.avatar_url ?? null}
              />
              <span className="hidden flex-col items-start leading-tight sm:flex">
                <span className="max-w-[12rem] truncate text-sm font-medium">{userName}</span>
                <span className="text-xs text-muted-foreground">{roleLabel}</span>
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel>Minha conta</DropdownMenuLabel>
            {/* No celular o topo só tem o avatar: o nome e o papel aparecem aqui. */}
            <div className="px-2 pb-1.5 sm:hidden" data-testid="conta-papel">
              <p className="break-words text-sm font-medium">{userName}</p>
              <p className="text-xs text-muted-foreground">{roleLabel}</p>
            </div>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => navigate("/configuracoes")}>
              <Settings />
              Configurações
            </DropdownMenuItem>
            {/* Só o administrador gerencia a assinatura; os outros perfis não têm o que abrir. */}
            {access.isAdmin ? (
              <DropdownMenuItem onClick={() => navigate("/configuracoes/faturamento")}>
                <CreditCard />
                Assinatura
              </DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={tutorial.open}>
              <PlayCircle />
              Tutorial
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => navigate("/ajuda")}>
              <LifeBuoy />
              Ajuda e suporte
            </DropdownMenuItem>
            <DropdownMenuItem onClick={toggleTheme}>
              {resolvedTheme === "dark" ? <Sun /> : <Moon />}
              Modo {resolvedTheme === "dark" ? "claro" : "escuro"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={handleSignOut} className="text-destructive focus:text-destructive">
              <LogOut />
              Sair
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
