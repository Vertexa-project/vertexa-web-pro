// Quadro #2569 — Memed: carregamento ÚNICO do script e dos listeners (boas práticas da Memed: id fixo, guard getElementById, listeners 1x dentro de core:moduleInit).
// O token vem da edge function; o script só é injetado uma vez por página. Trocar de paciente = só setPaciente + module.show().
import { MemedApiError } from "@/lib/domain/memed";

export const MEMED_SCRIPT_ID = "memed-prescricao-script";
export const MEMED_MODULE = "plataforma.prescricao";
const INIT_TIMEOUT_MS = 20_000;
export const WORKPLACE_WAIT_MS = 3_000;

interface MdHubApi {
  command: { send: (module: string, command: string, payload?: unknown) => Promise<unknown> };
  event: { add: (name: string, cb: (payload: unknown) => void) => void };
  module: { show: (name: string) => Promise<unknown> };
}
declare global {
  interface Window {
    MdHub?: MdHubApi;
    MdSinapsePrescricao?: { event: { add: (name: string, cb: (m: { name?: string; moduleName?: string }) => void) => void } };
  }
}

export interface MemedHandlers { onPrinted: (prescription: unknown) => void; onDeleted: (prescriptionId: string | number) => void }
let handlers: MemedHandlers | null = null;
let loadedToken: string | null = null;
let ready: Promise<void> | null = null;
let listening = false;

/** Quem escuta os eventos agora (o último que abriu a Memed). Os listeners da Memed são registrados uma vez e chamam este. */
export function setMemedHandlers(h: MemedHandlers): void { handlers = h; }

export function loadMemed(opts: { token: string; scriptUrl: string }): Promise<void> {
  if (ready && document.getElementById(MEMED_SCRIPT_ID)) {
    return loadedToken === opts.token || loadedToken === null ? ready : Promise.reject(new MemedApiError("other_user"));
  }
  loadedToken = opts.token;
  ready = new Promise<void>((resolve, reject) => {
    const fail = (code: string) => { ready = null; listening = false; loadedToken = null; document.getElementById(MEMED_SCRIPT_ID)?.remove(); reject(new MemedApiError(code)); };
    const script = document.createElement("script");
    script.id = MEMED_SCRIPT_ID;
    script.type = "text/javascript";
    script.src = opts.scriptUrl;
    script.setAttribute("data-token", opts.token);
    const timer = window.setTimeout(() => fail("script_init"), INIT_TIMEOUT_MS);
    script.addEventListener("error", () => { window.clearTimeout(timer); fail("script_load"); });
    script.addEventListener("load", () => {
      const sdk = window.MdSinapsePrescricao;
      if (!sdk) { window.clearTimeout(timer); fail("script_load"); return; }
      sdk.event.add("core:moduleInit", (m) => {
        if (m?.name !== MEMED_MODULE) return;
        window.clearTimeout(timer);
        if (!listening) { // listeners da Memed uma única vez (a Memed duplica o evento se registrar de novo)
          listening = true;
          window.MdHub?.event.add("prescricaoImpressa", (p) => handlers?.onPrinted(p));
          window.MdHub?.event.add("prescricaoExcluida", (id) => handlers?.onDeleted(id as string | number));
        }
        resolve();
      });
    });
    document.head.appendChild(script);
  });
  return ready;
}

export interface MemedOpenInput {
  patient: Record<string, unknown>;
  workplace: { local_name: string; cnes?: string };
}
/** setPaciente (idExterno único e estável) → setWorkplace (clínica) → abre o módulo. Sem reinjetar o script. */
export async function openMemed(i: MemedOpenInput): Promise<void> {
  const hub = window.MdHub;
  if (!hub) throw new MemedApiError("script_init");
  await hub.command.send(MEMED_MODULE, "setPaciente", i.patient);
  // setWorkplace só imprime o local na receita: a Memed não responde sem CNES (timeout de ~20 s). Não pode segurar a abertura do módulo.
  await Promise.race([
    hub.command.send(MEMED_MODULE, "setWorkplace", i.workplace).catch(() => undefined),
    new Promise((r) => window.setTimeout(r, WORKPLACE_WAIT_MS)),
  ]);
  await hub.module.show(MEMED_MODULE);
}
