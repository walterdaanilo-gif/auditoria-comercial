import Link from "next/link";
import { notFound } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirGestor } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import AutoRefresh from "@/components/AutoRefresh";
import { exigirPerfil } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fmtData, fmtHora, telefone, um } from "@/lib/format";
import { type Auditoria, type Mensagem } from "@/lib/types";
import PainelAuditoria from "@/components/PainelAuditoria";

export const dynamic = "force-dynamic";

// Pede ao worker para auditar esta conversa na proxima rodada (passa por cima dos filtros das Configuracoes)
async function auditarAgora(fd: FormData) {
  "use server";
  await exigirGestor();
  const id = String(fd.get("id") || "");
  await createAdminClient().from("conversas").update({ auditar_agora: true, nao_auditar: false }).eq("id", id);
  revalidatePath(`/conversas/${id}`);
}
// Tira a nota desta conversa (sai das medias e do painel); a conversa e as mensagens continuam guardadas
async function removerAuditoria(fd: FormData) {
  "use server";
  await exigirGestor();
  const id = String(fd.get("id") || "");
  await createAdminClient().from("auditorias").delete().eq("conversa_id", id);
  await createAdminClient().from("conversas").update({ auditar_agora: false, auditar_rapido: false, nao_auditar: true }).eq("id", id); // a automatica nao refaz
  revalidatePath(`/conversas/${id}`); revalidatePath("/");
}

export default async function ConversaDetalhe({ params: paramsP }: { params: Promise<{ id: string }> }) {
  const params = await paramsP;
  const perfil = await exigirPerfil();
  const supabase = await createClient();
  const { data: conversa } = await supabase.from("conversas").select("*, profiles(nome), auditorias(*)").eq("id", params.id).maybeSingle();
  if (!conversa) notFound(); // a RLS tambem esconde conversas de outros vendedores
  const [{ data: msgs }, { data: agendaRows }] = await Promise.all([
    supabase.from("mensagens").select("id,remetente,texto,tipo,transcricao,enviada_em").eq("conversa_id", params.id).order("enviada_em"),
    supabase.from("reunioes_agenda").select("inicio,link,erro").eq("conversa_id", params.id).limit(1),
  ]);
  const naAgenda = (agendaRows ?? [])[0] as { inicio: string; link: string | null; erro: string | null } | undefined;
  const a = um<Auditoria>(conversa.auditorias as any);
  const respondeu = (msgs ?? []).some((m: any) => m.remetente === "vendedor") && (msgs ?? []).some((m: any) => m.remetente === "cliente");
  const vendedor = um<{ nome: string }>(conversa.profiles as any)?.nome ?? "Vendedor";

  return (
    <div className="space-y-4">
      <AutoRefresh segundos={60} />
      <div><Link href="/conversas" className="text-sm text-brand">← Conversas</Link>
        <h1 className="page-title">{conversa.contato_nome || telefone(conversa.telefone || conversa.contato)} {conversa.contato_nome && conversa.telefone && <span className="text-base font-normal text-mute">{telefone(conversa.telefone)}</span>} <span className="text-sm font-normal text-mute">· {vendedor} · {fmtData(conversa.data)}</span>{conversa.canal === "importada" && <span className="chip ml-2 align-middle border-line text-sm font-normal text-mute">importada</span>}</h1></div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card">
          <div className="label mb-2">Conversa</div>
          <div className="flex max-h-[70vh] flex-col gap-2 overflow-auto">
            {((msgs ?? []) as Mensagem[]).map((m) => (
              <div key={m.id} className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${m.remetente === "vendedor" ? "self-end bg-side-active border border-side-edge" : "self-start bg-track"}`}>
                {m.tipo === "audio" ? <><span className="text-mute">🎙 áudio</span>{m.transcricao ? `: ${m.transcricao}` : " (transcrevendo...)"}</> : m.texto || `[${m.tipo}]`}
                <div className="mt-0.5 text-[11px] text-mute">{m.remetente === "vendedor" ? vendedor : "Cliente"} · {fmtHora(m.enviada_em)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="label">Auditoria{a?.manual && <span className="ml-2 normal-case tracking-normal">· feita pelo Auditar agora</span>}</div>
            {perfil.papel !== "vendedor" && (conversa.auditar_agora
              ? <span className="text-xs text-warn">Na fila: o Cabueta roda em até 1 minuto</span>
              : <span className="flex gap-2">
                  <form action={auditarAgora}><input type="hidden" name="id" value={conversa.id} /><button className="btn-ghost !py-1 text-xs">{a ? "Auditar de novo" : "Auditar agora"}</button></form>
                  {a && <form action={removerAuditoria}><input type="hidden" name="id" value={conversa.id} /><button className="btn-ghost !py-1 text-xs text-bad" title="Tira a nota desta conversa das médias; a conversa continua guardada">Remover auditoria</button></form>}
                </span>)}
          </div>
          {a ? (
            <PainelAuditoria a={a} naAgenda={naAgenda} />
          ) : <p className="page-sub">{!respondeu ? "Sem auditoria: o lead ainda não respondeu. Só conversas com resposta do lead recebem nota." : conversa.canal === "importada" ? "Conversa importada. O worker dá a nota em até 5 minutos; esta tela atualiza sozinha." : "O lead respondeu. A nota sai quando a conversa fica parada (padrão 2h) ou na rodada final do dia; esta tela atualiza sozinha."}</p>}
        </div>
      </div>
    </div>
  );
}
