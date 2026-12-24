import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";

/** Achados D270 (Quadro #2660): envio recusado sem aviso e rascunho da Vertexa IA que não chegava ao campo. */
const state = vi.hoisted(() => ({ canWrite: true, readOnlyIds: [] as string[], sendError: null as unknown, mutate: vi.fn() }));

vi.mock("@/hooks/useChat", () => ({
  useChannelProfessionals: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useChatThread: (id: string) => ({
    data: { channelId: `ch-${id}`, actingProfileId: "me", messages: [], canWrite: state.canWrite && !state.readOnlyIds.includes(id) },
    isLoading: false, isError: false, error: null, refetch: vi.fn(),
  }),
  useSendChatMessage: () => ({ mutate: state.mutate, isPending: false, isError: state.sendError !== null, error: state.sendError }),
  useUnreadMentions: () => ({ data: { byPatient: {} } }),
  useMarkMentionsRead: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/hooks/useDisciplines", () => ({ useDisciplinesList: () => ({ data: [] }) }));
vi.mock("@/hooks/useProfileAvatar", () => ({
  useSignedAvatarUrl: () => ({ data: undefined }),
  useProfileAvatarUrls: () => ({ data: new Map(), isLoading: false }),
  ProfileAvatarUrlScope: ({ children }: { children: React.ReactNode }) => children,
  ProfileAvatarUrlContext: { Provider: ({ children }: { children: React.ReactNode }) => children },
}));
const people = vi.hoisted(() =>
  [["pac-1", "Mariana Teste"], ["pac-2", "Camila Teste"]].map(([id, name]) => ({
    id, goal: null, profile: { full_name: name, email: null, avatar_url: null }, snapshot: null, professionals: [],
  })),
);
vi.mock("@/hooks/usePatients", () => ({ useListPatients: () => ({ data: people, isLoading: false, isError: false, refetch: vi.fn() }) }));

vi.mock("@/hooks/useCurrentProfessional", () => ({ useCurrentProfessional: () => ({ data: { id: "me", clinicId: "cli-1" } }) }));
vi.mock("@/components/comms/SendReminderDialog", () => ({
  SendReminderDialog: (p: { patientName: string; clinicId: string | null; onClose: () => void }) => <div role="dialog">{`Lembrete para ${p.patientName} em ${p.clinicId}`}<button onClick={p.onClose}>fechar</button></div>,
}));

const { MessagesPage } = await import("./MessagesPage");

function Go({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(to)}>ir</button>;
}
const show = (path: string, to = path) =>
  render(<MemoryRouter initialEntries={[path]}><Go to={to} /><MessagesPage /></MemoryRouter>);
const field = () => screen.getByLabelText("Mensagem") as HTMLInputElement;
const convo = (name: string) => screen.getByRole("button", { name: `Conversa com ${name}` });

describe("Mensagens · achados D270", () => {
  beforeEach(() => {
    state.canWrite = true;
    state.readOnlyIds = [];
    state.sendError = null;
    state.mutate.mockReset();
    sessionStorage.clear();
  });

  it("fora da equipe, o lembrete oferecido no Foco do dia pode ser enviado (D293)", () => {
    state.canWrite = false;
    show("/mensagens?patient=pac-2");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enviar lembrete" }));
    expect(screen.getByRole("dialog").textContent).toContain("Lembrete para Camila Teste em cli-1");
    fireEvent.click(screen.getByRole("button", { name: "fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("quem não está na conversa vê o motivo antes e não consegue escrever nem anexar", () => {
    state.canWrite = false;
    show("/mensagens?patient=pac-2");
    expect(screen.getByText(/Só leitura: você não está na equipe deste paciente/)).toBeTruthy();
    expect(field().disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Anexar arquivo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Enviar" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("envio recusado avisa em destaque, antes do campo, e o texto continua", () => {
    state.sendError = { code: "42501", message: 'new row violates row-level security policy for table "chat_messages"' };
    show("/mensagens?patient=pac-2");
    fireEvent.change(field(), { target: { value: "Oi!" } });
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toMatch(/não foi enviada: você não tem permissão/);
    expect(alert.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field().value).toBe("Oi!");
  });

  it("rascunho para a conversa já aberta entra no campo, sem enviar", () => {
    show("/mensagens?patient=pac-1");
    sessionStorage.setItem("vertexa-ai:draft:pac-1", "Oi, Mariana!");
    fireEvent.click(screen.getByText("ir"));
    expect(field().value).toBe("Oi, Mariana!");
    expect(screen.getByText(/Revise antes de enviar/)).toBeTruthy();
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it("rascunho sem paciente: ninguém é aberto sozinho; a conversa escolhida recebe o texto", () => {
    sessionStorage.setItem("vertexa-ai:draft:sem-paciente", "Oi! Tudo bem?");
    show("/mensagens");
    expect(screen.queryByLabelText("Mensagem")).toBeNull();
    expect(screen.getByText(/Escolha a conversa/)).toBeTruthy();
    fireEvent.click(convo("Camila Teste"));
    expect(field().value).toBe("Oi! Tudo bem?");
    expect(screen.queryByText(/Escolha a conversa/)).toBeNull();
    expect(sessionStorage.length).toBe(0);
    expect(state.mutate).not.toHaveBeenCalled();
  });

  it("trocar de conversa não leva o texto digitado para outro paciente, mesmo com ?patient=", () => {
    show("/mensagens?patient=pac-1");
    fireEvent.change(field(), { target: { value: "só para Mariana" } });
    fireEvent.click(convo("Camila Teste"));
    expect(convo("Camila Teste")).toHaveAttribute("aria-pressed", "true");
    expect(field().value).toBe("");
  });

  it("D274: conversa só de leitura não recebe o texto da IA; ele espera a próxima conversa", () => {
    state.readOnlyIds = ["pac-2"];
    sessionStorage.setItem("vertexa-ai:draft:sem-paciente", "Oi! Tudo bem?");
    show("/mensagens");
    fireEvent.click(convo("Camila Teste"));
    expect(field().value).toBe("");
    expect(screen.getByText(/Escolha a conversa/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Descartar texto" })).toBeTruthy();
    // A própria conversa bloqueada explica por que o rascunho não entrou (D298).
    expect(screen.getByText(/não entra nesta conversa e não foi enviado: “Oi! Tudo bem\?”/)).toBeTruthy();
    fireEvent.click(convo("Mariana Teste"));
    expect(field().value).toBe("Oi! Tudo bem?");
    expect(screen.queryByText(/Escolha a conversa/)).toBeNull();
    expect(screen.queryByText(/não entra nesta conversa/)).toBeNull();
  });

  it("D274: o texto não enviado continua na conversa dele quando a pessoa troca e volta", () => {
    show("/mensagens?patient=pac-1");
    fireEvent.change(field(), { target: { value: "só para Mariana" } });
    fireEvent.click(convo("Camila Teste"));
    expect(field().value).toBe("");
    fireEvent.click(convo("Mariana Teste"));
    expect(field().value).toBe("só para Mariana");
  });
});
