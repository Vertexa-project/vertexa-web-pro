// Quadro #2569 — carregamento único do script da Memed (jsdom não baixa script externo: os eventos load/error são disparados à mão).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ModuleCb = (m: { name?: string }) => void;
function fakeSdk() {
  const cbs: ModuleCb[] = [];
  const hubEvents: Record<string, (p: unknown) => void> = {};
  const hubAdd = vi.fn((n: string, cb: (p: unknown) => void) => { hubEvents[n] = cb; });
  const send = vi.fn(async () => undefined);
  const show = vi.fn(async () => undefined);
  window.MdSinapsePrescricao = { event: { add: (_n, cb) => { cbs.push(cb as ModuleCb); } } };
  window.MdHub = { command: { send }, event: { add: hubAdd }, module: { show } };
  return { cbs, hubAdd, hubEvents, send, show };
}
const scripts = () => document.querySelectorAll("#memed-prescricao-script");
const URL = "https://integrations.memed.com.br/modulos/plataforma.sinapse-prescricao/build/sinapse-prescricao.min.js";

describe("loader da Memed", () => {
  beforeEach(() => { vi.resetModules(); document.head.innerHTML = ""; });
  afterEach(() => { delete window.MdHub; delete window.MdSinapsePrescricao; });

  it("injeta o script UMA vez (id fixo, data-token) mesmo com várias aberturas; listeners só uma vez; abre com setPaciente → setWorkplace → show", async () => {
    const { loadMemed, openMemed, setMemedHandlers } = await import("./loader");
    const sdk = fakeSdk();
    const onPrinted = vi.fn(); const onDeleted = vi.fn();
    setMemedHandlers({ onPrinted, onDeleted });
    const p1 = loadMemed({ token: "tok", scriptUrl: URL });
    const p2 = loadMemed({ token: "tok", scriptUrl: URL });
    expect(scripts()).toHaveLength(1);
    const el = scripts()[0] as HTMLScriptElement;
    expect(el.src).toBe(URL);
    expect(el.getAttribute("data-token")).toBe("tok");
    el.dispatchEvent(new Event("load"));
    sdk.cbs.forEach((cb) => cb({ name: "outro.modulo" }));
    expect(sdk.hubAdd).not.toHaveBeenCalled();
    sdk.cbs.forEach((cb) => { cb({ name: "plataforma.prescricao" }); cb({ name: "plataforma.prescricao" }); });
    await Promise.all([p1, p2]);
    expect(sdk.hubAdd.mock.calls.map((c) => c[0])).toEqual(["prescricaoImpressa", "prescricaoExcluida"]);
    await loadMemed({ token: "tok", scriptUrl: URL }); // 3ª abertura: nada novo
    expect(scripts()).toHaveLength(1);
    sdk.hubEvents.prescricaoImpressa({ prescricao: { id: 1 } }); sdk.hubEvents.prescricaoExcluida(1);
    expect(onPrinted).toHaveBeenCalledWith({ prescricao: { id: 1 } });
    expect(onDeleted).toHaveBeenCalledWith(1);
    await openMemed({ patient: { idExterno: "vertexa-pac-1", nome: "P" }, workplace: { local_name: "Clínica" } });
    expect(sdk.send.mock.calls.map((c) => (c as unknown[])[1])).toEqual(["setPaciente", "setWorkplace"]);
    expect(sdk.show).toHaveBeenCalledWith("plataforma.prescricao");
  });

  it("erro ao carregar o script: rejeita com script_load, remove o elemento e permite tentar de novo", async () => {
    const { loadMemed } = await import("./loader");
    fakeSdk();
    const p = loadMemed({ token: "tok", scriptUrl: URL });
    scripts()[0].dispatchEvent(new Event("error"));
    await expect(p).rejects.toMatchObject({ code: "script_load" });
    expect(scripts()).toHaveLength(0);
    const again = loadMemed({ token: "tok", scriptUrl: URL });
    expect(scripts()).toHaveLength(1);
    scripts()[0].dispatchEvent(new Event("error"));
    await expect(again).rejects.toMatchObject({ code: "script_load" });
  });

  it("não inicia dentro do prazo: script_init", async () => {
    vi.useFakeTimers();
    try {
      const { loadMemed } = await import("./loader");
      fakeSdk();
      const p = loadMemed({ token: "tok", scriptUrl: URL });
      const assertion = expect(p).rejects.toMatchObject({ code: "script_init" });
      await vi.advanceTimersByTimeAsync(21_000);
      await assertion;
    } finally { vi.useRealTimers(); }
  });

  it("setWorkplace sem resposta da Memed (sem CNES) não segura a abertura: o módulo abre mesmo assim", async () => {
    vi.useFakeTimers();
    try {
      const { openMemed, WORKPLACE_WAIT_MS } = await import("./loader");
      const sdk = fakeSdk();
      sdk.send.mockImplementation(async (...a: unknown[]) => (a[1] === "setWorkplace" ? new Promise(() => undefined) : undefined));
      const p = openMemed({ patient: { idExterno: "vertexa-pac-1", nome: "P" }, workplace: { local_name: "Clínica" } });
      await vi.advanceTimersByTimeAsync(WORKPLACE_WAIT_MS + 10);
      await p;
      expect(sdk.show).toHaveBeenCalledWith("plataforma.prescricao");
      const p2 = openMemed({ patient: { idExterno: "vertexa-pac-1", nome: "P" }, workplace: { local_name: "Clínica" } });
      sdk.send.mockImplementation(async (...a: unknown[]) => { if (a[1] === "setWorkplace") throw new Error("command timeout"); });
      await vi.advanceTimersByTimeAsync(WORKPLACE_WAIT_MS + 10);
      await p2;
      expect(sdk.show).toHaveBeenCalledTimes(2);
    } finally { vi.useRealTimers(); }
  });

  it("outro usuário (token diferente) na mesma página: pede para recarregar, sem reinjetar", async () => {
    const { loadMemed } = await import("./loader");
    const sdk = fakeSdk();
    const p = loadMemed({ token: "tok-A", scriptUrl: URL });
    scripts()[0].dispatchEvent(new Event("load")); sdk.cbs.forEach((cb) => cb({ name: "plataforma.prescricao" }));
    await p;
    await expect(loadMemed({ token: "tok-B", scriptUrl: URL })).rejects.toMatchObject({ code: "other_user" });
    expect(scripts()).toHaveLength(1);
  });
});
