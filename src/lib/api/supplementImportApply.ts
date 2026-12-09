// Confirmar / descartar a importação de suplementos. Gravar passa SÓ pelos caminhos do cadastro manual (createSupplement /
// updateSupplement: mesma tabela, mesma RLS por disciplina, o app do paciente já lê). O documento original (se houve) entra em Documentos.
import { registerPatientDocument, removeDocumentObject, type RegisterDocumentInput } from "@/lib/api/documents";
import { resolveDocRead } from "@/lib/api/docRead";
import { ConferenceBlockedError } from "@/lib/api/docImportConfirm";
import { createSupplement, updateSupplement, type CreateSupplementInput, type UpdateSupplementInput } from "@/lib/api/supplements";
import { WriteForbiddenError } from "@/lib/domain/disciplines";
import {
  correctedCount, documentTitleSupplements, importStatus, type ImportState, type PlannedItem, type SuppReadResult,
} from "@/lib/domain/supplementImport";

export interface ApplyDeps {
  create: (input: CreateSupplementInput) => Promise<unknown>;
  update: (input: UpdateSupplementInput) => Promise<unknown>;
  registerDocument: (input: RegisterDocumentInput) => Promise<{ id: string }>;
  resolve: typeof resolveDocRead;
  removeObject: (path: string) => Promise<void>;
}

export const defaultApplyDeps: ApplyDeps = {
  create: createSupplement,
  update: updateSupplement,
  registerDocument: registerPatientDocument,
  resolve: resolveDocRead,
  removeObject: removeDocumentObject,
};

/** O que já foi feito: permite repetir só o que falhou (nunca criar o mesmo item duas vezes). */
export interface ApplyProgress {
  done: Set<string>;
  documentId: string | null;
}
export const freshApplyProgress = (): ApplyProgress => ({ done: new Set(), documentId: null });

export interface ApplyArgs {
  patientId: string;
  professionalId: string | null;
  canWrite: boolean;
  readId: string;
  /** null = texto colado (não há arquivo para guardar). */
  path: string | null;
  mime: string | null;
  size: number | null;
  result: SuppReadResult;
  state: ImportState;
  planned: PlannedItem[];
  today: string;
}

export interface ApplyOutcome {
  created: number;
  replaced: number;
  kept: number;
  /** Rastro de quem confirmou, em segundo plano. false = os itens foram salvos, mas o rastro não chegou. */
  traced: Promise<boolean>;
}

export async function confirmSupplementImport(a: ApplyArgs, progress: ApplyProgress = freshApplyProgress(), deps: ApplyDeps = defaultApplyDeps): Promise<ApplyOutcome> {
  if (!a.canWrite) throw new WriteForbiddenError("supplements");
  const status = importStatus(a.planned);
  if (!status.canConfirm) throw new ConferenceBlockedError();

  for (const p of a.planned) {
    if (progress.done.has(p.id) || !p.payload || (p.action !== "create" && p.action !== "replace")) continue;
    if (p.action === "create") await deps.create({ patientId: a.patientId, kind: "supplement", ...p.payload });
    else await deps.update({ id: p.duplicate!.id, ...p.payload });
    progress.done.add(p.id);
  }

  if (a.path && !progress.documentId) {
    const doc = await deps.registerDocument({
      patientId: a.patientId, path: a.path, mime: a.mime, size: a.size, kind: "report",
      title: documentTitleSupplements(a.result.mode, a.today), uploadedByProfessionalId: a.professionalId,
    });
    progress.documentId = doc.id;
  }
  const traced = deps.resolve(a.readId, "confirmado", { fieldsCorrected: Math.min(correctedCount(a.result, a.state), a.result.items.length), documentId: progress.documentId })
    .then(() => true, () => false);
  return { created: status.create, replaced: status.replace, kept: status.keep, traced };
}

/** Descartar: nada vai para a lista nem para Documentos; só o rastro da decisão. */
export async function discardSupplementImport(readId: string, path: string | null, deps: ApplyDeps = defaultApplyDeps): Promise<void> {
  try {
    await deps.resolve(readId, "descartado");
  } catch {
    // rastro é best-effort aqui: descartar nunca trava o profissional
  }
  if (path) await deps.removeObject(path);
}
