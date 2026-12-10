import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirGestor, exigirPerfil } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import AutoRefresh from "@/components/AutoRefresh";
import PainelAuditoria from "@/components/PainelAuditoria";
import { duracao, fmtData, fmtHora, telefone, um } from "@/lib/format";
import type { Auditoria } from "@/lib/types";

export const dynamic = "force-dynamic";

// Detalhe da ligacao no mesmo formato da conversa: gravacao e transcricao a esquerda, o mesmo painel de auditoria a direita
async function auditarDeNovo(fd: FormData) {
  "use server";
  await exigirGestor();
  const id = String(fd.get("id") || "");
  const db = createAdminClient();
  await db.from("auditorias").delete().eq("ligacao_id", id); // o worker refaz a nota no proximo minuto
  await db.from("ligacoes").update({ nao_auditar: false }).eq("id", id);
  revalidatePath(`/ligacoes/${id}`); revalidatePath("/ligacoes");
}
async function removerAuditoria(fd: FormData) {
  "use server";
  await exigirGestor();
  const id = String(fd.get("id") || "");
  const db = createAdminClient();
  await db.from("auditorias").delete().eq("ligacao_id", id);
  await db.from("ligacoes").update({ nao_auditar: true }).eq("id", id); // a automatica nao refaz
  revalidatePath(`/ligacoes/${id}`); revalidatePath("/ligacoes"); revalidatePath("/");
}
const dia = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

export default async function LigacaoDetalhe({ params: paramsP }: { params: Promise<{ id: string }> }) {
  const params = await paramsP;
  const perfil = await exigirPerfil();
  const supabase = await createClient();
  const { data: l } = await supabase.from("ligacoes").select("*, profiles(nome), auditorias(*)").eq("id", params.id).maybeSingle();
  if (!l) notFound(); // a RLS tambem esconde ligacoes de outros vendedores
  const a = um<Auditoria>(l.auditorias as any);
  const vendedor = um<{ nome: string }>(l.profiles as any)?.nome ?? "Vendedor";
  const audio = l.audio_url ? (await supabase.storage.from("audios").createSignedUrl(l.audio_url, 3600)).data?.signedUrl : null;
  const contato = /^\d{10,13}$/.test(l.contato) ? telefone(l.contato) : l.contato;
  const gestor = perfil.papel !== "vendedor";
  const transcrita = !!l.transcricao && !String(l.transcricao).startsWith("[");

  return (
    <div className="space-y-4">
      <AutoRefresh segundos={60} />
      <div><Link href="/ligacoes" className="text-sm text-brand">← Ligações</Link>
        <h1 className="page-title">{contato} <span className="text-sm font-normal text-mute">· {vendedor} · {fmtData(dia(l.iniciada_em))} {fmtHora(l.iniciada_em)}{l.duracao_seg ? ` · ${duracao(l.duracao_seg)}` : ""}</span>{l.origem === "manual" && <span className="chip ml-2 align-middle border-line text-sm font-normal text-mute">gravação</span>}</h1></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="label mb-2">Ligação</div>
          {audio && <audio controls src={audio} className="mb-3 w-full" />}
          <div className="max-h-[70vh] overflow-auto whitespace-pre-wrap rounded-xl bg-track px-3 py-2 text-sm">
            {l.transcricao || (l.audio_url ? "Transcrevendo... esta tela atualiza sozinha." : "Ligação sem gravação: o WhatsApp não grava o áudio. Envie a gravação na tela Ligações para a IA auditar.")}
          </div>
        </div>
        <div className="card">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="label">Auditoria</div>
            {gestor && transcrita && (
              <span className="flex gap-2">
                <form action={auditarDeNovo}><input type="hidden" name="id" value={l.id} /><button className="btn-ghost !py-1 text-xs">{a ? "Auditar de novo" : "Auditar agora"}</button></form>
                {a && <form action={removerAuditoria}><input type="hidden" name="id" value={l.id} /><button className="btn-ghost !py-1 text-xs text-bad" title="Tira a nota desta ligação das médias; a ligação continua guardada">Remover auditoria</button></form>}
              </span>)}
          </div>
          {a ? <PainelAuditoria a={a} tempos={false} />
            : <p className="page-sub">{l.nao_auditar ? "A auditoria desta ligação foi removida. Use Auditar agora para refazer." : !l.audio_url ? "Sem gravação, sem nota." : !l.transcricao ? "Transcrevendo o áudio. A nota sai em cerca de 2 minutos; esta tela atualiza sozinha." : !transcrita ? `Não deu para auditar: ${String(l.transcricao).slice(1, -1)}.` : "Transcrita. A nota sai no próximo minuto, com a mesma rubrica das conversas; esta tela atualiza sozinha."}</p>}
        </div>
      </div>
    </div>
  );
}
