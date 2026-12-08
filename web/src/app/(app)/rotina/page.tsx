import { exigirPerfil } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { iso, somarDias, type Responsaveis, type Workshop } from "@/lib/rotina/regras";
import RotinaVendedor from "./RotinaVendedor";

export const dynamic = "force-dynamic";
export const metadata = { title: "Rotina vendedor · Cabueta do Elon Musk" };

export default async function Rotina() {
  const perfil = await exigirPerfil();
  const db = await createClient();
  const hoje = iso(new Date());
  // caixas marcadas de 90 dias para tras ate 60 para a frente (o resto nao aparece na tela Hoje sem trocar o dia)
  const [ws, resp, feitos] = await Promise.all([
    db.from("rotina_workshops").select("data,hora_inicio").order("data"),
    db.from("rotina_responsaveis").select("pop_id,passo_id,pessoa_id"),
    db.from("rotina_tarefas_feitas").select("data,pessoa_id,chave").gte("data", somarDias(hoje, -90)).lte("data", somarDias(hoje, 60)).limit(20000),
  ]);
  const erro = ws.error ?? resp.error ?? feitos.error;
  const workshops: Workshop[] = (ws.data ?? []).map((w: { data: string; hora_inicio: string }) => ({ data: w.data, hora: String(w.hora_inicio).slice(0, 5) }));
  const responsaveis: Responsaveis = Object.fromEntries((resp.data ?? []).map((r: { pop_id: string; passo_id: number; pessoa_id: string }) => [`${r.pop_id}:${r.passo_id}`, r.pessoa_id]));
  const feito = (feitos.data ?? []).map((f: { data: string; pessoa_id: string; chave: string }) => `${f.data}|${f.pessoa_id}|${f.chave}`);
  return (
    <RotinaVendedor
      hoje={hoje}
      nomePerfil={perfil.nome}
      podeEditar={perfil.papel !== "vendedor"}
      workshops={workshops}
      responsaveis={responsaveis}
      feitos={feito}
      erro={erro ? "As tabelas da Rotina vendedor ainda não existem ou não abriram. Rode supabase/rotina_vendedor.sql no SQL Editor." : null}
    />
  );
}
