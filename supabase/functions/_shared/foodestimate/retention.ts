// Retenção das fotos do prato (Quadro #3429): fotos do bucket privado food-photos com mais de 90 dias saem pela API do Storage
// (apagar a linha de storage.objects por SQL deixaria o arquivo para trás). Lógica pura; a função vertexa-food-photo-purge injeta o banco e o Storage.
export const PHOTO_RETENTION_DAYS = 90;

export interface PurgeDeps {
  /** Nomes de objetos com mais de `days` dias (RPC public.food_photos_expired, só service_role). */
  expired(days: number, limit: number): Promise<string[]>;
  /** Storage.remove: erro = nada foi removido neste lote. */
  remove(names: string[]): Promise<{ error: unknown }>;
}

export async function purgeFoodPhotos(d: PurgeDeps, o: { days?: number; chunk?: number; maxRounds?: number } = {}): Promise<{ removed: number; failed: number; rounds: number }> {
  const days = o.days ?? PHOTO_RETENTION_DAYS;
  const chunk = o.chunk ?? 100;
  const rounds = o.maxRounds ?? 5;
  let removed = 0, failed = 0, r = 0;
  for (; r < rounds; r++) {
    const names = await d.expired(days, 500);
    if (names.length === 0) break;
    let progressed = false;
    for (let i = 0; i < names.length; i += chunk) {
      const part = names.slice(i, i + chunk);
      const { error } = await d.remove(part);
      if (error) failed += part.length;
      else { removed += part.length; progressed = true; }
    }
    if (!progressed) break; // nada saiu: não insiste no mesmo lote
  }
  return { removed, failed, rounds: r };
}
