import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc, from } }));

const api = await import("./patientImportExport");

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe("patientImportExport (só RPC; nada de insert direto)", () => {
  it("importa pela RPC import_patients com clínica, arquivo e linhas", async () => {
    rpc.mockResolvedValue({ data: { imported: 1, duplicates: 0, errors: 0, results: [], batch_id: "b" }, error: null });
    const rows = [{ line: 2, name: "Ana", email: null, phone: null, birth_date: null, cpf: null, sex: null, goal: null, height_cm: null, weight_kg: null, force: false }];
    await api.importPatients("c1", "a.csv", rows);
    expect(rpc).toHaveBeenCalledWith("import_patients", { p_clinic: "c1", p_filename: "a.csv", p_rows: rows });
    expect(from).not.toHaveBeenCalled();
  });
  it("exporta pela RPC export_patients (auditoria e linhas vêm juntas) e apara o motivo", async () => {
    rpc.mockResolvedValue({ data: { export_id: "e", row_count: 0, rows: [] }, error: null });
    await api.exportPatients("c1", ["cadastro"], "backup", "  Backup mensal ");
    expect(rpc).toHaveBeenCalledWith("export_patients", { p_clinic: "c1", p_fields: ["cadastro"], p_reason_kind: "backup", p_reason: "Backup mensal" });
    expect(from).not.toHaveBeenCalled();
  });
  it("propaga o erro da RPC", async () => {
    rpc.mockResolvedValue({ data: null, error: { hint: "PATIENT_EXPORT_MANAGER_REQUIRED", message: "forbidden" } });
    await expect(api.exportPatients("c1", ["cadastro"], "backup", "Backup mensal")).rejects.toMatchObject({ hint: "PATIENT_EXPORT_MANAGER_REQUIRED" });
  });
  it("mensagens em português por dica do servidor, com texto genérico para o resto", () => {
    expect(api.importExportErrorMessage({ hint: "PATIENT_IMPORT_ADMIN_REQUIRED" }, "x")).toBe("Só o administrador da clínica importa pacientes.");
    expect(api.importExportErrorMessage({ hint: "PATIENT_EXPORT_MANAGER_REQUIRED" }, "x")).toMatch(/Gestor/);
    expect(api.importExportErrorMessage({ hint: "PATIENT_IMPORT_TOO_MANY" }, "x")).toMatch(/500/);
    expect(api.importExportErrorMessage(new Error("boom"), "Falhou, tente de novo")).toBe("Falhou, tente de novo");
    expect(api.importExportErrorMessage(null, "fallback")).toBe("fallback");
  });
  it("lista de exportações lê a tabela de auditoria da clínica, mais nova primeiro", async () => {
    const limit = vi.fn().mockResolvedValue({ data: [], error: null });
    const order = vi.fn(() => ({ limit }));
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    from.mockReturnValue({ select });
    await api.listPatientExports("c1");
    expect(from).toHaveBeenCalledWith("patient_exports");
    expect(eq).toHaveBeenCalledWith("clinic_id", "c1");
    expect(order).toHaveBeenCalledWith("created_at", { ascending: false });
  });
});

describe("Quadro #2114 E5 — chaves de duplicado, lotes e desfazer", () => {
  it("chaves de duplicado trazem o paciente e o CPF (servidor antigo sem esses campos continua valendo)", async () => {
    rpc.mockResolvedValue({
      data: [
        { patient_id: "p1", email: "a@x.com", name: "Ana", birth_date: null, phone_key: null, cpf_key: "52998224725" },
        { email: null, name: "Antigo", birth_date: null, phone_key: "17998123344" },
      ],
      error: null,
    });
    const keys = await api.getImportDedupeKeys("c1");
    expect(rpc).toHaveBeenCalledWith("patient_import_dedupe_keys", { p_clinic: "c1" });
    expect(keys).toEqual([
      { id: "p1", email: "a@x.com", name: "Ana", birth_date: null, phone_key: null, cpf_key: "52998224725" },
      { email: null, name: "Antigo", birth_date: null, phone_key: "17998123344", cpf_key: null },
    ]);
  });

  it("desfaz o lote pela RPC undo_patient_import_batch (nunca delete direto)", async () => {
    rpc.mockResolvedValue({ data: { removed: 2, kept: 1, kept_details: [] }, error: null });
    await expect(api.undoPatientImportBatch("c1", "b1")).resolves.toEqual({ removed: 2, kept: 1, kept_details: [] });
    expect(rpc).toHaveBeenCalledWith("undo_patient_import_batch", { p_clinic: "c1", p_batch: "b1" });
    expect(from).not.toHaveBeenCalled();
  });

  it("lista os lotes recentes da clínica que criaram pacientes, do mais novo ao mais antigo", async () => {
    const chain: Record<string, unknown> = {};
    for (const m of ["select", "eq", "gt", "order"]) chain[m] = vi.fn(() => chain);
    chain.limit = vi.fn(async () => ({ data: [{ id: "L1" }], error: null }));
    from.mockReturnValue(chain);
    await expect(api.listPatientImportBatches("c1", 3)).resolves.toEqual([{ id: "L1" }]);
    expect(from).toHaveBeenCalledWith("patient_import_batches");
    expect(chain.eq).toHaveBeenCalledWith("clinic_id", "c1");
    expect(chain.gt).toHaveBeenCalledWith("imported_count", 0);
    expect(chain.order).toHaveBeenCalledWith("created_at", { ascending: false });
    expect(chain.limit).toHaveBeenCalledWith(3);
  });

  it("erros do servidor viram texto em português", () => {
    expect(api.importExportErrorMessage({ hint: "PATIENT_IMPORT_ALREADY_UNDONE" }, "x")).toBe("Este lote já foi desfeito.");
    expect(api.importExportErrorMessage({ hint: "PATIENT_IMPORT_BATCH_NOT_FOUND" }, "x")).toBe("Não encontrei este lote de importação.");
  });
});
