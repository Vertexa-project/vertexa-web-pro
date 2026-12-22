// Pedidos de exame anteriores do paciente (#3428 C09). Só leitura, com o acesso de quem está logado (RLS); 3 consultas em paralelo, sem N+1.
import { supabase } from "@/lib/supabase";
import type { PastOrder, PastResult } from "@/lib/domain/examHistory";

interface OrderRow { id: string; title: string; created_at: string; document_id: string | null; items: Array<{ name: string; position: number; received_at: string | null }> | null }
interface BlockRow { document_id: string; position: number; template_id: string | null; title: string; requests: string }

export async function listPastExams(patientId: string): Promise<{ orders: PastOrder[]; results: PastResult[] }> {
  const [o, b, r] = await Promise.all([
    supabase.from("exam_orders").select("id, title, created_at, document_id, items:exam_order_items ( name, position, received_at )").eq("patient_id", patientId).order("created_at", { ascending: false }).limit(20),
    supabase.from("clinical_document_exam_blocks").select("document_id, position, template_id, title, requests").eq("patient_id", patientId),
    supabase.from("patient_documents").select("exam_name, exam_date").eq("patient_id", patientId).not("exam_name", "is", null).not("exam_date", "is", null).order("exam_date", { ascending: false }).limit(100),
  ]);
  if (o.error) throw o.error;
  if (b.error) throw b.error;
  const byDoc = new Map<string, BlockRow[]>();
  for (const x of (b.data ?? []) as BlockRow[]) byDoc.set(x.document_id, [...(byDoc.get(x.document_id) ?? []), x]);
  const orders = ((o.data ?? []) as unknown as OrderRow[]).map((row): PastOrder => {
    const items = [...(row.items ?? [])].sort((x, y) => x.position - y.position);
    const blocks = (row.document_id ? byDoc.get(row.document_id) ?? [] : []).sort((x, y) => x.position - y.position);
    return {
      id: row.id, title: row.title, date: row.created_at,
      blocks: blocks.length ? blocks.map((x) => ({ templateId: x.template_id, title: x.title, requests: x.requests })) : items.map((i) => ({ templateId: null, title: i.name, requests: i.name })),
      received: items.filter((i) => i.received_at).map((i) => ({ name: i.name, date: i.received_at! })),
    };
  });
  // resultado anexado com nome e data: se a leitura falhar, o aviso de pedido continua valendo
  return { orders, results: ((r.data ?? []) as Array<{ exam_name: string; exam_date: string }>).map((x) => ({ name: x.exam_name, date: x.exam_date })) };
}
