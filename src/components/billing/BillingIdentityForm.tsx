import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useClinicBillingIdentity, useUpsertClinicBillingIdentity } from "@/hooks/useBillingProfile";
import {
  billingProfileErrorMessage,
  isExpectedBillingProfileError,
  maskTaxId,
  formatPostalCode,
  validateBillingAddress,
  validateBillingEmail,
  validateBillingPhone,
  validateLegalName,
  validateTaxId,
} from "@/lib/domain/billingProfile";
import { captureException } from "@/lib/observability/sentry";

export function BillingIdentityForm({
  clinicId,
  onComplete,
}: {
  clinicId: string;
  onComplete?: () => void;
}) {
  const profile = useClinicBillingIdentity(clinicId, true);
  const save = useUpsertClinicBillingIdentity(clinicId);
  const [legalName, setLegalName] = useState("");
  const [taxId, setTaxId] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [addressNumber, setAddressNumber] = useState("");
  const [province, setProvince] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const identity = profile.data;
  // Volta os campos ao que está salvo (abrir a tela e "Cancelar" a edição, D239).
  function resetToSaved() {
    if (!identity) return;
    setLegalName(identity.legalName ?? "");
    setTaxId(identity.taxId ?? "");
    setEmail(identity.email ?? "");
    setPhone(identity.mobilePhone ?? "");
    setAddress(identity.billingAddress ?? "");
    setAddressNumber(identity.billingAddressNumber ?? "");
    setProvince(identity.billingProvince ?? "");
    setPostalCode(formatPostalCode(identity.billingPostalCode));
    setEditing(!identity.exists);
    setFormError(null);
  }
  useEffect(() => {
    resetToSaved();
    // Só quando os dados salvos mudam de fato: um refetch com o mesmo conteúdo não pode fechar a edição.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identity?.exists, identity?.legalName, identity?.taxId, identity?.email, identity?.mobilePhone, identity?.billingAddress, identity?.billingAddressNumber, identity?.billingProvince, identity?.billingPostalCode]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const nameCheck = validateLegalName(legalName);
    if (!nameCheck.ok) {
      setFormError(nameCheck.message);
      return;
    }
    const taxCheck = validateTaxId(taxId);
    if (!taxCheck.ok) {
      setFormError(taxCheck.message);
      return;
    }
    const emailCheck = validateBillingEmail(email);
    if (!emailCheck.ok) {
      setFormError(emailCheck.message);
      return;
    }
    const phoneCheck = validateBillingPhone(phone);
    if (!phoneCheck.ok) {
      setFormError(phoneCheck.message);
      return;
    }

    const addressCheck = validateBillingAddress({
      address,
      number: addressNumber,
      postalCode,
      province,
      phone: phoneCheck.value,
      hasSavedAddress: Boolean(identity?.billingAddress),
    });
    if (!addressCheck.ok) {
      setFormError(addressCheck.message);
      return;
    }

    setFormError(null);
    setSaved(false);
    save.mutate(
      {
        legalName: nameCheck.value,
        taxId: taxCheck.value,
        email: emailCheck.value,
        mobilePhone: phoneCheck.value,
        ...(addressCheck.value ? { billingAddress: addressCheck.value } : {}),
      },
      {
        onSuccess: () => {
          setSaved(true);
          setEditing(false);
          onComplete?.();
        },
        onError: (err) => {
          setFormError(billingProfileErrorMessage(err));
          if (!isExpectedBillingProfileError(err)) {
            captureException(err, { source: "billing", scope: "billing-identity" });
          }
        },
      },
    );
  }

  const showMasked = Boolean(profile.data?.exists) && !editing;
  const busy = save.isPending || profile.isLoading;

  if (profile.isLoading) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Carregando…
      </p>
    );
  }

  if (profile.isError) {
    return (
      <p role="alert" className="text-sm text-destructive">
        Não foi possível carregar os dados de cobrança.
      </p>
    );
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="billing-legal-name">Razão social / nome legal</Label>
        <Input
          id="billing-legal-name"
          value={legalName}
          onChange={(e) => setLegalName(e.target.value)}
          autoComplete="organization"
          disabled={busy || showMasked}
          aria-required="true"
          aria-invalid={Boolean(formError)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="billing-tax-id">CPF/CNPJ</Label>
        {showMasked ? (
          <p id="billing-tax-id" className="rounded-md border bg-muted/40 px-3 py-2 font-mono text-sm">
            {profile.data?.taxIdMasked ?? maskTaxId(taxId)}
          </p>
        ) : (
          <Input
            id="billing-tax-id"
            value={taxId}
            onChange={(e) => setTaxId(e.target.value)}
            inputMode="numeric"
            autoComplete="off"
            disabled={busy}
            aria-required="true"
            aria-invalid={Boolean(formError)}
          />
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="billing-email">E-mail de cobrança</Label>
        <Input
          id="billing-email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
          disabled={busy || showMasked}
          aria-required="true"
          aria-invalid={Boolean(formError)}
        />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="billing-phone">Telefone (obrigatório para pagar com cartão)</Label>
        <Input
          id="billing-phone"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          autoComplete="tel"
          disabled={busy || showMasked}
        />
      </div>

      <fieldset className="space-y-3 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">Endereço de cobrança (necessário para pagar com cartão)</legend>
        <div className="space-y-1.5">
          <Label htmlFor="billing-address">Endereço</Label>
          <Input
            id="billing-address"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            autoComplete="street-address"
            disabled={busy || showMasked}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="billing-address-number">Número</Label>
            <Input
              id="billing-address-number"
              value={addressNumber}
              onChange={(e) => setAddressNumber(e.target.value)}
              disabled={busy || showMasked}
            />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="billing-province">Bairro</Label>
            <Input
              id="billing-province"
              value={province}
              onChange={(e) => setProvince(e.target.value)}
              disabled={busy || showMasked}
            />
          </div>
        </div>
        <div className="space-y-1.5 sm:max-w-[50%]">
          <Label htmlFor="billing-postal-code">CEP</Label>
          <Input
            id="billing-postal-code"
            value={postalCode}
            onChange={(e) => setPostalCode(e.target.value)}
            inputMode="numeric"
            autoComplete="postal-code"
            disabled={busy || showMasked}
          />
        </div>
      </fieldset>

      {formError ? (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      ) : null}
      {saved ? (
        <p role="status" className="text-sm text-foreground">
          Dados de cobrança salvos.
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {showMasked ? (
          <Button
            key="editar"
            type="button"
            variant="outline"
            onClick={(e) => {
              e.preventDefault();
              setSaved(false);
              setEditing(true);
            }}
          >
            Editar
          </Button>
        ) : (
          <>
          <Button key="salvar" type="submit" disabled={busy}>
            {save.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                Salvando…
              </>
            ) : (
              "Salvar dados de cobrança"
            )}
          </Button>
          {identity?.exists ? (
            <Button key="cancelar" type="button" variant="ghost" disabled={save.isPending} onClick={() => resetToSaved()}>
              Cancelar
            </Button>
          ) : null}
          </>
        )}
      </div>
    </form>
  );
}
