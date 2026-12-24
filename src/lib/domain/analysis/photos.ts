// Par de fotos e vistas do relatório de análise. Puro.
import { groupByPose, PHOTO_POSES, POSE_LABEL, type PhotoPose, type PoseLike } from "@/lib/domain/photoPose";

export type PairMode = "first" | "previous";
export const PAIR_LABEL: Record<PairMode, string> = { first: "Primeira × última", previous: "Penúltima × última" };

export interface ViewPair<T> { pose: PhotoPose; label: string; before: T | null; after: T | null }

/** Um item por vista escolhida, na ordem frente, lado, costas. "Depois" é sempre a última do período. */
export function choosePairs<T extends PoseLike>(photos: readonly T[], mode: PairMode, views: readonly PhotoPose[]): Array<ViewPair<T>> {
  const groups = groupByPose(photos);
  return PHOTO_POSES.filter((p) => views.includes(p)).map((pose) => {
    const g = groups[pose];
    const before = g.length < 2 ? null : mode === "first" ? g[0]! : g[g.length - 2]!;
    return { pose, label: POSE_LABEL[pose], before, after: g[g.length - 1] ?? null };
  });
}

/** Fotos sem vista marcada ficam fora do relatório; o aviso diz quantas. */
export const unposedCount = (photos: readonly PoseLike[]): number => groupByPose(photos).none.length;
