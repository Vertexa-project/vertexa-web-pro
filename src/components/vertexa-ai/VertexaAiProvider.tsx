import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { VertexaAiPanel } from "./VertexaAiPanel";
import { VertexaAiContext, type VertexaAiContextValue } from "./vertexa-ai-context";
import { useCurrentProfessionalName } from "@/hooks/useCurrentProfessional";
import { useFinContext } from "@/hooks/useFin";
import { usePatient } from "@/hooks/usePatients";
import { askVertexaAi, friendlyAiError, resolveVertexaDraft } from "@/lib/api/vertexaAi";
import { shortName } from "@/lib/domain/format";
import {
  applyDraftAction,
  assistantMessage,
  contextLabel,
  hasClinicalAccess,
  hourBR,
  introMessage,
  patchDraft,
  pushMessage,
  screenFromLocation,
  stashMessageDraft,
  type ChatMessage,
  type DraftAction,
} from "@/lib/domain/vertexaAi";
import { cn } from "@/lib/utils";

let seq = 0;
const nextId = () => `m${Date.now().toString(36)}${(seq += 1)}`;

/** Painel da Vertexa IA: um por sessão do app, disponível em todas as telas autenticadas. */
export function VertexaAiProvider({ children }: { children: ReactNode }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { data: professionalName } = useCurrentProfessionalName();
  const screen = useMemo(() => screenFromLocation(pathname, search), [pathname, search]);
  const { data: patient } = usePatient(screen.patientId ?? "");
  const contextText = contextLabel(screen, patient?.profile?.full_name ?? null);

  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const [mode, setMode] = useState<"demo" | "openai" | null>(null);
  const screenRef = useRef(screen);
  const contextRef = useRef(contextText);
  screenRef.current = screen;
  contextRef.current = contextText;
  const busy = useRef(false);
  // Pedido que espera o nome do paciente: a resposta "Mariana" completa o "Preparar retorno" (achado D290).
  const awaiting = useRef<"resumo_retorno" | "rascunho_mensagem" | null>(null);

  const ask = useCallback(async (text: string) => {
    const t = text.trim();
    if (!t || busy.current) return;
    busy.current = true;
    const ctxText = contextRef.current;
    setMessages((m) => pushMessage(m, { id: nextId(), role: "user", text: t, context: ctxText }));
    setPending(true);
    try {
      const res = await (awaiting.current ? askVertexaAi(t, screenRef.current, awaiting.current) : askVertexaAi(t, screenRef.current));
      awaiting.current = res.needs ?? null;
      setMode(res.mode);
      setMessages((m) => pushMessage(m, assistantMessage(nextId(), res, ctxText)));
    } catch (e) {
      const text = friendlyAiError(e instanceof Error ? e.message : "");
      setMessages((m) => pushMessage(m, { id: nextId(), role: "assistant", text, context: ctxText, error: true }));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, []);

  const openWith = useCallback(
    (prompt?: string) => {
      setOpen(true);
      if (prompt) void ask(prompt);
    },
    [ask],
  );

  const actOnDraft = useCallback(
    (messageId: string, action: DraftAction, editedText?: string) => {
      const msg = messages.find((m) => m.id === messageId);
      if (!msg?.draft) return;
      const base = editedText != null ? { ...msg.draft, text: editedText } : msg.draft;
      const { view, effect } = applyDraftAction(base, action);
      setMessages((list) => patchDraft(list, messageId, view));
      if (action === "usar") void resolveVertexaDraft(msg.requestId, "usado");
      if (action === "descartar") void resolveVertexaDraft(msg.requestId, "descartado");
      // "Usar" só ENTREGA o texto ao profissional (copiar / campo de resposta). Nada é salvo nem enviado aqui.
      if (effect.type === "preencher_mensagem") {
        stashMessageDraft(effect.patientId, effect.text);
        setOpen(false);
        navigate(effect.to);
      } else if (effect.type === "copiar_e_abrir") {
        // O painel fecha ao abrir a ficha, então a confirmação precisa aparecer fora dele (achado D281).
        const { to } = effect;
        const copy = navigator.clipboard ? navigator.clipboard.writeText(effect.text) : Promise.reject(new Error("sem área de transferência"));
        void copy.then(
          () => { if (to) setNotice({ ok: true, text: "Resumo copiado. Cole onde quiser." }); },
          () => setNotice({ ok: false, text: "Não consegui copiar. Abra a Vertexa IA de novo e copie o texto pelo rascunho." }),
        );
        if (effect.to) {
          setOpen(false);
          navigate(effect.to);
        }
      }
    },
    [messages, navigate],
  );

  // ⌘K / Ctrl+K abre e fecha o painel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { access, isLoading: accessLoading } = useFinContext();
  // enquanto o papel não chega, nada de atalho clínico (não pisca botão que a recepção não pode usar)
  const clinical = !accessLoading && hasClinicalAccess(access.isAdmin, access.roles.map((r) => r.role));
  const intro = useMemo(
    () => introMessage(shortName(professionalName), contextText, hourBR(), clinical),
    [professionalName, contextText, clinical],
  );

  const value: VertexaAiContextValue = useMemo(
    () => ({ open, setOpen, openWith, screen, contextText, messages, pending, ask, actOnDraft, mode }),
    [open, openWith, screen, contextText, messages, pending, ask, actOnDraft, mode],
  );

  return (
    <VertexaAiContext.Provider value={value}>
      {children}
      <VertexaAiPanel intro={intro} clinical={clinical} />
      {notice ? (
        <p
          role="status"
          data-testid="vertexa-aviso"
          className={cn(
            "fixed inset-x-4 top-4 z-[60] mx-auto w-fit max-w-[calc(100vw-2rem)] rounded-lg border bg-card px-4 py-3 text-sm font-medium shadow-elevated",
            notice.ok ? "text-success" : "text-danger",
          )}
        >
          {notice.text}
        </p>
      ) : null}
    </VertexaAiContext.Provider>
  );
}
