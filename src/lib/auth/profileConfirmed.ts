// Perfil já confirmado neste navegador para esta conta (gravado depois do ensure_my_profile). Só libera leituras antecipadas:
// quem decide acesso continua sendo o banco.
const PROFILE_OK_KEY = "vertexa-profile-ok";

export function isProfileConfirmed(authUserId: string | null | undefined): boolean {
  if (!authUserId) return false;
  try {
    return localStorage.getItem(PROFILE_OK_KEY) === authUserId;
  } catch {
    return false;
  }
}

export function markProfileConfirmed(authUserId: string): void {
  localStorage.setItem(PROFILE_OK_KEY, authUserId);
}
