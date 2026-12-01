// Pedidos de exame do paciente com itens entregues aos poucos (Quadro #2114 · E6). "3 de 5 entregues"; o pedido só some do Hoje quando todos chegam.
import { useState } from "react";
import { Check, FlaskConical, Loader2, Plus, Trash2, Undo2, X } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCreateExamOrder, useDeleteExamOrder, usePatientExamOrders, useSetExamItem } from "@/hooks/useSecretary";
import { isoDateBRText } from "@/lib/domain/patientReminders";
import { dueInfo, examMissingText, examProgress, examProgressText, type ExamItemStatus } from "@/lib/domain/secretary";
import { todayIsoBR } from "@/lib/domain/stockMoves";

const MAX_ITEMS = 30;
const parseItems = (raw: string): string[] => {
  const seen = new Set<string>();
  return raw.split(/\n|;/).map((s) => s.trim()).filter((s) => {
    const k = s.toLowerCase();
    if (!s || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

function NewOrderDialog({ patientId, patientName, onClose }: { patientId: string; patientName: string; onClose: () => void }) {
  const create = useCreateExamOrder();
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<string | null>(null);
  const items = parseItems(raw);
  const invalid = items.length === 0 ? "Escreva ao menos um exame (um por linha)." : items.length > MAX_ITEMS ? `No máximo ${MAX_ITEMS} exames por pedido.` : items.some((i) => i.length > 80) ? "Cada exame tem até 80 caracteres." : null;

  const save = () => {
    if (invalid) { setError(invalid); return; }
    setError(null);
    create.mutateAsync({ patientId, title, dueOn: dueOn || null, items }).then(onClose).catch(() => setError("Não foi possível salvar o pedido. Tente novamente."));
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Novo pedido de exames</DialogTitle>
          <DialogDescription>{patientName}. Os exames podem chegar aos poucos; o pedido fica no Hoje até chegarem todos.</DialogDescription>
        </DialogHeader>
        <DialogBody className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="exam-order-title">Nome do pedido (opcional)</Label>
            <Input id="exam-order-title" value={title} maxLength={80} placeholder="ex.: Check-up de dezembro" onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="exam-order-due">Prazo para entregar (opcional)</Label>
            <Input id="exam-order-due" type="date" className="w-auto max-w-full" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="exam-order-items">Exames, um por linha</Label>
            <Textarea id="exam-order-items" rows={6} value={raw} placeholder={"Hemograma\nGlicemia\nTSH"} onChange={(e) => setRaw(e.target.value)} />
            <p className="text-xs text-muted-foreground">{items.length} {items.length === 1 ? "exame" : "exames"}</p>
          </div>
          {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={save} disabled={create.isPending}>
            {create.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            Salvar pedido
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ExamOrdersCard({ patientId, patientName }: { patientId: string; patientName: string }) {
  const { data, isLoading, isError, refetch } = usePatientExamOrders(patientId);
  const setItem = useSetExamItem();
  const remove = useDeleteExamOrder();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const today = todayIsoBR();

  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch(() => setError("Não foi possível concluir. Tente novamente."));
  };
  const change = (itemId: string, status: ExamItemStatus) => run(() => setItem.mutateAsync({ itemId, status }));

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <FlaskConical className="h-4 w-4 text-muted-foreground" aria-hidden />
          Pedidos de exame
        </CardTitle>
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden />
          Pedido
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <Skeleton className="h-12 w-full" />
        ) : isError ? (
          <p className="text-sm text-muted-foreground">Não foi possível carregar. <button type="button" className="underline" onClick={() => refetch()}>Tentar de novo</button></p>
        ) : (data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pedido de exames. Cadastre os exames pedidos; conforme chegam, marque como recebido e acompanhe o “3 de 5” aqui e no Hoje.</p>
        ) : (
          <ul className="space-y-4">
            {(data ?? []).map((o) => {
              const p = examProgress(o.items);
              const due = o.due_on ? dueInfo(o.due_on, today) : null;
              return (
                <li key={o.id} className="min-w-0 space-y-2 rounded-md border p-3" data-testid="pedido-exame">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="break-words text-sm font-medium text-foreground">{o.title?.trim() || "Pedido de exames"}</p>
                      <p className="text-xs text-muted-foreground">{o.due_on ? `Prazo ${isoDateBRText(o.due_on)}` : "Sem prazo"}{p.complete ? " · completo" : ` · ${examMissingText(p.pending)}`}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {due?.overdue && !p.complete ? <Badge tone="destructive">Atrasado</Badge> : null}
                      <Badge tone={p.complete ? "success" : "muted"} data-testid="pedido-contador">{examProgressText(p.delivered, p.total)}</Badge>
                      <Button size="sm" variant="ghost" className="text-muted-foreground hover:text-destructive" aria-label={`Apagar pedido ${o.title?.trim() || "de exames"}`} disabled={remove.isPending} onClick={() => run(() => remove.mutateAsync(o.id))}>
                        <Trash2 className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  </div>
                  <ul className="divide-y">
                    {o.items.map((i) => (
                      <li key={i.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-1.5">
                        <span className={`min-w-0 break-words text-sm ${i.status === "pending" ? "text-foreground" : "text-muted-foreground"} ${i.status === "dismissed" ? "line-through" : ""}`}>
                          {i.name}
                          {i.status === "received" ? " · recebido" : i.status === "dismissed" ? " · dispensado" : ""}
                        </span>
                        <span className="flex flex-wrap gap-1">
                          {i.status === "pending" ? (
                            <>
                              <Button size="sm" variant="ghost" aria-label={`Marcar recebido: ${i.name}`} disabled={setItem.isPending} onClick={() => change(i.id, "received")}><Check className="h-4 w-4" aria-hidden />Recebido</Button>
                              <Button size="sm" variant="ghost" aria-label={`Dispensar: ${i.name}`} disabled={setItem.isPending} onClick={() => change(i.id, "dismissed")}><X className="h-4 w-4" aria-hidden />Dispensar</Button>
                            </>
                          ) : (
                            <Button size="sm" variant="ghost" aria-label={`Reabrir: ${i.name}`} disabled={setItem.isPending} onClick={() => change(i.id, "pending")}><Undo2 className="h-4 w-4" aria-hidden />Reabrir</Button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </li>
              );
            })}
          </ul>
        )}
        {error ? <p className="text-sm text-destructive" role="alert">{error}</p> : null}
      </CardContent>
      {open ? <NewOrderDialog patientId={patientId} patientName={patientName} onClose={() => setOpen(false)} /> : null}
    </Card>
  );
}
