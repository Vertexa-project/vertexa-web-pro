import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { addLibraryDoc, archiveLibraryDoc, customizeGuide, getBookletProfile, listGuideLibrary, listLibraryDocs, restoreGuide, saveBookletProfile, type BookletProfile, type LibraryCategory } from "@/lib/api/clinicLibrary";
import type { Biblioteca } from "../../supabase/functions/_shared/guiaIc/types";

const key = (clinicId: string | null) => ["clinicLibrary", clinicId ?? "none"] as const;
export const useBookletProfile = (clinicId: string | null) => useQuery({ queryKey: [...key(clinicId), "profile"], queryFn: () => getBookletProfile(clinicId as string), enabled: Boolean(clinicId) });
export const useLibraryDocs = (clinicId: string | null, archived = false) => useQuery({ queryKey: [...key(clinicId), "docs", archived], queryFn: () => listLibraryDocs(clinicId as string, archived), enabled: Boolean(clinicId) });
export const useGuideModelsFull = (clinicId: string | null) => useQuery({ queryKey: [...key(clinicId), "guides"], queryFn: () => listGuideLibrary(clinicId as string), enabled: Boolean(clinicId) });

export function useClinicLibraryMutations(clinicId: string) {
  const qc = useQueryClient();
  const done = () => { void qc.invalidateQueries({ queryKey: key(clinicId) }); void qc.invalidateQueries({ queryKey: ["guiaIc"] }); };
  return {
    profile: useMutation({ mutationFn: (p: BookletProfile) => saveBookletProfile(clinicId, p), onSuccess: done }),
    add: useMutation({ mutationFn: (i: { file: File; title: string; category: LibraryCategory; pages: number }) => addLibraryDoc(clinicId, i), onSuccess: done }),
    archive: useMutation({ mutationFn: (v: { id: string; archived: boolean }) => archiveLibraryDoc(v.id, v.archived), onSuccess: done }),
    customize: useMutation({ mutationFn: (v: { modelKey: string; sections: Biblioteca["secoes"] }) => customizeGuide(clinicId, v.modelKey, v.sections), onSuccess: done }),
    restore: useMutation({ mutationFn: (modelKey: string) => restoreGuide(clinicId, modelKey), onSuccess: done }),
  };
}
