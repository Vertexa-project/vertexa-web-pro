import { useEffect, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { AlertTriangle, AtSign, Bot, CornerUpLeft, Loader2, MessageSquare, Paperclip, Send, X } from "lucide-react";

import { ChatAttachment } from "@/components/chat/ChatAttachment";
import { ChatReplyQuote } from "@/components/chat/ChatReplyQuote";
import { MentionPicker } from "@/components/chat/MentionPicker";
import { SendReminderDialog } from "@/components/comms/SendReminderDialog";
import { EmptyState } from "@/components/feedback/EmptyState";
import { ErrorState } from "@/components/feedback/ErrorState";
import { LoadingState } from "@/components/feedback/LoadingState";
import { PageHeader } from "@/components/PageHeader";
import { StatusBadge } from "@/components/status/StatusBadge";
import { ProfileAvatarUrlScope } from "@/components/avatar/ProfileAvatarUrlScope";
import { ProfilePhoto } from "@/components/avatar/ProfilePhoto";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  useChannelProfessionals,
  useChatThread,
  useMarkMentionsRead,
  useSendChatMessage,
  useUnreadMentions,
} from "@/hooks/useChat";
import { useCurrentProfessional } from "@/hooks/useCurrentProfessional";
import { useDisciplinesList } from "@/hooks/useDisciplines";
import { useListPatients } from "@/hooks/usePatients";
import { chatStageOf } from "@/lib/api/chat";
import { CHAT_ATTACHMENT_MIME, hasChatAttachment, validateChatAttachment } from "@/lib/domain/chatAttachment";
import { mentionFailureMessage } from "@/lib/domain/chatMention";
import { indexById, quotedPreview, resolveQuote } from "@/lib/domain/chatReply";
import { mentionableProfessionals, mentionsProfile, namesByProfileId } from "@/lib/domain/chatTeam";
import { formatRelative } from "@/lib/domain/format";
import { clearMessageDraft, DRAFT_SEM_PACIENTE, peekMessageDraft } from "@/lib/domain/vertexaAi";
import {
  STAFF_ACCESS_REVOKED_DESCRIPTION,
  STAFF_ACCESS_REVOKED_TITLE,
} from "@/lib/domain/staffNotifications";
import { cn } from "@/lib/utils";
import type { ChannelProfessional, ChatMessageView, PatientListItem } from "@/types/db";

interface SavedDraft { text: string; fromAi: boolean }
const NO_DRAFT: SavedDraft = { text: "", fromAi: false };

interface ThreadProps {
  patient: PatientListItem;
  /** Texto que ficou no campo desta conversa antes de a pessoa abrir outra. */
  saved: SavedDraft;
  onSave: (d: SavedDraft) => void;
  /** Texto da Vertexa IA sem paciente, à espera de uma conversa em que dê para escrever. */
  pendingText: string;
  onPendingTaken: () => void;
}

/** Fora da equipe não dá para conversar, mas o lembrete da clínica segue a regra da Secretária (Quadro #2660, D293). */
function ReminderFor({ patient, onClose }: { patient: PatientListItem; onClose: () => void }) {
  const { data: me } = useCurrentProfessional();
  return <SendReminderDialog patientId={patient.id} patientName={patient.profile?.full_name ?? "Paciente"} clinicId={me?.clinicId ?? null} source="manual" onClose={onClose} />;
}

