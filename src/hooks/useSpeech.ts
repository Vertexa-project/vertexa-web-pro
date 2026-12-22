import { useCallback, useEffect, useRef, useState } from "react";

interface Rec { lang: string; interimResults: boolean; continuous: boolean; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null; onend: (() => void) | null; onerror: (() => void) | null; start(): void; stop(): void }
type RecCtor = new () => Rec;
const ctor = (): RecCtor | undefined => {
  if (typeof window === "undefined") return undefined;
  const w = window as unknown as { SpeechRecognition?: RecCtor; webkitSpeechRecognition?: RecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};

/** Ditado pelo Web Speech API (pt-BR). `supported` = false quando o navegador não tem: a tela esconde o microfone. */
export function useSpeech(onText: (t: string) => void) {
  const supported = !!ctor();
  const [listening, setListening] = useState(false);
  const ref = useRef<Rec | null>(null);
  useEffect(() => () => ref.current?.stop(), []);
  const toggle = useCallback(() => {
    if (listening) { ref.current?.stop(); return; }
    const C = ctor();
    if (!C) return;
    const r = new C();
    r.lang = "pt-BR"; r.interimResults = false; r.continuous = false;
    r.onresult = (e) => { const t = Array.from(e.results).map((x) => x[0]?.transcript ?? "").join(" ").trim(); if (t) onText(t); };
    r.onend = () => setListening(false);
    r.onerror = () => setListening(false);
    ref.current = r; setListening(true); r.start();
  }, [listening, onText]);
  return { supported, listening, toggle };
}
