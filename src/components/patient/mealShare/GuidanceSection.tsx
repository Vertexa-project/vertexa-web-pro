// Orientações do plano: cards com emoji, título e texto; adicionar, apagar, reordenar (subir/descer e arrastar), ligar a uma refeição, aplicar e salvar modelo.
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { addGuidance, applyGuidanceModel, guidanceToModel, moveGuidance, removeGuidance, reorderGuidance, unfilledPlaceholders, updateGuidance } from "@/lib/domain/mealShare/editPlan";
import type { GuidanceModel, ShareGuidance, SharePlan } from "@/lib/domain/mealShare/types";
import { EmojiPicker } from "./EmojiPicker";
import { Field, Select, TextInput } from "./fields";

function GuidanceCard({ g, index, total, plan, update }: { g: ShareGuidance; index: number; total: number; plan: SharePlan; update: (fn: (p: SharePlan) => SharePlan) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: g.id });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={`space-y-2 rounded-md border bg-background p-3 ${isDragging ? "z-10 shadow-lg" : ""}`} data-testid="share-guidance">
      <div className="grid grid-cols-[auto_auto_minmax(0,1fr)] items-end gap-2">
        <button type="button" className="flex h-10 w-8 touch-none items-center justify-center text-muted-foreground" aria-label={`Arrastar ${g.titulo || "orientação"}`} {...attributes} {...listeners}>
          <GripVertical className="h-4 w-4" />
        </button>
        <EmojiPicker label="Emoji da orientação" value={g.emoji} onChange={(e) => update((p) => updateGuidance(p, g.id, { emoji: e }))} />
        <Field label="Título">
          <TextInput value={g.titulo} maxLength={80} onChange={(e) => update((p) => updateGuidance(p, g.id, { titulo: e.target.value }))} aria-label="Título da orientação" />
        </Field>
      </div>
      <Field label="Texto">
        <textarea value={g.texto} maxLength={1000} rows={3} onChange={(e) => update((p) => updateGuidance(p, g.id, { texto: e.target.value }))} aria-label="Texto da orientação" className="w-full rounded-md border border-input bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm" />
      </Field>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Aparece em" className="min-w-[10rem] flex-1">
          <Select value={g.refeicao_id ?? ""} onChange={(e) => update((p) => updateGuidance(p, g.id, { refeicao_id: e.target.value || null }))} aria-label="Onde a orientação aparece">
            <option value="">Na sua rotina</option>
            {plan.refeicoes.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="button" variant="outline" size="icon" onClick={() => update((p) => moveGuidance(p, g.id, -1))} disabled={index === 0} aria-label={`Subir ${g.titulo || "orientação"}`}>
          <ArrowUp className="h-4 w-4" />
        </Button>
        <Button type="button" variant="outline" size="icon" onClick={() => update((p) => moveGuidance(p, g.id, 1))} disabled={index === total - 1} aria-label={`Descer ${g.titulo || "orientação"}`}>
          <ArrowDown className="h-4 w-4" />
        </Button>
        <Button type="button" variant="ghost" size="icon" className="text-destructive" onClick={() => update((p) => removeGuidance(p, g.id))} aria-label={`Apagar ${g.titulo || "orientação"}`}>
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}

export interface GuidanceSectionProps {
  plan: SharePlan;
  update: (fn: (p: SharePlan) => SharePlan) => void;
  models: GuidanceModel[];
  canSaveModel: boolean;
  savingModel: boolean;
  onSaveModel: (name: string, orientations: GuidanceModel["orientations"]) => Promise<void>;
}

export function GuidanceSection({ plan, update, models, canSaveModel, savingModel, onSaveModel }: GuidanceSectionProps) {
  const ordered = [...plan.orientacoes].sort((a, b) => a.ordem - b.ordem);
  const [modelId, setModelId] = useState("");
  const [modelName, setModelName] = useState("");
  const [saved, setSaved] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const onDragEnd = (e: DragEndEvent) => {
    if (e.over && e.active.id !== e.over.id) update((p) => reorderGuidance(p, String(e.active.id), String(e.over?.id)));
  };
  const unfilled = unfilledPlaceholders(plan);
  const model = models.find((m) => m.id === modelId);

  return (
    <section className="space-y-3" aria-label="Orientações">
      <div>
        <h3 className="text-base font-semibold">Orientações</h3>
        <p className="text-xs text-muted-foreground">Cada uma é um card no PDF. Sem refeição, vai na página &quot;Na sua rotina&quot;.</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Aplicar modelo" className="min-w-[10rem] flex-1">
          <Select value={modelId} onChange={(e) => setModelId(e.target.value)} aria-label="Modelo de orientações">
            <option value="">Escolha um modelo</option>
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="button" variant="outline" disabled={!model} onClick={() => model && update((p) => applyGuidanceModel(p, model))}>
          Aplicar
        </Button>
      </div>
      {unfilled.length > 0 ? (
        <p role="status" className="rounded bg-warning/15 px-2 py-1 text-xs" data-testid="share-placeholders">
          Preencha o que está entre colchetes em: {unfilled.join(", ")}.
        </p>
      ) : null}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ordered.map((g) => g.id)} strategy={verticalListSortingStrategy}>
          <ul className="space-y-2">
            {ordered.map((g, i) => (
              <GuidanceCard key={g.id} g={g} index={i} total={ordered.length} plan={plan} update={update} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      <Button type="button" variant="outline" size="sm" onClick={() => update((p) => addGuidance(p))}>
        <Plus className="h-4 w-4" />
        Adicionar orientação
      </Button>
      {canSaveModel ? (
        <div className="flex flex-wrap items-end gap-2 border-t pt-3">
          <Field label="Salvar as orientações atuais como modelo" className="min-w-[10rem] flex-1">
            <TextInput value={modelName} maxLength={60} placeholder="Gestação, Hipertrofia..." onChange={(e) => setModelName(e.target.value)} aria-label="Nome do modelo" />
          </Field>
          <Button
            type="button"
            variant="outline"
            disabled={savingModel || !modelName.trim() || guidanceToModel(plan).length === 0}
            onClick={async () => {
              await onSaveModel(modelName.trim(), guidanceToModel(plan));
              setSaved(modelName.trim());
              setModelName("");
            }}
          >
            Salvar como modelo
          </Button>
          {saved ? (
            <p role="status" className="basis-full text-xs text-success">
              Modelo &quot;{saved}&quot; salvo.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
