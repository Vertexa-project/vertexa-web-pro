import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, useParams } from "react-router-dom";

/** Endereço em inglês digitado à mão (/patients) leva à tela certa em vez de "Página não encontrada". */
function PatientsAlias() {
  const { id } = useParams();
  return <Navigate to={id ? `/pacientes/${id}` : "/pacientes"} replace />;
}

import { AppShell } from "@/layouts/AppShell";
import { ExpedicoesLayout } from "@/layouts/ExpedicoesLayout";
import { GestaoLayout } from "@/layouts/GestaoLayout";
import { RelacionamentoLayout } from "@/layouts/RelacionamentoLayout";
import { PlatformShell } from "@/layouts/PlatformShell";
import { LoadingState } from "@/components/feedback/LoadingState";
import { AccessResolver } from "./AccessResolver";
import { AuthGate } from "./AuthGate";
import { AuthRecoveryRedirect } from "./AuthRecoveryRedirect";
import { PlatformAdminGate } from "./PlatformAdminGate";
import { ProtectedRoute } from "./ProtectedRoute";

// Code-splitting por rota: cada página vira um chunk próprio (recharts/editores fora do bundle inicial).
const PrivacyPage = lazy(() => import("@/pages/legal/PrivacyPage").then((m) => ({ default: m.PrivacyPage })));
const DataDeletionPage = lazy(() => import("@/pages/legal/DataDeletionPage").then((m) => ({ default: m.DataDeletionPage })));
const PublicAppointmentPage = lazy(() => import("@/pages/PublicAppointmentPage").then((m) => ({ default: m.PublicAppointmentPage })));
const PublicBookingPage = lazy(() => import("@/pages/PublicBookingPage").then((m) => ({ default: m.PublicBookingPage })));
const LoginPage = lazy(() => import("@/pages/LoginPage").then((m) => ({ default: m.LoginPage })));
const AuthCallback = lazy(() => import("@/app/AuthCallback").then((m) => ({ default: m.AuthCallback })));
const ForgotPasswordPage = lazy(() =>
  import("@/pages/ForgotPasswordPage").then((m) => ({ default: m.ForgotPasswordPage })),
);
const UpdatePasswordPage = lazy(() =>
  import("@/pages/UpdatePasswordPage").then((m) => ({ default: m.UpdatePasswordPage })),
);
const ExerciseLibraryPage = lazy(() =>
  import("@/pages/ExerciseLibraryPage").then((m) => ({ default: m.ExerciseLibraryPage })),
);
const DashboardPage = lazy(() => import("@/pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const AgendaPage = lazy(() => import("@/pages/AgendaPage").then((m) => ({ default: m.AgendaPage })));
const AgendaRequestsPage = lazy(() => import("@/pages/AgendaRequestsPage").then((m) => ({ default: m.AgendaRequestsPage })));
const AgendaAvailabilityPage = lazy(() => import("@/pages/AgendaAvailabilityPage").then((m) => ({ default: m.AgendaAvailabilityPage })));
const AgendaReportsPage = lazy(() => import("@/pages/AgendaReportsPage").then((m) => ({ default: m.AgendaReportsPage })));
const AgendaWaitlistPage = lazy(() => import("@/pages/AgendaWaitlistPage").then((m) => ({ default: m.AgendaWaitlistPage })));
const AgendaMessagesPage = lazy(() => import("@/pages/AgendaMessagesPage").then((m) => ({ default: m.AgendaMessagesPage })));
const AgendaLocationsPage = lazy(() => import("@/pages/AgendaLocationsPage").then((m) => ({ default: m.AgendaLocationsPage })));
const AgendaOnlineSettingsPage = lazy(() => import("@/pages/AgendaOnlineSettingsPage").then((m) => ({ default: m.AgendaOnlineSettingsPage })));
const PatientsPage = lazy(() => import("@/pages/PatientsPage").then((m) => ({ default: m.PatientsPage })));
const ConsultPrepPage = lazy(() => import("@/pages/ConsultPrepPage").then((m) => ({ default: m.ConsultPrepPage })));
const EncounterPage = lazy(() => import("@/pages/EncounterPage").then((m) => ({ default: m.EncounterPage })));
const PatientProfilePage = lazy(() =>
  import("@/pages/PatientProfilePage").then((m) => ({ default: m.PatientProfilePage })),
);
const PlansPage = lazy(() => import("@/pages/PlansPage").then((m) => ({ default: m.PlansPage })));
const MessagesPage = lazy(() => import("@/pages/MessagesPage").then((m) => ({ default: m.MessagesPage })));
const WhatsAppInboxPage = lazy(() => import("@/pages/WhatsAppInboxPage").then((m) => ({ default: m.WhatsAppInboxPage })));
const WhatsAppSettingsPage = lazy(() => import("@/pages/WhatsAppSettingsPage").then((m) => ({ default: m.WhatsAppSettingsPage })));
const CampaignsPage = lazy(() => import("@/pages/CampaignsPage").then((m) => ({ default: m.CampaignsPage })));
const NovidadesAppPage = lazy(() => import("@/pages/NovidadesAppPage").then((m) => ({ default: m.NovidadesAppPage })));
const ExpedicoesListaPage = lazy(() => import("@/pages/ExpedicoesListaPage").then((m) => ({ default: m.ExpedicoesListaPage })));
const ExpedicoesAcompanhamentoPage = lazy(() => import("@/pages/ExpedicoesAcompanhamentoPage").then((m) => ({ default: m.ExpedicoesAcompanhamentoPage })));
const ExpedicoesModeracaoPage = lazy(() => import("@/pages/ExpedicoesModeracaoPage").then((m) => ({ default: m.ExpedicoesModeracaoPage })));
const ManagementPage = lazy(() => import("@/pages/ManagementPage").then((m) => ({ default: m.ManagementPage })));
const FinanceLayout = lazy(() => import("@/pages/finance/FinanceLayout").then((m) => ({ default: m.FinanceLayout })));
const FinanceMensalidades = lazy(() => import("@/pages/finance/FinanceLayout").then((m) => ({ default: m.FinanceMensalidades })));
const SalesTab = lazy(() => import("@/pages/finance/SalesTab").then((m) => ({ default: m.SalesTab })));
const TitlesTab = lazy(() => import("@/pages/finance/TitlesTab").then((m) => ({ default: m.TitlesTab })));
const CashTab = lazy(() => import("@/pages/finance/CashTab").then((m) => ({ default: m.CashTab })));
const CadastrosLayout = lazy(() => import("@/pages/finance/CadastrosLayout").then((m) => ({ default: m.CadastrosLayout })));
const ServicesTab = lazy(() => import("@/pages/finance/ServicesTab").then((m) => ({ default: m.ServicesTab })));
const PackagesTab = lazy(() => import("@/pages/finance/PackagesTab").then((m) => ({ default: m.PackagesTab })));
const ProfessionalsFinanceTab = lazy(() => import("@/pages/finance/ProfessionalsFinanceTab").then((m) => ({ default: m.ProfessionalsFinanceTab })));
const PaymentMethodsTab = lazy(() => import("@/pages/finance/PaymentMethodsTab").then((m) => ({ default: m.PaymentMethodsTab })));
const TaxSettingsTab = lazy(() => import("@/pages/finance/TaxSettingsTab").then((m) => ({ default: m.TaxSettingsTab })));
const AuditTab = lazy(() => import("@/pages/finance/AuditTab").then((m) => ({ default: m.AuditTab })));
const DocumentsPage = lazy(() => import("@/pages/DocumentsPage").then((m) => ({ default: m.DocumentsPage })));
const StockPage = lazy(() => import("@/pages/StockPage").then((m) => ({ default: m.StockPage })));
const StockBalanceTab = lazy(() => import("@/pages/stock/StockBalanceTab").then((m) => ({ default: m.StockBalanceTab })));
const StockEntriesTab = lazy(() => import("@/pages/stock/StockEntriesTab").then((m) => ({ default: m.StockEntriesTab })));
const StockExitsTab = lazy(() => import("@/pages/stock/StockExitsTab").then((m) => ({ default: m.StockExitsTab })));
const StockMovementsTab = lazy(() => import("@/pages/stock/StockMovementsTab").then((m) => ({ default: m.StockMovementsTab })));
const StockShortfallsTab = lazy(() => import("@/pages/stock/StockShortfallsTab").then((m) => ({ default: m.StockShortfallsTab })));
const StockInventoryTab = lazy(() => import("@/pages/stock/StockInventoryTab").then((m) => ({ default: m.StockInventoryTab })));
const StockTransfersTab = lazy(() => import("@/pages/stock/StockTransfersTab").then((m) => ({ default: m.StockTransfersTab })));
const StockAlertsTab = lazy(() => import("@/pages/stock/StockAlertsTab").then((m) => ({ default: m.StockAlertsTab })));
const StockReportsTab = lazy(() => import("@/pages/stock/StockReportsTab").then((m) => ({ default: m.StockReportsTab })));
const AppointmentsTab = lazy(() => import("@/pages/finance/AppointmentsTab").then((m) => ({ default: m.AppointmentsTab })));
const MonthSummaryTab = lazy(() => import("@/pages/finance/MonthSummaryTab").then((m) => ({ default: m.MonthSummaryTab })));
const DashboardTab = lazy(() => import("@/pages/finance/dash/DashboardTab").then((m) => ({ default: m.DashboardTab })));
const PayoutLayout = lazy(() => import("@/pages/finance/payout/PayoutLayout").then((m) => ({ default: m.PayoutLayout })));
const PayoutLinesTab = lazy(() => import("@/pages/finance/payout/PayoutLinesTab").then((m) => ({ default: m.PayoutLinesTab })));
const ClosingTab = lazy(() => import("@/pages/finance/payout/closing/ClosingTab").then((m) => ({ default: m.ClosingTab })));
const MyStatementTab = lazy(() => import("@/pages/finance/payout/closing/MyStatementTab").then((m) => ({ default: m.MyStatementTab })));
const PayoutRulesTab = lazy(() => import("@/pages/finance/payout/PayoutRulesTab").then((m) => ({ default: m.PayoutRulesTab })));
const PayoutSimulatorTab = lazy(() => import("@/pages/finance/payout/PayoutSimulatorTab").then((m) => ({ default: m.PayoutSimulatorTab })));
const PatientPackagesTab = lazy(() => import("@/pages/finance/PatientPackagesTab").then((m) => ({ default: m.PatientPackagesTab })));
const UnitsPage = lazy(() => import("@/pages/UnitsPage").then((m) => ({ default: m.UnitsPage })));
const FollowupPage = lazy(() => import("@/pages/FollowupPage").then((m) => ({ default: m.FollowupPage })));
const FollowupRulesPage = lazy(() => import("@/pages/FollowupRulesPage").then((m) => ({ default: m.FollowupRulesPage })));
const PublicNoticesPage = lazy(() => import("@/pages/PublicNoticesPage").then((m) => ({ default: m.PublicNoticesPage })));
const SettingsPage = lazy(() => import("@/pages/SettingsPage").then((m) => ({ default: m.SettingsPage })));
const BillingProfilePage = lazy(() =>
  import("@/pages/BillingProfilePage").then((m) => ({ default: m.BillingProfilePage })),
);
const DisciplinesAdminPage = lazy(() =>
  import("@/pages/DisciplinesAdminPage").then((m) => ({ default: m.DisciplinesAdminPage })),
);
const TeamAdminPage = lazy(() =>
  import("@/pages/TeamAdminPage").then((m) => ({ default: m.TeamAdminPage })),
);
const JourneyBoardPage = lazy(() =>
  import("@/pages/JourneyBoardPage").then((m) => ({ default: m.JourneyBoardPage })),
);
const JourneyColumnsAdminPage = lazy(() =>
  import("@/pages/JourneyColumnsAdminPage").then((m) => ({ default: m.JourneyColumnsAdminPage })),
);
const ClinicLibraryPage = lazy(() => import("@/pages/ClinicLibraryPage").then((m) => ({ default: m.ClinicLibraryPage })));
const PatientDocTemplatesPage = lazy(() => import("@/pages/PatientDocTemplatesPage").then((m) => ({ default: m.PatientDocTemplatesPage })));
const ExamTemplatesPage = lazy(() => import("@/pages/ExamTemplatesPage").then((m) => ({ default: m.ExamTemplatesPage })));
const CarePlanPage = lazy(() => import("@/pages/CarePlanPage").then((m) => ({ default: m.CarePlanPage })));
const ClinicalTemplatesPage = lazy(() =>
  import("@/pages/ClinicalTemplatesPage").then((m) => ({ default: m.ClinicalTemplatesPage })),
);
const PreConsultaSettingsPage = lazy(() =>
  import("@/pages/PreConsultaSettingsPage").then((m) => ({ default: m.PreConsultaSettingsPage })),
);
const BatchReportPage = lazy(() =>
  import("@/pages/BatchReportPage").then((m) => ({ default: m.BatchReportPage })),
);
const ReportAuditPage = lazy(() =>
  import("@/pages/ReportAuditPage").then((m) => ({ default: m.ReportAuditPage })),
);
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage").then((m) => ({ default: m.NotFoundPage })));
const PlatformDashboardPage = lazy(() =>
  import("@/pages/PlatformDashboardPage").then((m) => ({ default: m.PlatformDashboardPage })),
);
const PlatformClinicsPage = lazy(() =>
  import("@/pages/PlatformClinicsPage").then((m) => ({ default: m.PlatformClinicsPage })),
);
const PlatformRequestsPage = lazy(() =>
  import("@/pages/PlatformRequestsPage").then((m) => ({ default: m.PlatformRequestsPage })),
);
const PlatformSettingsPage = lazy(() =>
  import("@/pages/PlatformSettingsPage").then((m) => ({ default: m.PlatformSettingsPage })),
);
const PlatformBillingLayout = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingLayout").then((m) => ({
    default: m.PlatformBillingLayout,
  })),
);
const PlatformBillingOverviewPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingOverviewPage").then((m) => ({
    default: m.PlatformBillingOverviewPage,
  })),
);
const PlatformBillingClinicsPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingClinicsPage").then((m) => ({
    default: m.PlatformBillingClinicsPage,
  })),
);
const PlatformBillingChargesPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingChargesPage").then((m) => ({
    default: m.PlatformBillingChargesPage,
  })),
);
const PlatformBillingPaymentsPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingPaymentsPage").then((m) => ({
    default: m.PlatformBillingPaymentsPage,
  })),
);
const PlatformBillingDelinquencyPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingDelinquencyPage").then((m) => ({
    default: m.PlatformBillingDelinquencyPage,
  })),
);
const PlatformBillingPixPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingPixPage").then((m) => ({
    default: m.PlatformBillingPixPage,
  })),
);
const PlatformBillingEventsPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingEventsPage").then((m) => ({
    default: m.PlatformBillingEventsPage,
  })),
);
const PlatformBillingReportsPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingReportsPage").then((m) => ({
    default: m.PlatformBillingReportsPage,
  })),
);
const PlatformBillingCommercialPage = lazy(() =>
  import("@/pages/platform-billing/PlatformBillingCommercialPage").then((m) => ({
    default: m.PlatformBillingCommercialPage,
  })),
);
const PlatformCommercialAccessPage = lazy(() =>
  import("@/pages/platform-billing/PlatformCommercialAccessPage").then((m) => ({
    default: m.PlatformCommercialAccessPage,
  })),
);
const HelpLayout = lazy(() => import("@/pages/help/HelpLayout").then((m) => ({ default: m.HelpLayout })));
const HelpHomePage = lazy(() => import("@/pages/help/HelpHomePage").then((m) => ({ default: m.HelpHomePage })));
const HelpArticlePage = lazy(() =>
  import("@/pages/help/HelpArticlePage").then((m) => ({ default: m.HelpArticlePage })),
);
const HelpSupportPage = lazy(() => import("@/pages/help/HelpSupportPage").then((m) => ({ default: m.HelpSupportPage })));
const HelpTicketPage = lazy(() => import("@/pages/help/HelpTicketPage").then((m) => ({ default: m.HelpTicketPage })));
const PlatformSupportPage = lazy(() =>
  import("@/pages/PlatformSupportPage").then((m) => ({ default: m.PlatformSupportPage })),
);
const PlatformSupportTicketPage = lazy(() =>
  import("@/pages/PlatformSupportTicketPage").then((m) => ({ default: m.PlatformSupportTicketPage })),
);
const PlatformHelpPage = lazy(() =>
  import("@/pages/platform-help/PlatformHelpPage").then((m) => ({ default: m.PlatformHelpPage })),
);
const PlatformHelpArticleEditor = lazy(() =>
  import("@/pages/platform-help/PlatformHelpArticleEditor").then((m) => ({ default: m.PlatformHelpArticleEditor })),
);
const PlatformClinicBillingDetailPage = lazy(() =>
  import("@/pages/platform-billing/PlatformClinicBillingDetailPage").then((m) => ({
    default: m.PlatformClinicBillingDetailPage,
  })),
);

