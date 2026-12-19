import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { rpc: (name: string) => { rpc(name); return Promise.resolve({ data: [], error: null }); } } }));

const { listPatients } = await import("./patients");

beforeEach(() => rpc.mockClear());

describe("listPatients — uma chamada só e campo de avatar", () => {
  it("lê a lista por uma RPC (sem embeds por linha que fazem a RLS rodar 6x)", async () => {
    await listPatients();
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(expect.arrayContaining(["patients_list_raw"]));
    expect(rpc.mock.calls.filter((c) => c[0] === "patients_list_raw")).toHaveLength(1);
  });
  it("a RPC devolve avatar_path do perfil, sem profiles(*)", () => {
    const sql = readFileSync("supabase/migrations/20261219150000_c2570_d250_lista_pacientes.sql", "utf8");
    expect(sql).toMatch(/'avatar_path'/);
    expect(sql).toMatch(/private\.billing_clinical_product_permitted\(p\.clinic_id\)/);
  });
});
