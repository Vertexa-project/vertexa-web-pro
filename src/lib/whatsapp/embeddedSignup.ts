// Embedded Signup da Meta para COEXISTÊNCIA (Quadro #2577): o número continua no app WhatsApp Business do celular e passa a falar com a API.
// O SDK do Facebook é carregado por <script> só quando o cartão aparece (nunca no bundle). Aqui não há segredo: só App ID e config_id.
export const FB_SDK_URL = "https://connect.facebook.net/en_US/sdk.js";
export const FB_GRAPH_VERSION = "v23.0";

interface FbLoginResponse { authResponse?: { code?: string } | null; status?: string }
interface FbSdk {
  init(o: { appId: string; autoLogAppEvents: boolean; xfbml: boolean; version: string }): void;
  login(cb: (r: FbLoginResponse) => void, o: Record<string, unknown>): void;
}
declare global { interface Window { FB?: FbSdk; fbAsyncInit?: () => void } }

export interface EsResult { code: string; wabaId: string; phoneNumberId: string | null }
export type EsOutcome = { kind: "done"; result: EsResult } | { kind: "cancelled" } | { kind: "error"; message: string };

let sdkPromise: Promise<FbSdk> | null = null;
const initialized = new WeakSet<object>();

/** Carrega o SDK uma vez e inicia com o App ID. Sem rede/bloqueador: rejeita (a tela mostra erro e deixa tentar de novo). */
export function loadFbSdk(appId: string): Promise<FbSdk> {
  const init = (fb: FbSdk) => { if (!initialized.has(fb)) { initialized.add(fb); fb.init({ appId, autoLogAppEvents: true, xfbml: false, version: FB_GRAPH_VERSION }); } return fb; };
  if (window.FB) return Promise.resolve(init(window.FB)); // SDK já na página (ou outro cartão já carregou)
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise<FbSdk>((resolve, reject) => {
    window.fbAsyncInit = () => { if (window.FB) resolve(init(window.FB)); else reject(new Error("sdk")); };
    const s = document.createElement("script");
    s.src = FB_SDK_URL; s.async = true; s.defer = true; s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("sdk"));
    document.body.appendChild(s);
  });
  sdkPromise.catch(() => { sdkPromise = null; });
  return sdkPromise;
}

const fromFacebook = (origin: string): boolean => {
  try { const h = new URL(origin).hostname; return h === "facebook.com" || h.endsWith(".facebook.com"); } catch { return false; }
};

/** Mensagem do popup (postMessage) → evento do Embedded Signup, ou null se não for dele. JSON.parse protegido. */
export function parseEsMessage(e: { origin: string; data: unknown }): { event: string; data: Record<string, unknown> } | null {
  if (!fromFacebook(e.origin)) return null;
  let d: unknown = e.data;
  if (typeof d === "string") { try { d = JSON.parse(d); } catch { return null; } }
  if (typeof d !== "object" || d === null) return null;
  const o = d as Record<string, unknown>;
  if (o.type !== "WA_EMBEDDED_SIGNUP" || typeof o.event !== "string") return null;
  return { event: o.event, data: typeof o.data === "object" && o.data !== null ? (o.data as Record<string, unknown>) : {} };
}

const digits = (v: unknown): string | null => (typeof v === "string" || typeof v === "number") && /^\d{5,25}$/.test(String(v)) ? String(v) : null;

/** Abre o popup da Meta e resolve quando tiver code + waba_id (na coexistência a Meta costuma não mandar o número; o servidor acha pela conta) (ou cancelamento/erro). Chamar dentro do clique. */
export function startEmbeddedSignup(fb: FbSdk, configId: string): Promise<EsOutcome> {
  return new Promise<EsOutcome>((resolve) => {
    let code: string | null = null, waba: string | null = null, phone: string | null = null, finished = false;
    const end = (o: EsOutcome) => { if (finished) return; finished = true; window.removeEventListener("message", onMessage); resolve(o); };
    const check = () => { if (code && waba) end({ kind: "done", result: { code, wabaId: waba, phoneNumberId: phone } }); };
    function onMessage(e: MessageEvent) {
      const m = parseEsMessage(e);
      if (!m) return;
      if (m.event === "CANCEL") { end({ kind: "cancelled" }); return; }
      if (m.event === "FINISH" || m.event === "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
        waba = digits(m.data.waba_id); phone = digits(m.data.phone_number_id);
        if (!waba) { end({ kind: "error", message: "A Meta não devolveu a conta do WhatsApp. Tente conectar de novo." }); return; }
        check();
      }
    }
    window.addEventListener("message", onMessage);
    fb.login((r) => {
      const c = r?.authResponse?.code;
      if (!c) { if (!waba) end({ kind: "cancelled" }); return; }
      code = c; check();
    }, { config_id: configId, response_type: "code", override_default_response_type: true, extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" } });
  });
}