export const router = createBrowserRouter(
  [
    {
      element: <AuthRecoveryRedirect />,
      children: [
        {
          path: "/login",
          element: (
            <Suspense fallback={<LoadingState />}>
              <LoginPage />
            </Suspense>
          ),
        },
        {
          // Páginas legais públicas (sem login), exigidas pela Meta para publicar o app. Antes do catch-all "*" do app logado.
          path: "/privacidade",
          element: (
            <Suspense fallback={<LoadingState />}>
              <PrivacyPage />
            </Suspense>
          ),
        },
        {
          path: "/exclusao-de-dados",
          element: (
            <Suspense fallback={<LoadingState />}>
              <DataDeletionPage />
            </Suspense>
          ),
        },
        {
          // Saída das mensagens e resposta pelo link do e-mail (Quadro #3428, C20): SEM login.
          path: "/avisos/:token",
          element: (
            <Suspense fallback={<LoadingState />}>
              <PublicNoticesPage />
            </Suspense>
          ),
        },
        {
          // Consulta do paciente pelo link da mensagem (Quadro #3428, C18): SEM login; só as RPCs pc_* do anônimo.
          path: "/consulta/:token",
          element: (
            <Suspense fallback={<LoadingState />}>
              <PublicAppointmentPage />
            </Suspense>
          ),
        },
        {
          // Página pública de agendamento para paciente novo (Quadro #2570 · E3) — SEM login; só as RPCs pb_* do anônimo.
          path: "/agendar/:slug",
          element: (
            <Suspense fallback={<LoadingState />}>
              <PublicBookingPage />
            </Suspense>
          ),
        },
        {
          // Retorno do OAuth (Google) — pública; confirma a sessão e redireciona.
          path: "/auth/callback",
          element: (
            <Suspense fallback={<LoadingState />}>
              <AuthCallback />
            </Suspense>
          ),
        },
        {
          path: "/auth/forgot-password",
          element: (
            <Suspense fallback={<LoadingState />}>
              <ForgotPasswordPage />
            </Suspense>
          ),
        },
        {
          // Auth-special: recovery/update. Sem AppShell, PlatformShell, clinic ou PA.
          path: "/auth/update-password",
          element: (
            <Suspense fallback={<LoadingState />}>
              <UpdatePasswordPage />
            </Suspense>
          ),
        },
        {
          // Destino único pós-login: decide Platform Admin vs fluxo clínico. Irmão de `/` e `/platform`.
          path: "/access",
          element: (
            <AuthGate>
              <AccessResolver />
            </AuthGate>
          ),
        },
        {
          // Central de Ajuda (cartão 1317): site de tutoriais e suporte com layout próprio.
          // Entra quem assina (mesma regra comercial do sistema) e a equipe da plataforma.
          path: "/ajuda",
          element: (
            <Suspense fallback={<LoadingState />}>
              <HelpLayout />
            </Suspense>
          ),
          children: [
            { index: true, element: <HelpHomePage /> },
            { path: "tutoriais/:slug", element: <HelpArticlePage /> },
            { path: "suporte", element: <HelpSupportPage /> },
            { path: "suporte/:id", element: <HelpTicketPage /> },
          ],
        },
        {
          // Área global read-only. NÃO é filha do AppShell clínico e NÃO exige membership.
          path: "/platform",
          element: (
            <AuthGate>
              <PlatformAdminGate>
                <PlatformShell />
              </PlatformAdminGate>
            </AuthGate>
          ),
          children: [
            { index: true, element: <PlatformDashboardPage /> },
            { path: "solicitacoes", element: <PlatformRequestsPage /> },
            { path: "clinicas", element: <PlatformClinicsPage /> },
            {
              path: "billing",
              element: <PlatformBillingLayout />,
              children: [
                { index: true, element: <PlatformBillingOverviewPage /> },
                { path: "contratos", element: <PlatformBillingClinicsPage /> },
                { path: "cobrancas", element: <PlatformBillingChargesPage /> },
                { path: "pagamentos", element: <PlatformBillingPaymentsPage /> },
                { path: "inadimplencia", element: <PlatformBillingDelinquencyPage /> },
                { path: "pix", element: <PlatformBillingPixPage /> },
                { path: "eventos", element: <PlatformBillingEventsPage /> },
                { path: "relatorios", element: <PlatformBillingReportsPage /> },
                { path: "comercial", element: <PlatformBillingCommercialPage /> },
                { path: "acesso", element: <PlatformCommercialAccessPage /> },
                { path: "clinicas/:clinicId", element: <PlatformClinicBillingDetailPage /> },
              ],
            },
            { path: "configuracoes", element: <PlatformSettingsPage /> },
            { path: "suporte", element: <PlatformSupportPage /> },
            { path: "suporte/:id", element: <PlatformSupportTicketPage /> },
            { path: "ajuda", element: <PlatformHelpPage /> },
            { path: "ajuda/tutorial/:id", element: <PlatformHelpArticleEditor /> },
          ],
        },
        {
          // AppShell envolve o <Outlet/> num Suspense — cobre todas as páginas lazy protegidas.
          path: "/",
          element: (
            <ProtectedRoute>
              <AppShell />
            </ProtectedRoute>
          ),
          children: [
            { index: true, element: <DashboardPage /> },
            { path: "pacientes", element: <PatientsPage /> },
            { path: "patients", element: <PatientsAlias /> },
            { path: "patients/:id", element: <PatientsAlias /> },
            { path: "pacientes/:id", element: <PatientProfilePage /> },
            { path: "pacientes/:id/atendimento/:encounterId", element: <EncounterPage /> },
            { path: "pacientes/:id/plano", element: <CarePlanPage /> },
            { path: "pacientes/:id/preparo", element: <ConsultPrepPage /> },
            { path: "jornada", element: <JourneyBoardPage /> },
            { path: "planos", element: <PlansPage /> },
            { path: "biblioteca", element: <ExerciseLibraryPage /> },
            { path: "agenda", element: <AgendaPage /> },
            { path: "agenda/pedidos", element: <AgendaRequestsPage /> },
            { path: "agenda/disponibilidade", element: <AgendaAvailabilityPage /> },
            { path: "agenda/espera", element: <AgendaWaitlistPage /> },
            { path: "agenda/locais", element: <AgendaLocationsPage /> },
            { path: "agenda/mensagens", element: <AgendaMessagesPage /> },
            { path: "agenda/relatorios", element: <AgendaReportsPage /> },
            {
              // Relacionamento (redesign P2): sub-abas Mensagens e Campanhas. /mensagens e /campanhas (e
              // /mensagens?patient=ID) seguem montadas com a mesma moldura — deep link não quebra.
              element: <RelacionamentoLayout />,
              children: [
                { path: "relacionamento", element: <MessagesPage /> },
                { path: "relacionamento/mensagens", element: <MessagesPage /> },
                { path: "relacionamento/campanhas", element: <CampaignsPage /> },
                { path: "relacionamento/whatsapp", element: <WhatsAppInboxPage /> },
                { path: "relacionamento/novidades", element: <NovidadesAppPage /> },
                { path: "mensagens", element: <MessagesPage /> },
                { path: "campanhas", element: <CampaignsPage /> },
              ],
            },
            {
              // Expedições (Quadro #2280): uma página com abas: Expedições (ligar, criar, editar), Acompanhamento e Moderação.
              element: <ExpedicoesLayout />,
              children: [
                { path: "expedicoes", element: <Navigate to="/expedicoes/lista" replace /> },
                { path: "expedicoes/lista", element: <ExpedicoesListaPage /> },
                { path: "expedicoes/acompanhamento", element: <ExpedicoesAcompanhamentoPage /> },
                { path: "expedicoes/moderacao", element: <ExpedicoesModeracaoPage /> },
              ],
            },
            {
              // Gestão (redesign P2): sub-abas Visão geral, Financeiro, Estoque, Documentos sobre as rotas de sempre.
              element: <GestaoLayout />,
              children: [
                { path: "gestao", element: <ManagementPage /> },
                {
                  // Financeiro com abas: Mensalidades (a tela de sempre) e Cadastros (Entrega 1 do módulo Financeiro/Estoque).
                  path: "financeiro",
                  element: <FinanceLayout />,
                  children: [
                    { index: true, element: <FinanceMensalidades /> },
                    { path: "painel", element: <DashboardTab /> },
                    { path: "resumo", element: <MonthSummaryTab /> },
                    { path: "vendas", element: <SalesTab /> },
                    { path: "atendimentos", element: <AppointmentsTab /> },
                    { path: "pacotes", element: <PatientPackagesTab /> },
                    {
                      path: "repasse",
                      element: <PayoutLayout />,
                      children: [
                        { index: true, element: <PayoutLinesTab /> },
                        { path: "fechamento", element: <ClosingTab /> },
                        { path: "meu-extrato", element: <MyStatementTab /> },
                        { path: "regras", element: <PayoutRulesTab /> },
                        { path: "simulador", element: <PayoutSimulatorTab /> },
                      ],
                    },
                    { path: "titulos", element: <TitlesTab /> },
                    { path: "caixa", element: <CashTab /> },
                    {
                      path: "cadastros",
                      element: <CadastrosLayout />,
                      children: [
                        { path: "servicos", element: <ServicesTab /> },
                        { path: "pacotes", element: <PackagesTab /> },
                        { path: "profissionais", element: <ProfessionalsFinanceTab /> },
                        { path: "meios-de-pagamento", element: <PaymentMethodsTab /> },
                        { path: "impostos", element: <TaxSettingsTab /> },
                        { path: "historico", element: <AuditTab /> },
                      ],
                    },
                  ],
                },
                { path: "documentos", element: <DocumentsPage /> },
                { path: "estoque", element: <StockPage /> },
                { path: "estoque/saldo", element: <StockBalanceTab /> },
                { path: "estoque/entradas", element: <StockEntriesTab /> },
                { path: "estoque/saidas", element: <StockExitsTab /> },
                { path: "estoque/movimentacoes", element: <StockMovementsTab /> },
                { path: "estoque/sem-saldo", element: <StockShortfallsTab /> },
                { path: "estoque/inventario", element: <StockInventoryTab /> },
                { path: "estoque/transferencias", element: <StockTransfersTab /> },
                { path: "estoque/alertas", element: <StockAlertsTab /> },
                { path: "estoque/relatorios", element: <StockReportsTab /> },
              ],
            },
            { path: "acompanhamento", element: <FollowupPage /> },
            { path: "acompanhamento/regua", element: <FollowupRulesPage /> },
            { path: "retencao", element: <Navigate to="/acompanhamento" replace /> },
            { path: "configuracoes", element: <SettingsPage /> },
            { path: "configuracoes/faturamento", element: <BillingProfilePage /> },
            // Volta do checkout de cartão do Asaas (success | cancel | expired): mesma tela de faturamento.
            { path: "configuracoes/faturamento/checkout/:result", element: <BillingProfilePage /> },
            { path: "configuracoes/equipe", element: <TeamAdminPage /> },
            { path: "configuracoes/unidades", element: <UnitsPage /> },
            { path: "configuracoes/disciplinas", element: <DisciplinesAdminPage /> },
            { path: "configuracoes/jornada", element: <JourneyColumnsAdminPage /> },
            { path: "configuracoes/auditoria", element: <ReportAuditPage /> },
            { path: "configuracoes/pre-consulta", element: <PreConsultaSettingsPage /> },
            { path: "configuracoes/whatsapp", element: <WhatsAppSettingsPage /> },
            { path: "configuracoes/agenda-online", element: <AgendaOnlineSettingsPage /> },
            { path: "configuracoes/modelos-prontuario", element: <ClinicalTemplatesPage /> },
            { path: "configuracoes/modelos-exame", element: <ExamTemplatesPage /> },
            { path: "configuracoes/cartilhas", element: <ClinicLibraryPage /> },
            { path: "configuracoes/modelos-documento", element: <PatientDocTemplatesPage /> },
            { path: "relatorios/lote", element: <BatchReportPage /> },
            { path: "*", element: <NotFoundPage /> },
          ],
        },
      ],
    },
  ],
  {
    future: {
      v7_relativeSplatPath: true,
    },
  },
);
