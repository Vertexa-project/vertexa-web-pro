import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import {
  createBodyAssessment,
  deleteBodyAssessment,
  updateBodyAssessment,
  type SaveAssessmentInput,
  getBodyAssessments,
  getPatientDocuments,
  getProgressPhotosWithUrls,
  getDeletedProgressPhotos,
  deleteProgressPhoto,
  replaceProgressPhotoFile,
  restoreProgressPhoto,
  setProgressPhotoCrop,
  setProgressPhotoDate,
  setProgressPhotoPose,
  uploadProgressPhotoForPatient,
  type ProgressPhotoWithUrl,
  type UploadPatientPhotoInput,
} from "@/lib/api/assessments";
import type { PhotoPose } from "@/lib/domain/photoPose";
import type { Crop } from "@/lib/domain/photoFrame";
import { getPendingWeights, getWeightSeries, reviewWeightLog } from "@/lib/api/weight";
import { summarizeWeight } from "@/lib/domain/bodyMetrics";
import { qk } from "@/lib/queryKeys";

export const useBodyAssessments = (patientId: string) =>
  useQuery({
    queryKey: qk.bodyAssessments(patientId),
    queryFn: () => getBodyAssessments(patientId),
    enabled: Boolean(patientId),
  });

/** Documentos (avaliações com arquivo anexado) do paciente. */
export const usePatientDocuments = (patientId: string) =>
  useQuery({
    queryKey: qk.patientDocuments(patientId),
    queryFn: () => getPatientDocuments(patientId),
    enabled: Boolean(patientId),
  });

/** Série unificada de peso (avaliações clínicas + registros do app) para o gráfico. */
export const useWeightSeries = (patientId: string) =>
  useQuery({
    queryKey: qk.weightSeries(patientId),
    queryFn: () => getWeightSeries(patientId),
    enabled: Boolean(patientId),
  });

/**
 * FONTE ÚNICA do peso do paciente (Antropometria, Evolução, Visão geral): última medida válida
 * da série; fallback no cadastro. Ver `summarizeWeight`.
 */
export function useLatestWeight(patient: { id: string; start_weight?: number | null; current_weight?: number | null }) {
  const series = useWeightSeries(patient.id);
  const summary = useMemo(
    () => summarizeWeight(series.data, patient),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series.data, patient.start_weight, patient.current_weight],
  );
  // Enquanto as pesagens não chegam não há "peso atual": o do cadastro aparecia por um instante e trocava sozinho (achado D287).
  if (series.isLoading) return { start: null, current: null, delta: null, currentDate: null, source: "none" as const, isLoading: true, isError: false };
  return { ...summary, isLoading: false, isError: series.isError };
}

export const useProgressPhotos = (patientId: string) =>
  useQuery({
    queryKey: qk.progressPhotos(patientId),
    queryFn: () => getProgressPhotosWithUrls(patientId),
    enabled: Boolean(patientId),
  });

/** Envio de foto pelo profissional (inclusive retroativa). Recarrega a galeria ao concluir. */
export const useUploadProgressPhoto = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<UploadPatientPhotoInput, "patientId">) => uploadProgressPhotoForPatient({ ...input, patientId }),
    // A foto já está salva: a janela fecha na hora e a galeria avisa que está atualizando.
    onSuccess: () => void qc.invalidateQueries({ queryKey: qk.progressPhotos(patientId) }),
  });
};

/** Classifica a posição de uma foto já existente. */
export const useSetProgressPhotoPose = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { photoId: string; pose: PhotoPose | null }) => setProgressPhotoPose(v.photoId, v.pose),
    onSuccess: () => qc.invalidateQueries({ queryKey: qk.progressPhotos(patientId) }),
  });
};

const deletedPhotosKey = (patientId: string) => [...qk.progressPhotos(patientId), "deleted"] as const;

export const useDeletedProgressPhotos = (patientId: string) =>
  useQuery({ queryKey: deletedPhotosKey(patientId), queryFn: () => getDeletedProgressPhotos(patientId), enabled: Boolean(patientId), retry: false });

/** Enquadrar, trocar arquivo, mudar data, apagar e restaurar. A chave das fotos cobre também a lixeira. */
export function useProgressPhotoActions(patientId: string) {
  const qc = useQueryClient();
  const onSuccess = () => qc.invalidateQueries({ queryKey: qk.progressPhotos(patientId) });
  return {
    crop: useMutation({ mutationFn: (v: { photoId: string; crop: Crop | null }) => setProgressPhotoCrop(v.photoId, v.crop), onSuccess }),
    date: useMutation({ mutationFn: (v: { photoId: string; takenOn: string }) => setProgressPhotoDate(v.photoId, v.takenOn), onSuccess }),
    replace: useMutation({
      mutationFn: (v: { photoId: string; file: File }) => replaceProgressPhotoFile(patientId, v.photoId, v.file),
      // Já trocou no servidor: mostra o arquivo que está no aparelho, sem esperar baixar de volta, e atualiza a lista por trás.
      onSuccess: (sent, v) => {
        qc.setQueryData<ProgressPhotoWithUrl[]>(qk.progressPhotos(patientId), (old) =>
          old?.map((p) => (p.id === v.photoId ? { ...p, ...sent, crop_x: null, crop_y: null, crop_zoom: null } : p)),
        );
        void onSuccess();
      },
    }),
    remove: useMutation({ mutationFn: (photoId: string) => deleteProgressPhoto(photoId), onSuccess }),
    restore: useMutation({ mutationFn: (photoId: string) => restoreProgressPhoto(photoId), onSuccess }),
  };
}

const invalidateBody = (qc: ReturnType<typeof useQueryClient>, patientId: string) =>
  Promise.all([
    qc.invalidateQueries({ queryKey: qk.bodyAssessments(patientId) }),
    qc.invalidateQueries({ queryKey: qk.weightSeries(patientId) }),
  ]);

/** Cria avaliação (inclusive antiga). Recarrega a lista e o gráfico de peso. */
export const useCreateAssessment = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Omit<SaveAssessmentInput, "patientId">) => createBodyAssessment({ ...input, patientId }),
    onSuccess: () => invalidateBody(qc, patientId),
  });
};

export const useUpdateAssessment = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; payload: Parameters<typeof updateBodyAssessment>[1] }) => updateBodyAssessment(v.id, v.payload),
    onSuccess: () => invalidateBody(qc, patientId),
  });
};

export const useDeleteAssessment = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteBodyAssessment(id),
    onSuccess: () => invalidateBody(qc, patientId),
  });
};

export const usePendingWeights = (patientId: string) =>
  useQuery({
    queryKey: [...qk.weightSeries(patientId), "pending"],
    queryFn: () => getPendingWeights(patientId),
    enabled: Boolean(patientId),
  });

/** Aprovar entra na curva e emite o marcador do VRI; recusar tira o valor. Recarrega peso e linha do tempo. */
export const useReviewWeight = (patientId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; decision: "approved" | "rejected" }) => reviewWeightLog(v.id, v.decision),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: qk.weightSeries(patientId) }),
      qc.invalidateQueries({ queryKey: ["patient", patientId] }),
    ]),
  });
};
