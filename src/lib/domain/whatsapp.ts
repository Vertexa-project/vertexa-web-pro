// WhatsApp (API oficial da Meta) — regras puras da tela (Quadro #2577). A AUTORIDADE é do banco (papel + plano em cada RPC);
// aqui só se decide o que MOSTRAR e como explicar. Espelha supabase/functions/_shared/whatsapp (telefone, janela de 24 h).

export type WaStage = "novo" | "em_atendimento" | "agendou" | "virou_paciente" | "perdido";

export const WA_STAGES: { key: WaStage; label: string; tone: "info" | "primary" | "warning" | "success" | "muted" }[] = [
  { key: "novo", label: "Novo", tone: "info" },
  { key: "em_atendimento", label: "Em atendimento", tone: "primary" },
  { key: "agendou", label: "Agendou", tone: "warning" },
  { key: "virou_paciente", label: "Virou paciente", tone: "success" },
  { key: "perdido", label: "Perdido", tone: "muted" },
];

export const stageLabel = (s: string): string => WA_STAGES.find((x) => x.key === s)?.label ?? s;
export const stageTone = (s: string) => WA_STAGES.find((x) => x.key === s)?.tone ?? "muted";

/** Quem atende o WhatsApp: admin, Gestor e Recepção. Financeiro, Estoque e profissional clínico sem esses papéis não. */
export function canAttendWhatsapp(isAdmin: boolean, staffRoles: string[]): boolean {
  return isAdmin || staffRoles.includes("gestor") || staffRoles.includes("recepcao");
}

export const WA_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface WindowInfo { open: boolean; remainingMs: number; label: string }
/** Janela de atendimento de 24 h contada da última mensagem DA PESSOA. */
export function windowInfo(lastInboundAt: string | null | undefined, now: Date = new Date()): WindowInfo {
  if (!lastInboundAt) return { open: false, remainingMs: 0, label: "Sem mensagem da pessoa: só modelo aprovado." };
  const remainingMs = new Date(lastInboundAt).getTime() + WA_WINDOW_MS - now.getTime();
  if (remainingMs <= 0) return { open: false, remainingMs: 0, label: "Passaram 24 h desde a última mensagem da pessoa: só modelo aprovado." };
  const h = Math.floor(remainingMs / 3_600_000);
  const m = Math.floor((remainingMs % 3_600_000) / 60_000);
  return { open: true, remainingMs, label: h > 0 ? `Pode responder por mais ${h} h ${m} min.` : `Pode responder por mais ${m} min.` };
}

export function onlyDigits(v: string | null | undefined): string {
  return String(v ?? "").replace(/\D/g, "");
}

/** +55 41 99999-8888 (celular BR; o resto volta só com +). */
export function formatPhone(v: string | null | undefined): string {
  const d = onlyDigits(v);
  if (!d) return "";
  const n = (d.length === 12 || d.length === 13) && d.startsWith("55") ? d.slice(2) : d;
  const key = n.length === 10 && "6789".includes(n[2]) ? n.slice(0, 2) + "9" + n.slice(2) : n;
  if (key.length === 11 && (d.startsWith("55") || d.length <= 11)) return `+55 ${key.slice(0, 2)} ${key.slice(2, 7)}-${key.slice(7)}`;
  if (key.length === 10) return `+55 ${key.slice(0, 2)} ${key.slice(2, 6)}-${key.slice(6)}`;
  return `+${d}`;
}

export const leadTitle = (l: { display_name: string | null; patient_name?: string | null; wa_id: string }): string =>
  l.patient_name || l.display_name || formatPhone(l.wa_id) || "Contato";

export function messageStatusLabel(status: string, direction: "in" | "out"): string {
  if (direction === "in") return "";
  switch (status) {
    case "queued": return "Na fila";
    case "sending": return "Enviando…";
    case "sent": return "Enviada";
    case "delivered": return "Entregue";
    case "read": return "Lida";
    case "failed": return "Não enviada";
    case "uncertain": return "Envio incerto";
    default: return status;
  }
}

/** Texto da pessoa para cada motivo do servidor (hint) ou da função. Sem jargão. */
export function waErrorMessage(code: string | null | undefined): string {
  switch (code) {
    case "WA_FORBIDDEN": return "Seu perfil não atende o WhatsApp da clínica.";
    case "WA_ADMIN_ONLY": return "Só o administrador da clínica pode mudar a conexão do WhatsApp.";
    case "WA_PLAN_REQUIRED": return "O WhatsApp está disponível só no plano máximo do Vertexa.";
    case "WA_WINDOW_CLOSED": return "Passaram 24 h desde a última mensagem da pessoa. Envie um modelo aprovado.";
    case "WA_NOT_CONNECTED": return "O WhatsApp da clínica não está conectado. Confira em Configurações > WhatsApp.";
    case "feature_disabled": return "A conexão rápida ainda não foi liberada para o app Vertexa na Meta.";
    case "WA_PHONE_NOT_IN_WABA": return "Este número não pertence à conta do WhatsApp Business informada.";
    case "WA_PHONE_IN_USE": return "Este Phone Number ID já está ligado a outra clínica.";
    case "WA_BAD_PHONE_NUMBER_ID": return "Phone Number ID inválido: use só os números que aparecem na Meta.";
    case "WA_BAD_WABA_ID": return "WABA ID inválido: use só os números que aparecem na Meta.";
    case "WA_BAD_APP_SECRET": return "App Secret inválido: confira se copiou a chave inteira (letras e números, sem espaço).";
    case "WA_BAD_TOKEN": return "Token inválido: cole o token permanente inteiro, sem espaço.";
    case "WA_LOST_REASON_REQUIRED": return "Diga o motivo para marcar como Perdido.";
    case "WA_BAD_ASSIGNEE": return "Essa pessoa não atende o WhatsApp. Escolha admin, Gestor ou Recepção.";
    case "WA_PATIENT_OTHER_CLINIC": return "Esse paciente é de outra clínica.";
    case "WA_BAD_NOTE": return "Escreva a nota antes de salvar.";
    case "WA_BAD_TEXT": return "Escreva a mensagem antes de enviar.";
    case "WA_TEXT_TOO_LONG": return "Texto grande demais para um envio só.";
    case "WA_TEMPLATE_VALUES": return "Preencha todas as variáveis do modelo.";
    case "WA_TEMPLATE_NOT_APPROVED": return "Este modelo não está aprovado nesta conta.";
    case "WA_INCOMPLETE": return "Preencha App Secret, token, Phone Number ID e WABA ID e salve antes de conferir.";
    case "WA_NOT_RETRYABLE": return "Esta mensagem não pode ser reenviada daqui (confira no celular antes).";
    case "media_unavailable": return "Não foi possível baixar a mídia da Meta agora. Tente de novo.";
    default: return "Não foi possível concluir. Tente de novo.";
  }
}

