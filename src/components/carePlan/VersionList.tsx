// Histórico: cada aprovação é uma versão, com quem aprovou e quando.
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlanVersions } from "@/hooks/useReturnReport";
import { getDocumentSignedUrl } from "@/lib/api/documents";

const when = (iso: string) => new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });

export function VersionList({ patientId }: { patientId: string }) {
  const q = usePlanVersions(patientId);
  const [failed, setFailed] = useState(false);
  async function open(path: string) {
    setFailed(false);
    // a aba abre já no clique; o endereço chega depois (senão o navegador bloqueia)
    const tab = window.open("", "_blank");
    try {
      const url = await getDocumentSignedUrl(path);
      if (tab) tab.location.replace(url); else window.location.assign(url);
    } catch {
      tab?.close();
      setFailed(true);
    }
  }
  return (
    <section aria-label="Versões aprovadas" className="space-y-2 rounded-md border p-3">
      <h2 className="text-sm font-semibold">Versões aprovadas</h2>
      {q.isLoading ? <Skeleton className="h-10 w-full" /> : q.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível ler o histórico.</p> : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">Nenhuma ainda.</p>
      ) : (
        <ul className="divide-y">
          {q.data.map((v) => (
            <li key={v.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span className="min-w-0 break-words">Versão {v.version} · {when(v.approvedAt)}{v.approvedBy ? ` · ${v.approvedBy}` : ""}</span>
              {v.filePath ? <Button type="button" size="sm" variant="outline" onClick={() => void open(v.filePath!)} aria-label={`Abrir o PDF da versão ${v.version}`}>Abrir</Button> : null}
            </li>
          ))}
        </ul>
      )}
      {failed ? <p role="alert" className="text-sm text-destructive">Não foi possível abrir o arquivo.</p> : null}
    </section>
  );
}
