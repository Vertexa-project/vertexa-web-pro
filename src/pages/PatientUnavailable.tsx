import { ErrorState } from "@/components/feedback/ErrorState";
import { useFinContext } from "@/hooks/useFin";
import { hasClinicalAccess } from "@/lib/domain/vertexaAi";

/** Ficha que a regra de acesso não devolve: diz se é o perfil (Recepção/Financeiro/Estoque) ou se não existe. */
export function PatientUnavailable({ onBack }: { onBack: () => void }) {
  const { access, isLoading } = useFinContext();
  const denied = !isLoading && !hasClinicalAccess(access.isAdmin, access.roles.map((r) => r.role));
  return (
    <ErrorState
      title={denied ? "Seu perfil não acessa esta ficha" : "Paciente não encontrado"}
      description={denied ? "A ficha do paciente fica com quem acompanha o paciente e com o administrador da clínica." : "O paciente não existe ou não pôde ser carregado."}
      onRetry={onBack}
      actionLabel="Voltar para Pacientes"
    />
  );
}