function Thread({ patient, saved, onSave, pendingText, onPendingTaken }: ThreadProps) {
  const { data, isLoading, isError, error, refetch } = useChatThread(patient.id);
  const sendMessage = useSendChatMessage(patient.id, () => onSave(NO_DRAFT));
  const readOnly = Boolean(data?.actingProfileId) && data?.canWrite === false;
  // Sem profissional atuante resolvido não há remetente válido; fora da conversa o banco recusa o envio.
  const canSend = Boolean(data?.actingProfileId) && !readOnly;
  const { data: mentions } = useUnreadMentions();
  const { mutate: markRead } = useMarkMentionsRead();
  // Rascunho vindo da Vertexa IA ("Usar em Mensagens"): preenche o campo, nunca envia.
  // location.key: o painel pode pedir a conversa que já está aberta.
  const { key: locationKey } = useLocation();
  const [reminding, setReminding] = useState(false);
  const [draft, setDraft] = useState(saved.text);
  const [fromAi, setFromAi] = useState(saved.fromAi);
  const saveRef = useRef(onSave);
  saveRef.current = onSave;
  useEffect(() => {
    saveRef.current({ text: draft, fromAi });
  }, [draft, fromAi]);
  const takenRef = useRef(onPendingTaken);
  takenRef.current = onPendingTaken;
  useEffect(() => {
    if (!canSend) return; // em conversa só de leitura o texto não entra no campo bloqueado
    const own = peekMessageDraft(patient.id);
    const text = own || pendingText;
    if (!text) return;
    setDraft(text);
    setFromAi(true);
    if (own) clearMessageDraft(patient.id);
    else takenRef.current();
  }, [patient.id, locationKey, canSend, pendingText]);

  // A conversa abre na última mensagem, e a que acabou de ser enviada fica à vista.
  const listRef = useRef<HTMLDivElement>(null);
  const lastMessageId = data?.messages?.[data.messages.length - 1]?.id;
  const atEnd = useRef(true);
  const toEnd = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  useEffect(() => {
    atEnd.current = true;
    toEnd();
  }, [lastMessageId, isLoading]);
  // O campo cresce com o texto e os avisos ocupam espaço: quem estava no fim continua vendo a última mensagem.
  useEffect(() => {
    const el = listRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => {
      if (atEnd.current) toEnd();
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, [isLoading, isError]);
  const [file, setFile] = useState<File | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mention, setMention] = useState<ChannelProfessional | null>(null);
  const [replyTo, setReplyTo] = useState<ChatMessageView | null>(null);
  const [mentionWarning, setMentionWarning] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const patientName = patient.profile?.full_name ?? "Paciente";

  const channelId = data?.channelId;
  const actingProfileId = data?.actingProfileId ?? null;
  const unreadForPatient = mentions?.byPatient[patient.id] ?? 0;

  // ⚠️ DUAS PERGUNTAS, DUAS CHAMADAS (WP-FRONT-2bii-A item 2). Até aqui as duas dividiam UMA
  // chamada, e isso não sobrevive à desativação de profissional: a mesma lista servia para
  // "quem posso marcar" e para "quem escreveu isto", que passam a ter respostas diferentes.
  //   rosterQuery  (false) → SELETOR DE @: só quem participa do canal AGORA.
  //   authorsQuery (true)  → NOME DO AUTOR: roster ∪ autores das mensagens, para o histórico não
  //                          perder a autoria de quem saiu.
  // Carregadas junto da conversa — não só ao abrir o seletor — porque o botão de @ precisa
  // responder na hora e o nome do autor aparece na primeira bolha.
  const rosterQuery = useChannelProfessionals(channelId, false);
  const authorsQuery = useChannelProfessionals(channelId, true);
  // Rótulos de disciplina vêm do BANCO (public.disciplines), não hardcodados na UI.
  const { data: disciplines } = useDisciplinesList();
  const labelByCode = new Map((disciplines ?? []).map((d) => [d.code, d.label]));
  // O próprio profissional sai da lista: marcar a si mesmo só acenderia o próprio badge.
  const mentionable = mentionableProfessionals(rosterQuery.data, actingProfileId);

  // Ao abrir uma conversa com menções pendentes, marca como lidas (limpa o badge).
  // É o MESMO caminho de leitura de sempre (item 5 manda reusar, e não abrir um segundo).
  useEffect(() => {
    if (channelId && unreadForPatient > 0) markRead(channelId);
  }, [channelId, unreadForPatient, markRead]);

  // Trocar de conversa não pode carregar marcação, citação nem aviso da conversa anterior.
  useEffect(() => {
    setMention(null);
    setReplyTo(null);
    setMentionWarning(null);
    setPickerOpen(false);
  }, [patient.id]);

  if (isLoading) return <LoadingState />;
  // DOIS modos de falha distintos. Antes, os dois viravam o mesmo "Não foi possível carregar",
  // o que fez o 42501 da CRIAÇÃO do canal parecer problema de histórico.
  if (isError) {
    return chatStageOf(error) === "messages" ? (
      <ErrorState
        title="Não foi possível carregar as mensagens"
        description="A conversa foi aberta, mas o histórico não veio. Tente novamente."
        onRetry={() => refetch()}
      />
    ) : (
      <ErrorState
        title="Não foi possível abrir a conversa"
        description="Não conseguimos abrir ou criar a conversa com este paciente. Verifique se você continua vinculado a ele e tente novamente."
        onRetry={() => refetch()}
      />
    );
  }

  const messages = data?.messages ?? [];
  const blockedAiText = readOnly ? peekMessageDraft(patient.id) : "";
  const hasContent = draft.trim().length > 0 || file !== null;

  // Índice para a citação. A lista carrega o canal INTEIRO (sem paginação), então a mensagem
  // citada está sempre aqui — a degradação existe para o caso em que não estiver, não como enfeite.
  const byId = indexById(messages);
  /**
   * Autor exibido. Remetente do profissional = nome da clínica/profissional, NUNCA "Vertexa".
   *
   * ⚠️ POR QUE O `sender_name` NÃO BASTA: o embed `profiles` do remetente chega NULO quando quem
   * escreveu é um COLEGA — `profiles_select` é `private.can_see_profile(id)`, e nenhum dos seus 4
   * ramos (sou eu / é paciente que alcanço / sou admin da clínica dele / eu sou a paciente) cobre
   * "colega da mesma clínica". Verificado em produção. A bolha caía para o genérico "Profissional".
   *
   * A RPC `channel_professionals` já devolve nome de TODOS os participantes profissionais — e,
   * com `p_include_message_authors = true`, também de quem AUTOROU mensagem e não está mais no
   * roster. É de lá que o nome vem, sem nenhuma leitura nova.
   *
   * `authorOf` continua sendo UM lugar só, servindo a bolha E a citação: as duas nunca podem
   * discordar sobre a mesma pessoa. O que mudou é que ele passa a beber SÓ da lista com autores
   * (`authorsQuery`) — nunca da lista do seletor, que é propositalmente mais curta.
   */
  const nameByProfile = namesByProfileId(authorsQuery.data ?? []);
  const authorOf = (m: ChatMessageView) =>
    m.sender_role === "patient"
      ? patientName
      : m.sender_name
        ?? (m.sender_profile_id ? nameByProfile.get(m.sender_profile_id) : null)
        ?? "Profissional";

  const handleSend = () => {
    const body = draft.trim();
    if ((!body && !file) || !data?.channelId || !data.actingProfileId || !canSend || sendMessage.isPending) return;
    // Guardado ANTES do envio: o estado é limpo no sucesso e o aviso precisa do nome de quem o
    // profissional TENTOU marcar.
    const marked = mention;
    sendMessage.mutate(
      {
        channelId: data.channelId,
        senderProfileId: data.actingProfileId,
        body: body || null,
        file,
        mentionedProfileId: marked?.profileId ?? null,
        // Vai cru: a FK COMPOSTA (reply_to_message_id, channel_id) é quem garante o mesmo canal.
        replyToMessageId: replyTo?.id ?? null,
      },
      {
        onError: (err) => {
          // Recusa de permissão: relê a conversa para a tela passar a dizer que é só leitura.
          if (isDenied(err)) void refetch();
        },
        onSuccess: (result) => {
          setFromAi(false);
          setDraft("");
          setFile(null);
          setAttachError(null);
          setMention(null);
          setReplyTo(null);
          setPickerOpen(false);

          // A MENSAGEM ENTROU. Se só a marcação falhou, o texto diz isso e nada mais — não manda
          // tentar de novo (reenviar duplicaria) e não culpa quem escreveu.
          if (result.mentionFailed && marked) {
            setMentionWarning(mentionFailureMessage(marked.name, result.mentionFailureReason ?? "unknown"));
            // A lista que ele usou está VELHA — foi ela que ofereceu alguém que já saiu. É o
            // ROSTER que precisa ser recarregado (a lista de autores não oferece marcação).
            void rosterQuery.refetch();
          } else {
            setMentionWarning(null);
          }
        },
      },
    );
  };

  const handlePickFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] ?? null;
    e.target.value = ""; // permite re-selecionar o mesmo arquivo
    if (!picked) return;
    const invalid = validateChatAttachment(picked); // valida tipo/tamanho ANTES do upload
    if (invalid) {
      setAttachError(invalid);
      setFile(null);
      return;
    }
    setAttachError(null);
    setFile(picked);
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 border-b px-5 py-3">
        <ProfilePhoto
          name={patientName}
          avatarPath={patient.profile?.avatar_path}
          legacyUrl={patient.profile?.avatar_url}
          className="h-9 w-9"
        />
        <div className="min-w-0">
          <p className="font-medium text-foreground">{patientName}</p>
          <p className="text-xs text-muted-foreground">Conversa com o paciente</p>
        </div>
      </div>

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5" data-testid="chat-mensagens">
        {messages.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">
            Nenhuma mensagem nesta conversa ainda.
          </p>
        ) : (
          messages.map((m) => {
            const fromPatient = m.sender_role === "patient";
            const author = authorOf(m);
            // Citação resolvida contra a própria lista. `null` = não é resposta; found=false =
            // degradou para "Mensagem original indisponível" (nunca quebra, nunca some).
            const quote = resolveQuote(m, byId, authorOf);
            const mentionsMe = mentionsProfile(m, actingProfileId);
            return (
              <div key={m.id} className={cn("flex flex-col", fromPatient ? "items-start" : "items-end")}>
                <span className="mb-1 text-xs text-muted-foreground">{author}</span>
                <div
                  className={cn(
                    "max-w-[80%] space-y-2 rounded-lg px-3 py-2 text-sm",
                    fromPatient ? "bg-muted text-foreground" : "bg-primary/10 text-foreground",
                    // Item 5 — destaque de quem foi marcado. Anel + faixa; não é só cor (contraste).
                    mentionsMe && "ring-2 ring-primary ring-offset-1 ring-offset-background",
                  )}
                >
                  {mentionsMe ? (
                    <p className="flex items-center gap-1 text-xs font-medium text-primary">
                      <AtSign className="h-3 w-3" aria-hidden />
                      Você foi marcado nesta mensagem
                    </p>
                  ) : null}
                  {quote ? <ChatReplyQuote quote={quote} /> : null}
                  {/* body é ANULÁVEL: mensagem só-anexo não tem texto. */}
                  {m.body ? <p className="whitespace-pre-wrap">{m.body}</p> : null}
                  {hasChatAttachment(m) ? (
                    <ChatAttachment
                      path={m.attachment_path as string}
                      name={m.attachment_name}
                      mime={m.attachment_mime}
                      size={m.attachment_size}
                      align={fromPatient ? "start" : "end"}
                    />
                  ) : null}
                </div>
                <div className="mt-1 flex items-center gap-2">
                  <time dateTime={m.created_at} className="text-xs text-muted-foreground">
                    {formatRelative(m.created_at)}
                  </time>
                  <button
                    type="button"
                    onClick={() => setReplyTo(m)}
                    disabled={!canSend}
                    className="flex items-center gap-1 rounded text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    aria-label={`Responder à mensagem de ${author}`}
                  >
                    <CornerUpLeft className="h-3 w-3" aria-hidden />
                    Responder
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="border-t p-3">
        {/* Aviso da MENÇÃO que não entrou. Fica na tela até ser fechado — não é toast: some antes
            de ser lido e o profissional acharia que marcou alguém que não foi marcado. */}
        {mentionWarning ? (
          <div
            className="mb-2 flex items-start gap-2 rounded-md border border-diet/40 bg-diet-bg px-2.5 py-2 text-xs text-diet"
            role="status"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1">{mentionWarning}</span>
            <button
              type="button"
              onClick={() => setMentionWarning(null)}
              className="shrink-0 rounded p-0.5 hover:text-diet focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Fechar aviso"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {/* Mensagem que está sendo respondida (chip com cancelar) */}
        {replyTo ? (
          <div className="mb-2 flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
            <CornerUpLeft className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-foreground">
              Respondendo a {authorOf(replyTo)}: {quotedPreview(replyTo, 60)}
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              disabled={sendMessage.isPending}
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Cancelar resposta"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {/* Profissional marcado (chip com remover) */}
        {mention ? (
          <div className="mb-2 flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
            <AtSign className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-foreground">Marcando {mention.name}</span>
            <button
              type="button"
              onClick={() => setMention(null)}
              disabled={sendMessage.isPending}
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Remover marcação"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {/* Anexo selecionado (chip com remover) */}
        {file ? (
          <div className="mb-2 flex items-center gap-2 rounded-md border bg-muted/40 px-2.5 py-1.5 text-xs">
            <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-foreground">{file.name}</span>
            <button
              type="button"
              onClick={() => setFile(null)}
              disabled={sendMessage.isPending}
              className="shrink-0 rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label="Remover anexo"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}
        {attachError ? (
          <p className="mb-2 text-xs text-destructive" role="alert">
            {attachError}
          </p>
        ) : null}

        {readOnly && reminding ? <ReminderFor patient={patient} onClose={() => setReminding(false)} /> : null}
        {readOnly ? (
          <p className="mb-2 rounded-md border bg-muted/40 px-2.5 py-2 text-xs text-foreground" role="status">
            Só leitura: você não está na equipe deste paciente, por isso não pode escrever aqui. Para conversar, é preciso
            entrar na equipe dele (na ficha do paciente). Um lembrete você pode enviar agora:
            <Button type="button" size="sm" variant="outline" className="mt-2 flex bg-background" onClick={() => setReminding(true)}>
              <Send className="h-4 w-4" aria-hidden />
              Enviar lembrete
            </Button>
            {blockedAiText ? <span className="mt-1 block whitespace-pre-line break-words">Texto da Vertexa IA, não enviado: “{blockedAiText}”</span> : null}
            {pendingText && !blockedAiText ? (
              <span className="mt-2 block whitespace-pre-line break-words">
                O rascunho da Vertexa IA não entra nesta conversa e não foi enviado: “{pendingText}”. Ele continua guardado: escolha a conversa de um
                paciente da sua equipe.
              </span>
            ) : null}
          </p>
        ) : fromAi && draft ? (
          <p className="mb-2 rounded-md bg-success/10 px-2.5 py-1.5 text-xs font-medium text-success" role="status">
            Texto da Vertexa IA no campo. Revise antes de enviar: nada foi enviado.
          </p>
        ) : null}
        {sendMessage.isError ? (
          <p className="mb-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-xs text-destructive" role="alert">
            {isDenied(sendMessage.error)
              ? "A mensagem não foi enviada: você não tem permissão para escrever nesta conversa. O texto continua no campo."
              : `A mensagem não foi enviada. O texto continua no campo. Verifique a conexão${file ? " ou o arquivo" : ""} e tente novamente.`}
          </p>
        ) : null}

        <div className="flex flex-wrap items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept={CHAT_ATTACHMENT_MIME.join(",")}
            className="hidden"
            onChange={handlePickFile}
            aria-hidden
            tabIndex={-1}
          />
          <Button
            variant="outline"
            size="icon"
            onClick={() => fileInputRef.current?.click()}
            disabled={!canSend || sendMessage.isPending}
            title="Anexar arquivo (PDF ou imagem)"
            aria-label="Anexar arquivo"
          >
            <Paperclip className="h-4 w-4" />
          </Button>

          {/* Seletor de @ — o painel abre SEMPRE que o botão é clicado, inclusive para mostrar
              erro. Nunca "o @ não faz nada". */}
          <div
            className="relative"
            onKeyDown={(e) => {
              if (e.key === "Escape" && pickerOpen) {
                e.stopPropagation();
                setPickerOpen(false);
              }
            }}
          >
            <Button
              variant="outline"
              size="icon"
              onClick={() => setPickerOpen((open) => !open)}
              disabled={!canSend || sendMessage.isPending}
              title="Marcar um profissional"
              aria-label="Marcar um profissional"
              aria-expanded={pickerOpen}
            >
              <AtSign className="h-4 w-4" />
            </Button>
            {pickerOpen ? (
              <MentionPicker
                professionals={mentionable}
                isLoading={rosterQuery.isPending}
                isError={rosterQuery.isError}
                onRetry={() => void rosterQuery.refetch()}
                onPick={(p) => {
                  setMention(p);
                  setPickerOpen(false);
                }}
                labelByCode={labelByCode}
              />
            ) : null}
          </div>
          {/* No celular o campo ocupa a linha inteira, para dar para revisar o texto antes de enviar. */}
          <Textarea
            className="order-first max-h-40 min-h-10 basis-full resize-none sm:order-none sm:min-w-0 sm:flex-1 sm:basis-0"
            rows={draft.length > 120 ? 5 : draft.length > 40 || draft.includes("\n") ? 3 : 1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={canSend ? "Escreva uma mensagem…" : readOnly ? "Somente leitura" : "Sem profissional vinculado a esta conversa"}
            disabled={!canSend || sendMessage.isPending}
            aria-label="Mensagem"
          />
          <Button variant="outline" size="icon" disabled title="Responder com IA (em breve)" aria-label="Responder com IA">
            <Bot className="h-4 w-4" />
          </Button>
          <Button
            size="icon"
            className="ml-auto sm:ml-0"
            onClick={handleSend}
            disabled={!canSend || sendMessage.isPending || !hasContent}
            aria-label="Enviar"
          >
            {sendMessage.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">
          Você responde no lugar da clínica/profissional — sempre com um humano no controle.
        </p>
      </div>
    </div>
  );
}

/** Recusa da regra de acesso (RLS) no envio da mensagem ou do anexo. */
const isDenied = (err: unknown) => {
  const e = err as { code?: string; message?: string } | null;
  return e?.code === "42501" || /row-level security/i.test(e?.message ?? "");
};

export function MessagesPage() {
  const { data, isLoading, isError, refetch } = useListPatients();
  const { data: mentions } = useUnreadMentions();
  const [searchParams, setSearchParams] = useSearchParams();
  const { key: locationKey } = useLocation();
  const requestedPatient = searchParams.get("patient");
  const [selectedId, setSelectedId] = useState<string>("");
  // Texto digitado por conversa: trocar de paciente não apaga nem leva para o outro. Só na memória da tela.
  const drafts = useRef(new Map<string, SavedDraft>());

  // Rascunho da Vertexa IA sem paciente: ninguém é aberto sozinho; a pessoa escolhe a conversa.
  const [pendingText, setPendingText] = useState(() => peekMessageDraft(DRAFT_SEM_PACIENTE));
  useEffect(() => {
    const text = peekMessageDraft(DRAFT_SEM_PACIENTE);
    setPendingText(text);
    if (text && !requestedPatient) setSelectedId("");
  }, [locationKey, requestedPatient]);

  useEffect(() => {
    if (requestedPatient) setSelectedId(requestedPatient);
  }, [requestedPatient, locationKey]);

  useEffect(() => {
    if (!requestedPatient && !selectedId && data && data.length > 0 && !peekMessageDraft(DRAFT_SEM_PACIENTE)) {
      setSelectedId(data[0].id);
    }
  }, [data, selectedId, requestedPatient]);

  const openConversation = (id: string) => {
    // O texto pendente só sai do aviso quando entra num campo em que dá para escrever (ver Thread).
    setSelectedId(id);
    // Com ?patient= no endereço, ele acompanha a conversa escolhida.
    if (requestedPatient || pendingText) setSearchParams({ patient: id }, { replace: true });
  };

  const selected = data?.find((p) => p.id === selectedId) ?? null;
  const requestedUnavailable = Boolean(
    requestedPatient && data && !data.some((p) => p.id === requestedPatient),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Mensagens" description="Central de conversas com os seus pacientes." />

      {pendingText ? (
        <div className="rounded-md border bg-muted/40 px-4 py-3 text-sm" role="status">
          <p className="font-medium text-foreground">Escolha a conversa para colocar o texto da Vertexa IA no campo. Nada foi enviado.</p>
          <p className="mt-1 whitespace-pre-line break-words text-muted-foreground">“{pendingText}”</p>
          <Button
            variant="ghost"
            size="sm"
            className="mt-1"
            onClick={() => {
              clearMessageDraft(DRAFT_SEM_PACIENTE);
              setPendingText("");
            }}
          >
            Descartar texto
          </Button>
        </div>
      ) : null}

      {isLoading ? (
        <Skeleton className="h-[28rem] w-full" />
      ) : isError ? (
        <ErrorState onRetry={() => refetch()} />
      ) : !data || data.length === 0 ? (
        <EmptyState
          icon={requestedPatient ? AlertTriangle : MessageSquare}
          title={requestedPatient ? STAFF_ACCESS_REVOKED_TITLE : "Nenhuma conversa"}
          description={
            requestedPatient
              ? STAFF_ACCESS_REVOKED_DESCRIPTION
              : "As conversas com os seus pacientes aparecerão aqui."
          }
        />
      ) : (
        <ProfileAvatarUrlScope paths={(data ?? []).map((p) => p.profile?.avatar_path)}>
        <Card className="grid h-[80dvh] min-h-[36rem] grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden lg:h-[32rem] lg:min-h-0 lg:grid-cols-[320px_1fr] lg:grid-rows-1">
          <div className="max-h-36 overflow-y-auto border-b lg:max-h-none lg:border-b-0 lg:border-r">
            {(data ?? []).map((p) => {
              const name = p.profile?.full_name ?? "Sem nome";
              const mentionCount = mentions?.byPatient[p.id] ?? 0;
              return (
                <button
                  key={p.id}
                  onClick={() => openConversation(p.id)}
                  aria-pressed={p.id === selectedId}
                  aria-label={
                    mentionCount > 0
                      ? `Conversa com ${name}, ${mentionCount} menção(ões) não lida(s)`
                      : `Conversa com ${name}`
                  }
                  className={cn(
                    "flex w-full items-center gap-3 border-b px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                    p.id === selectedId && "bg-muted/60",
                  )}
                >
                  <ProfilePhoto
                    name={name}
                    avatarPath={p.profile?.avatar_path}
                    legacyUrl={p.profile?.avatar_url}
                    className="h-9 w-9"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-foreground">{name}</p>
                    <div className="mt-0.5">
                      <StatusBadge status={p.snapshot?.status} score={p.snapshot?.score} hasRecord={Boolean(p.lastActivityAt)} />
                    </div>
                  </div>
                  {mentionCount > 0 ? (
                    <Badge
                      tone="primary"
                      className="h-5 min-w-5 shrink-0 justify-center px-1.5 tabular-nums"
                      aria-hidden
                    >
                      {mentionCount > 99 ? "99+" : mentionCount}
                    </Badge>
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="min-h-0">
            {requestedUnavailable ? (
              <div className="flex h-full items-center justify-center p-4">
                <EmptyState
                  icon={AlertTriangle}
                  title={STAFF_ACCESS_REVOKED_TITLE}
                  description={STAFF_ACCESS_REVOKED_DESCRIPTION}
                  className="w-full border-0 bg-transparent py-10"
                />
              </div>
            ) : selected ? (
              <Thread
                key={selected.id}
                patient={selected}
                saved={drafts.current.get(selected.id) ?? NO_DRAFT}
                onSave={(d) => {
                  drafts.current.set(selected.id, d);
                }}
                pendingText={pendingText}
                onPendingTaken={() => {
                  clearMessageDraft(DRAFT_SEM_PACIENTE);
                  setPendingText("");
                }}
              />
            ) : (
              <div className="flex h-full items-center justify-center p-6">
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <MessageSquare className="h-4 w-4" />
                  Selecione uma conversa.
                </p>
              </div>
            )}
          </div>
        </Card>
        </ProfileAvatarUrlScope>
      )}
    </div>
  );
}
