"use server";
import { exigirPerfil } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

// Botao "Atualizar" da apresentacao: dispara agora TODAS as rotinas que alimentam o painel, as mesmas que rodam sozinhas por tempo:
// vendas do CRM (crm-vendas), funil/etapas do CRM (crm-sync) e o worker (rapido = WhatsApp e audios, ciclo = auditoria e importacao
// de conversas, crm = follow-ups e ligacoes). Os tokens ficam no banco (funcoes security definer); a tela recebe so os numeros dos pedidos.
// Quem ve a apresentacao pode pedir: as rotinas so leem as fontes e gravam no banco, nao mostram nada de outra pessoa.
// essenciais = o que muda o faturamento e o funil (vendas e etapas do CRM): o botao espera so por elas.
// demais = WhatsApp, auditoria (IA), ligacoes e follow-ups: pesadas, terminam em segundo plano e a tela se atualiza de novo quando acabam.
export async function atualizarTudoAgora(): Promise<{ essenciais?: number[]; demais?: number[]; erro?: string }> {
  await exigirPerfil();
  const db = createAdminClient();
  const pegar = (r: { error: unknown; data: unknown }) => (!r.error && r.data != null ? [Number(r.data)] : []);
  const [vendas, sync, rapido, ciclo, crm, followups] = await Promise.all([
    db.rpc("crm_disparar_vendas"), db.rpc("crm_disparar_sync"),
    db.rpc("worker_disparar", { p_tarefa: "rapido" }), db.rpc("worker_disparar", { p_tarefa: "ciclo" }), db.rpc("worker_disparar", { p_tarefa: "crm" }),
    db.rpc("worker_disparar", { p_tarefa: "followups" }), // refaz o retrato dos follow-ups atrasados na hora
  ]);
  const essenciais = [...pegar(vendas), ...pegar(sync)], demais = [...pegar(rapido), ...pegar(ciclo), ...pegar(crm), ...pegar(followups)];
  if (!essenciais.length && !demais.length) return { erro: "Não foi possível pedir a atualização agora." };
  return { essenciais, demais };
}

// Quantas das rotinas disparadas ja responderam (pulou = ja havia uma igual rodando, que termina em seguida)
export async function statusAtualizacao(ids: number[]): Promise<{ prontos: number; total: number; falhas: number }> {
  await exigirPerfil();
  const lista = (Array.isArray(ids) ? ids : []).filter((i) => Number.isInteger(i) && i > 0).slice(0, 10);
  const db = createAdminClient();
  let prontos = 0, falhas = 0;
  await Promise.all(lista.map(async (id) => {
    const { data } = await db.rpc("crm_resposta_disparo", { p_id: id });
    const r = (Array.isArray(data) ? data[0] : data) as { status_code: number | null; pulou: boolean } | undefined;
    if (!r) return;
    prontos++;
    if (!(r.status_code === 200 || r.pulou)) falhas++;
  }));
  return { prontos, total: lista.length, falhas };
}
