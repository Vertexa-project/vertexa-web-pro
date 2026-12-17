import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

const mutate = vi.fn();
vi.mock("@/hooks/useBillingProfile", () => ({
  useClinicBillingIdentity: () => ({
    data: {
      exists: true,
      legalName: "QA TESTE Clinica",
      taxId: "11222333000181",
      taxIdMasked: "11.***.***/0001-81",
      email: "qa@example.com",
      mobilePhone: "11999990000",
    },
    isLoading: false,
    isError: false,
  }),
  useUpsertClinicBillingIdentity: () => ({ mutate, isPending: false }),
}));

import { BillingIdentityForm } from "./BillingIdentityForm";

describe("BillingIdentityForm — Editar (cartão 1568)", () => {
  beforeEach(() => mutate.mockReset());

  it("Editar destrava os campos e não envia o formulário", () => {
    render(<BillingIdentityForm clinicId="c1" />);
    expect(screen.getByLabelText("Razão social / nome legal")).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Razão social / nome legal")).not.toBeDisabled();
    expect(screen.getByRole("button", { name: "Salvar dados de cobrança" })).toBeInTheDocument();
  });

  it("Cancelar volta ao que estava salvo, fecha a edição e não salva (D239)", () => {
    render(<BillingIdentityForm clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    const nome = screen.getByLabelText("Razão social / nome legal");
    fireEvent.change(nome, { target: { value: "Outro nome" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Razão social / nome legal")).toBeDisabled();
    expect(screen.getByLabelText("Razão social / nome legal")).toHaveValue("QA TESTE Clinica");
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
  });

  it("sem endereço, salva só os dados básicos (Pix segue igual)", () => {
    render(<BillingIdentityForm clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar dados de cobrança" }));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate.mock.calls[0][0]).not.toHaveProperty("billingAddress");
  });

  it("endereço pela metade pede o que falta e não salva", () => {
    render(<BillingIdentityForm clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("Endereço"), { target: { value: "Rua A" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar dados de cobrança" }));
    expect(mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/número/i);
  });

  it("endereço completo vai junto, com CEP só em números", () => {
    render(<BillingIdentityForm clinicId="c1" />);
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    fireEvent.change(screen.getByLabelText("Endereço"), { target: { value: "Rua A" } });
    fireEvent.change(screen.getByLabelText("Número"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Bairro"), { target: { value: "Centro" } });
    fireEvent.change(screen.getByLabelText("CEP"), { target: { value: "01310-100" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar dados de cobrança" }));
    expect(mutate.mock.calls[0][0]).toMatchObject({
      billingAddress: { address: "Rua A", number: "10", province: "Centro", postalCode: "01310100" },
    });
  });
});
