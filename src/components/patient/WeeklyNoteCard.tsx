import { useEffect, useMemo, useRef, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { weekPointsQuery } from "@/hooks/weekPointsQuery";
import { getWeeklyNote, setWeeklyNote } from "@/lib/api/weeklyNote";
import { mondayKey, noteError, NOTE_MAX } from "@/lib/domain/weeklyNote";
import { noteSuggestion } from "@/lib/domain/weekPoints";

/** Recado da equipe no card de pontos do app. Só aparece depois que um profissional publica; a sugestão é rascunho daqui. */
export function WeeklyNoteCard({ patientId }: { patientId: string }) {
  const week = mondayKey(new Date());
  const qc = useQueryClient();
  const key = useMemo(() => ["weeklyNote", patientId, week], [patientId, week]);
  const saved = useQuery({ queryKey: key, queryFn: () => getWeeklyNote(patientId, week) });
  const [text, setText] = useState("");
  const points = useQuery(weekPointsQuery(patientId));
  const suggestion = points.data ? noteSuggestion(points.data) : "";
  // Traz o recado salvo uma única vez (e de novo ao trocar de semana/paciente): não pisa no que a pessoa está digitando.
  const loadedFor = useRef<string | null>(null);
  const touched = useRef(false);
  useEffect(() => {
    if (saved.data !== undefined && loadedFor.current !== key.join("|")) {
      loadedFor.current = key.join("|");
      if (!touched.current) setText(saved.data ?? "");
    }
  }, [saved.data, key]);
  const save = useMutation({
    mutationFn: () => setWeeklyNote(patientId, week, text),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: key }), qc.invalidateQueries({ queryKey: weekPointsQuery(patientId).queryKey })]),
  });
  const err = noteError(text);
  const dirty = text.trim() !== (saved.data ?? "");
  // recado gravado que o app não mostra (escrito por quem não é profissional): publicar de novo o assina
  const unsigned = Boolean(saved.data) && points.data !== undefined && points.data.note === null;

  // Sem acesso clínico o banco recusa publicar: o bloco nem aparece.
  if ((points.error as { code?: string } | null)?.code === "42501") return null;

  return (
    <Card data-testid="weekly-note">
      <CardHeader className="flex-row items-center gap-2 space-y-0">
        <MessageSquareText className="h-4 w-4 text-primary" aria-hidden />
        <CardTitle className="text-base">Recado da semana</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-xs text-muted-foreground">
          O paciente só vê o recado depois que você publicar, com o seu nome e a data. Em branco, não aparece recado.
        </p>
        {suggestion && !saved.data && text.trim() !== suggestion ? (
          <div className="rounded-md border border-dashed p-3" data-testid="note-draft">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Rascunho sugerido · o paciente não vê</p>
            <p className="mt-1 text-sm text-foreground">{suggestion}</p>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => { touched.current = true; setText(suggestion); }}>
              Usar rascunho
            </Button>
          </div>
        ) : null}
        <Textarea
          aria-label="Recado da semana"
          value={text}
          onChange={(e) => { touched.current = true; setText(e.target.value); }}
          placeholder="Ex.: Ótima semana! Vamos subir a carga do treino B."
          rows={3}
        />
        <div className="flex items-center justify-between gap-3">
          <span className={`text-xs ${err ? "text-destructive" : "text-muted-foreground"}`}>{`${text.trim().length}/${NOTE_MAX}`}</span>
          <div className="flex items-center gap-3">
            {save.isError ? <span className="text-xs text-destructive" role="alert">Não foi possível salvar.</span> : null}
            {save.isSuccess && !dirty ? <span className="text-xs text-muted-foreground">{text.trim() ? "Publicado" : "Recado retirado"}</span> : null}
            <Button size="sm" onClick={() => save.mutate()} disabled={Boolean(err) || !(dirty || unsigned) || save.isPending}>
              {text.trim() === "" && saved.data ? "Retirar recado" : "Aprovar e publicar"}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
