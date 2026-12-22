// Confirmar / descartar uma importação com Conferência. Gravar passa SÓ pelos caminhos que já existem:
//   bioimpedância → createBodyAssessment (body_assessments: a série de peso e o % de gordura leem dali)
//   dieta         → saveNutritionPlan (RPC save_nutrition_plan)    treino → saveWorkoutPlan (RPC save_workout_plan)
// e depois o documento original entra em Documentos. Descartar não grava nada além do rastro.
import { createBodyAssessment, type SaveAssessmentInput } from "@/lib/api/assessments";
import { registerPatientDocument, removeDocumentObject, type RegisterDocumentInput } from "@/lib/api/documents";
import { resolveDocRead } from "@/lib/api/docRead";
import { saveNutritionPlan, saveWorkoutPlan, type SaveNutritionPlanInput, type SaveWorkoutPlanInput } from "@/lib/api/planMutations";
import {
  blocksLog, buildAssessment, buildMeals, buildWeekBlocks, buildWorkouts, conferenceStatus, correctedCount, documentTitle, DOC_KIND_SURFACE, IMPORTED_PLAN_TITLE,
  type ConferenceState, type DocKind, type DocReadResult,
} from "@/lib/domain/docImport";
import { WriteForbiddenError } from "@/lib/domain/disciplines";
import { calcItemsForPlan } from "@/lib/api/foodCalc";
import { enrichMeals, type CalcFn } from "@/lib/domain/mealItems";

export class ConferenceBlockedError extends Error {
  constructor() {
    super("Confira os campos em laranja antes de confirmar.");
    this.name = "ConferenceBlockedError";
  }
}
export class ImportValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImportValidationError";
  }
}

export interface ConfirmDeps {
  createAssessment: (input: SaveAssessmentInput) => Promise<unknown>;
  saveNutrition: (input: SaveNutritionPlanInput) => Promise<void>;
  saveWorkout: (input: SaveWorkoutPlanInput) => Promise<void>;
  registerDocument: (input: RegisterDocumentInput) => Promise<{ id: string }>;
  resolve: typeof resolveDocRead;
  removeObject: (path: string) => Promise<void>;
  /** Calculadora de alimentos (Quadro #3429): valores por 100 g de cada item do plano. Ausente ou com falha = itens sem valores. */
  calc?: CalcFn;
}

export const defaultDeps: ConfirmDeps = {
  createAssessment: createBodyAssessment,
  saveNutrition: saveNutritionPlan,
  saveWorkout: saveWorkoutPlan,
  registerDocument: registerPatientDocument,
  resolve: resolveDocRead,
  removeObject: removeDocumentObject,
  calc: calcItemsForPlan,
};

export interface ConfirmArgs {
  kind: DocKind;
  patientId: string;
  professionalId: string | null;
  /** Disciplina cobre o que o documento vira? (defesa em profundidade; o banco decide de novo). */
  canWrite: boolean;
  readId: string;
  path: string;
  mime: string | null;
  size: number | null;
  result: DocReadResult;
  state: ConferenceState;
  today: string;
}

/** O que já foi feito: permite repetir só o que falhou (nunca gravar o plano duas vezes). */
export interface ConfirmProgress {
  wrote: boolean;
  documentId: string | null;
}
export const freshProgress = (): ConfirmProgress => ({ wrote: false, documentId: null });

export interface ConfirmOutcome {
  /** null = treino ditado ou escrito (não há arquivo). */
  documentId: string | null;
  /** Rastro de quem confirmou, em segundo plano (a tela não espera por ele). false = os dados e o documento foram salvos,
   *  mas o rastro não chegou (avisar sem desfazer). */
  traced: Promise<boolean>;
}

export async function confirmImport(a: ConfirmArgs, progress: ConfirmProgress = freshProgress(), deps: ConfirmDeps = defaultDeps): Promise<ConfirmOutcome> {
  if (!a.canWrite) throw new WriteForbiddenError(DOC_KIND_SURFACE[a.kind]);
  // Portão: nenhum incerto sem conferir e nenhum valor recusado pelas regras.
  if (!conferenceStatus(a.kind, a.result, a.state, a.today).canConfirm) throw new ConferenceBlockedError();

  // Validação antes de qualquer gravação: valor recusado não grava nada (nem o documento).
  let job: (() => Promise<unknown>) | null = null;
  if (!progress.wrote) {
    if (a.kind === "bioimpedancia") {
      const v = buildAssessment(a.state, a.today);
      if (!v.ok) throw new ImportValidationError(v.error);
      job = () => deps.createAssessment({ ...v.value, patientId: a.patientId, professionalId: a.professionalId });
    } else if (a.kind === "dieta") {
      const built = buildMeals(a.result, a.state).filter((m) => m.items.length > 0);
      if (built.length === 0) throw new ImportValidationError("Nenhuma refeição para salvar.");
      job = async () => deps.saveNutrition({ patientId: a.patientId, professionalId: a.professionalId, title: IMPORTED_PLAN_TITLE.dieta, meals: await enrichMeals(built, deps.calc) });
    } else {
      const workouts = buildWorkouts(a.result, a.state).filter((w) => w.exercises.length > 0);
      if (workouts.length === 0) throw new ImportValidationError("Nenhum exercício para salvar.");
      job = () => deps.saveWorkout({ patientId: a.patientId, professionalId: a.professionalId, title: IMPORTED_PLAN_TITLE.treino, goal: null, workouts, weekBlocks: buildWeekBlocks(a.result, a.state) });
    }
  }
  const write = async () => {
    if (!job) return;
    await job();
    progress.wrote = true;
  };
  const doc = async () => {
    if (progress.documentId || !a.path) return;
    const doc = await deps.registerDocument({
      patientId: a.patientId,
      path: a.path,
      mime: a.mime,
      size: a.size,
      kind: a.kind === "bioimpedancia" ? "exam" : "report",
      title: documentTitle(a.kind, a.result.mode, a.today),
      uploadedByProfessionalId: a.professionalId,
    });
    progress.documentId = doc.id;
  };
  // Plano (com a calculadora) e documento ao mesmo tempo: um não depende do outro, e o progresso deixa repetir só o que falhou.
  const [w, d] = await Promise.allSettled([write(), doc()]);
  if (w.status === "rejected") throw w.reason;
  if (d.status === "rejected") throw d.reason;
  if (a.path && !progress.documentId) throw new Error("documento não registrado");

  const blocks = blocksLog(a.kind, a.result, a.state, a.today);
  const traced = deps.resolve(a.readId, "confirmado", { fieldsCorrected: correctedCount(a.result, a.state), documentId: progress.documentId, ...(blocks.length ? { blocks } : {}) })
    .then(() => true, () => false);
  return { documentId: progress.documentId, traced };
}

/** Descartar: nada vai para a ficha nem para Documentos; só o rastro da decisão. */
export async function discardImport(readId: string, path: string, deps: ConfirmDeps = defaultDeps): Promise<void> {
  try {
    await deps.resolve(readId, "descartado");
  } catch {
    // rastro é best-effort aqui: descartar nunca trava o profissional
  }
  if (path) await deps.removeObject(path);
}
