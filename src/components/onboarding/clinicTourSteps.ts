import type { TourStep } from "@/lib/onboarding/tourEngine";

/** O que o perfil de quem está logado enxerga; decide quais passos entram. */
export interface ClinicTourContext {
  /** Acesso clínico (admin, profissional clínico): vê prontuário e “Iniciar atendimento”. */
  hasClinical: boolean;
  /** Abas de «Gestão» que o perfil enxerga (Visão geral, Financeiro, Estoque, Documentos). Vazio = sem Gestão. */
  gestaoLabels: string[];
}

function joinPt(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} e ${items[items.length - 1]}`;
}

const MENU = ['[data-tour="menu-button"]'];
const nav = (name: string) => [`[data-tour="nav-${name}"]`, ...MENU];

/**
 * Passo a passo da web do profissional (cartão 2578). Aponta para os itens reais do menu lateral
 * (`data-tour="nav-…"`); no celular o menu é fechado, então o destaque cai no botão ☰ e o texto avisa.
 * Só entram passos de áreas que o perfil vê. Mudou o conteúdo? Suba TOUR_VERSION em tourEngine.ts.
 */
export function buildClinicTourSteps({ hasClinical, gestaoLabels }: ClinicTourContext): TourStep[] {
  const steps: TourStep[] = [
    {
      id: "pacientes",
      title: "Pacientes",
      body: "Aqui está a lista dos pacientes da clínica. Busque pelo nome, cadastre um novo ou importe de uma planilha.",
      fallbackBody:
        "Toque em ☰ para abrir o menu. Em Pacientes fica a lista da clínica: busque pelo nome, cadastre um novo ou importe de uma planilha.",
      targets: nav("pacientes"),
    },
    {
      id: "ficha",
      title: "Ficha do paciente",
      body: hasClinical
        ? "Ao abrir um paciente você vê a ficha: Resumo, Timeline, Prontuário, Planos, Evolução, Documentos e Comunicações."
        : "Ao abrir um paciente você vê a ficha dele: Resumo, Timeline, Planos, Evolução, Documentos e Comunicações.",
      targets: nav("pacientes"),
    },
    {
      id: "agenda",
      title: "Agenda",
      body: "Veja as consultas do dia e da semana, marque horários e responda aos pedidos de agendamento dos pacientes.",
      fallbackBody:
        "No menu ☰, Agenda mostra as consultas do dia e da semana, os horários livres e os pedidos de agendamento dos pacientes.",
      targets: nav("agenda"),
    },
  ];
  if (hasClinical) {
    steps.push({
      id: "atendimento",
      title: "Atendimento e prontuário",
      body: "Abra um paciente e toque em “Iniciar atendimento”: abre o prontuário da consulta para você registrar o que foi feito.",
      targets: ['[data-tour="start-encounter"]', ...nav("pacientes")],
    });
  }
  steps.push({
    id: "biblioteca",
    title: "Biblioteca de exercícios",
    body: "O catálogo de exercícios da Vertexa, com animação de cada um. É de lá que vêm os nomes ao montar o treino do paciente.",
    fallbackBody:
      "No menu ☰, Biblioteca tem o catálogo de exercícios da Vertexa, com animação de cada um, usado ao montar o treino.",
    targets: nav("biblioteca"),
  });
  if (gestaoLabels.length > 0) {
    steps.push({
      id: "gestao",
      title: "Gestão",
      body: `Áreas de gestão que o seu perfil acessa: ${joinPt(gestaoLabels)}.`,
      fallbackBody: `No menu ☰, Gestão reúne o que o seu perfil acessa: ${joinPt(gestaoLabels)}.`,
      targets: nav("gestao"),
    });
  }
  steps.push({
    id: "tutorial",
    title: "Tutorial",
    body: "Para rever este passo a passo (ou o vídeo, quando houver), toque em Tutorial aqui em cima, a qualquer hora.",
    targets: ['[data-tour="tutorial-button"]'],
  });
  return steps;
}
