"use server";
import { exigirPerfil } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { C } from "@/lib/rotina/regras";

// Escritas da aba Rotina vendedor. Tudo pelo cliente com login (a RLS limita a empresa aberta).
const DIA = /^\d{4}-\d{2}-\d{2}$/, HORA = /^\d{2}:\d{2}$/;
const pessoaValida = (id: string) => C.people.some((p) => p.id === id);
const passoValido = (pop: string, passo: number) => C.pops.some((p) => p.id === pop && p.steps.some((s) => s.id === passo));
// calendario de workshops e responsaveis: so gestor e administrador alteram (o SDR so consulta). A RLS repete a regra.
const SEM_PERMISSAO = "Só gestor e administrador alteram as configurações.";
const podeConfigurar = async () => (await exigirPerfil()).papel !== "vendedor";
// tabela ausente (PGRST205 / 42P01) = o SQL da aba ainda nao foi rodado
const erroDe = (e: { message: string; code?: string } | null) =>
  !e ? null : e.code === "PGRST205" || e.code === "42P01" ? "Não salvou: as tabelas da Rotina vendedor ainda não existem. Rode supabase/rotina_vendedor.sql no SQL Editor do Supabase." : `Não salvou: ${e.message}`;

export async function salvarWorkshop(data: string, hora: string): Promise<string | null> {
  if (!(await podeConfigurar())) return SEM_PERMISSAO;
  if (!DIA.test(data) || !HORA.test(hora)) return "Data ou horário inválido.";
  const db = await createClient();
  const { error } = await db.from("rotina_workshops").upsert({ data, hora_inicio: hora }, { onConflict: "org_id,data" });
  return erroDe(error);
}

export async function tirarWorkshop(data: string): Promise<string | null> {
  if (!(await podeConfigurar())) return SEM_PERMISSAO;
  if (!DIA.test(data)) return "Data inválida.";
  const db = await createClient();
  const { error } = await db.from("rotina_workshops").delete().eq("data", data);
  return erroDe(error);
}

// passo = null troca o responsavel de todos os passos do POP de uma vez
export async function definirResponsavel(pop: string, passo: number | null, pessoaId: string): Promise<string | null> {
  const perfil = await exigirPerfil();
  if (perfil.papel === "vendedor") return SEM_PERMISSAO;
  if (!pessoaValida(pessoaId)) return "Pessoa inválida.";
  const p = C.pops.find((x) => x.id === pop);
  if (!p || (passo !== null && !passoValido(pop, passo))) return "Passo inválido.";
  const passos = passo === null ? p.steps.map((s) => s.id) : [passo];
  const db = await createClient();
  const agora = new Date().toISOString();
  const { error } = await db.from("rotina_responsaveis").upsert(
    passos.map((id) => ({ pop_id: pop, passo_id: id, pessoa_id: pessoaId, alterado_por: perfil.id, alterado_em: agora })),
    { onConflict: "org_id,pop_id,passo_id" },
  );
  return erroDe(error);
}

export async function marcarFeito(data: string, pessoaId: string, chave: string, feito: boolean): Promise<string | null> {
  await exigirPerfil();
  if (!DIA.test(data) || !pessoaValida(pessoaId) || !chave || chave.length > 80) return "Item inválido.";
  const db = await createClient();
  const { error } = feito
    ? await db.from("rotina_tarefas_feitas").upsert({ data, pessoa_id: pessoaId, chave }, { onConflict: "org_id,data,pessoa_id,chave", ignoreDuplicates: true })
    : await db.from("rotina_tarefas_feitas").delete().eq("data", data).eq("pessoa_id", pessoaId).eq("chave", chave);
  return erroDe(error);
}
