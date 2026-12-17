// vertexa-guia-documento — Quadro #3183 (fase 2 da VertexAI): gera o guia educativo de IC (Coração em Equilíbrio) com "Meu plano individual". verify_jwt=true.
// Entrada: { action:"generate", patient_id, model_key? }. Saída: { mode:"demo"|"openai", doc_id, version, aviso }.
// Lê os fatos do prontuário com o JWT do profissional (RPC guide_patient_facts: só quem tem acesso clínico ao paciente) e a biblioteca APROVADA DA CLÍNICA (RLS).
// A IA (conta OpenAI da Dra., secret OPENAI_API_KEY; sem ela, modo demonstração determinístico) só recebe idade, sexo e o texto clínico SEM identificadores
// (nome, CPF, telefone, e-mail, endereço e nascimento nunca saem daqui). O documento é validado (biblioteca, medicamentos só da prescrição, aterramento no
// prontuário) e gravado como RASCUNHO versionado pela RPC guide_doc_create (service_role), com quem gerou, modo, modelo, versão do prompt e da biblioteca.
// Nada vai ao paciente: a aprovação e a exportação são ações do profissional na tela.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { supabaseAdmin } from "../_shared/supabaseAdmin.ts";
import { aiKey, UUID_RE } from "../_shared/clinical/caller.ts";
import { supabaseUser } from "../_shared/supabaseUser.ts";
import { hasClinicalAccess } from "../_shared/vertexa/access.ts";
import { gerarGuia } from "../_shared/guiaIc/generate.ts";
import { modelName, openaiModelCall } from "../_shared/guiaIc/openai.ts";
import { GUIA_IC_MODELO, GUIA_PROMPT_VERSION, type Biblioteca, type GuiaFacts } from "../_shared/guiaIc/types.ts";

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return preflight();
  if (req.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);

  const token = (req.headers.get("Authorization") ?? "").replace(/^bearer\s+/i, "").trim();
  if (!token) return jsonResponse({ error: "unauthenticated" }, 401);
  const user = supabaseUser(req);
  const [{ data: u }, body] = await Promise.all([user.auth.getUser(token), req.json().catch(() => null) as Promise<Row | null>]);
  const uid = u.user?.id;
  if (!uid) return jsonResponse({ error: "unauthenticated" }, 401);
  if (!body || body.action !== "generate") return jsonResponse({ error: "invalid_request" }, 400);
  const patientId = String(body.patient_id ?? "");
  const modelKey = typeof body.model_key === "string" && body.model_key ? body.model_key : GUIA_IC_MODELO;
  if (!UUID_RE.test(patientId) || !/^[a-z0-9_]{3,60}$/.test(modelKey)) return jsonResponse({ error: "invalid_request" }, 400);

  const { data: pros } = await user.from("professionals")
    .select("id, clinic_id, profile_id, profile:profiles!professionals_profile_id_fkey!inner ( auth_user_id, full_name )")
    .eq("profile.auth_user_id", uid);
  const me = (pros ?? []).find((p: Row) => p.clinic_id) as Row | undefined;
  if (!me) return jsonResponse({ error: "forbidden" }, 403);
  const clinicId = me.clinic_id as string;
  const profileId = me.profile_id as string;

  // Recepção/Financeiro/Estoque não veem dado clínico: nem tentamos ler. A barreira real é a RLS e a RPC.
  const [{ data: acc }, { data: access }] = await Promise.all([
    user.rpc("fin_my_access", { p_clinic: clinicId }),
    user.rpc("vertexa_ai_can_access_patient", { p_patient: patientId }),
  ]);
  const roles: string[] = ((acc?.roles ?? []) as Row[]).map((r) => String(r.role));
  if (!hasClinicalAccess(Boolean(acc?.is_admin), roles) || access !== true) return jsonResponse({ error: "forbidden" }, 403);

  const [factsRes, libRes] = await Promise.all([
    user.rpc("guide_patient_facts", { p_patient: patientId }),
    user.from("guide_library_models").select("model_key, version, content").eq("clinic_id", clinicId).eq("model_key", modelKey).eq("active", true).order("created_at", { ascending: false }).limit(1),
  ]);
  if (factsRes.error) return jsonResponse({ error: factsRes.error.code === "42501" ? "forbidden" : "facts_failed" }, factsRes.error.code === "42501" ? 403 : 500);
  const libRow = (libRes.data ?? [])[0] as Row | undefined;
  // a clínica sem o modelo não vê o botão e, se chamar direto, recebe 409 (outras clínicas não veem o conteúdo autoral da Dra.)
  if (!libRow) return jsonResponse({ error: "model_unavailable" }, 409);
  if (!factsRes.data || (factsRes.data as Row).clinic_id !== clinicId) return jsonResponse({ error: "forbidden" }, 403);

  const lib = { ...(libRow.content as Biblioteca), versao: String(libRow.version) } as Biblioteca;
  const facts = factsRes.data as unknown as GuiaFacts;
  const key = aiKey();
  let result;
  try {
    result = await gerarGuia({
      lib, facts, call: key ? openaiModelCall(key) : null,
      profissionalNome: String(me.profile?.full_name ?? ""), profissionalRegistro: "",
    });
  } catch (e) {
    // identity_leak: sobrou identificador no que iria à IA; nada foi enviado
    const msg = e instanceof Error ? e.message : "";
    if (msg.startsWith("identity_leak")) return jsonResponse({ error: "privacy_blocked" }, 422);
    return jsonResponse({ error: "generation_failed" }, 500);
  }

  const { data: saved, error } = await supabaseAdmin().rpc("guide_doc_create", {
    p_patient: patientId, p_actor: profileId, p_model_key: modelKey, p_content: result.doc, p_mode: result.modo,
    p_ai_model: result.modo === "openai" ? modelName() : null, p_prompt_version: GUIA_PROMPT_VERSION, p_library_version: String(libRow.version),
  });
  if (error || !saved) {
    console.error("vertexa-guia-documento: documento não gravado", error?.code);
    return jsonResponse({ error: "save_failed" }, 500);
  }
  return jsonResponse({ mode: result.modo, doc_id: (saved as Row).id, version: (saved as Row).version, aviso: result.aviso });
});
