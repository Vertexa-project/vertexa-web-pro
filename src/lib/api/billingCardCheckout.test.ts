import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke } } }));

const { createMyClinicHostedCardCheckout } = await import("./billingCardCheckout");

describe("createMyClinicHostedCardCheckout", () => {
  beforeEach(() => invoke.mockReset());

  it("chama asaas-outbound só com ação e clínica e devolve o link", async () => {
    invoke.mockResolvedValue({ data: { hostedUrl: "https://sandbox.asaas.com/checkoutSession/show?id=1" }, error: null });
    await expect(createMyClinicHostedCardCheckout("c1")).resolves.toEqual({
      hostedUrl: "https://sandbox.asaas.com/checkoutSession/show?id=1",
    });
    expect(invoke).toHaveBeenCalledWith("asaas-outbound", { body: { action: "create_hosted_card_checkout", clinicId: "c1" } });
  });

  it("repassa o código do servidor (409)", async () => {
    invoke.mockResolvedValue({
      data: null,
      error: { context: { json: async () => ({ error: "billing_phone_required" }) } },
    });
    await expect(createMyClinicHostedCardCheckout("c1")).rejects.toThrow("billing_phone_required");
  });

  it("recusa link que não seja https", async () => {
    invoke.mockResolvedValue({ data: { hostedUrl: "http://x.test" }, error: null });
    await expect(createMyClinicHostedCardCheckout("c1")).rejects.toThrow("invalid_hosted_url");
  });
});