/** Endereço do webhook para colar na Meta. */
export function webhookUrl(supabaseUrl: string | null | undefined): string {
  return `${String(supabaseUrl ?? "").replace(/\/+$/, "")}/functions/v1/whatsapp-webhook`;
}

export const mask4 = (last4: string | null | undefined): string => (last4 ? `••••••••${last4}` : "");

export interface TutorialStep { title: string; body: string[]; link?: { label: string; href: string } }

/** Passo a passo do cadastro do número. Os nomes de tela são os da Meta (julho/2026); a tela da Meta muda, então o texto diz o que procurar. */
export const WA_TUTORIAL: TutorialStep[] = [
  {
    title: "Entre no painel de desenvolvedores da Meta",
    body: [
      "Use o Facebook de quem administra a empresa no Meta Business (o mesmo que gerencia o WhatsApp da clínica).",
      "Se pedir, aceite os termos de desenvolvedor e confirme o celular.",
    ],
    link: { label: "Abrir developers.facebook.com/apps", href: "https://developers.facebook.com/apps" },
  },
  {
    title: "Crie o app do tipo Empresa com WhatsApp",
    body: [
      "Clique em Criar app. Em tipo de app escolha Empresa (Business) e, nos produtos, adicione WhatsApp.",
      "Escolha o portfólio empresarial da clínica. Se não souber qual é, escolha o que tem o nome da clínica.",
    ],
  },
  {
    title: "Copie o App Secret",
    body: [
      "No app, abra Configurações do app > Básico. Em Chave secreta do app (App Secret) clique em Mostrar e confirme sua senha.",
      "Cole o valor no campo App Secret aqui ao lado. Ele serve para o Vertexa confirmar que a mensagem veio mesmo da Meta.",
    ],
  },
  {
    title: "Crie o token permanente (usuário do sistema)",
    body: [
      "Em Configurações do negócio > Usuários > Usuários do sistema, crie um usuário com função Admin e adicione o app a ele.",
      "Em Gerar novo token escolha o app, marque whatsapp_business_messaging e whatsapp_business_management e defina a validade como Nunca.",
      "Copie o token (ele aparece uma vez só) e cole no campo Token. Não use o token de 24 h do painel de testes: ele vence.",
    ],
    link: { label: "Abrir Meta Business Suite", href: "https://business.facebook.com/settings/system-users" },
  },
  {
    title: "Pegue o Phone Number ID e o WABA ID",
    body: [
      "No app, abra WhatsApp > Configuração da API. Escolha o número da clínica no campo De.",
      "Logo abaixo aparecem o Phone Number ID (ID do número de telefone) e o WhatsApp Business Account ID (WABA ID). Cole os dois aqui.",
      "O número precisa estar verificado e com forma de pagamento ativa na Meta para enviar mensagens reais.",
    ],
  },
  {
    title: "Salve e confira",
    body: [
      "Clique em Salvar. O Vertexa guarda os segredos em área privada: depois de salvar você só vê os 4 últimos caracteres.",
      "Em seguida clique em Conferir na Meta. Se der certo, aparece o número e o nome verificado, e o canal fica Conectado.",
    ],
  },
  {
    title: "Cadastre o webhook na Meta",
    body: [
      "No app, abra WhatsApp > Configuração > Webhook e clique em Editar. Cole a URL de retorno e o Verify Token que aparecem aqui ao lado.",
      "Clique em Verificar e salvar. Depois, em Campos do webhook, assine o campo messages.",
      "Confira que o app está inscrito na sua conta do WhatsApp (WABA): em WhatsApp > Configuração, o número deve mostrar o app como conectado.",
    ],
  },
  {
    title: "Teste",
    body: [
      "Mande uma mensagem de outro celular para o número da clínica. Ela deve aparecer em Relacionamento > WhatsApp como um contato Novo em poucos segundos.",
      "Se o app da Meta ainda estiver em modo de desenvolvimento, só números cadastrados como testadores recebem e enviam: publique o app (Ao vivo) antes de usar com pacientes.",
    ],
  },
];

/** Variáveis de um modelo: {{1}} ou {{nome}}, sem repetir. */
export function templateKeys(body: string): string[] {
  const out: string[] = [];
  for (const m of body.matchAll(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}
export function renderTemplatePreview(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_, k: string) => values[k] || `{{${k}}}`);
}

/** Dia da mensagem para os separadores da conversa (hoje, ontem ou data). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const same = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const y = new Date(now); y.setDate(y.getDate() - 1);
  if (same(d, now)) return "Hoje";
  if (same(d, y)) return "Ontem";
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" });
}
