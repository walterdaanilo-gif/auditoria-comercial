import { NextResponse, type NextRequest } from "next/server";
import { empresas, exigirGestor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { lerPeriodo } from "@/lib/periodo";
import { contaNoFaturamento, listarResultados, rotuloForma, rotuloProduto, type Resultado } from "@/lib/resultados";

// Exporta em CSV a base do faturamento do periodo: a MESMA lista da aba Resultados e da TV (listarResultados).
// Traz todas as linhas, inclusive as que nao somam, com o motivo, para conferir com outra fonte (ex.: o SSB).
// "Soma na TV" = contaNoFaturamento + venda da IA so de quem e do time (o mesmo filtro de visao-geral/dados.ts).
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const ORIGEM: Record<Resultado["origem"], string> = { crm: "CRM", ia: "IA (conversa)", manual: "Manual" };
const ETAPA: Record<string, string> = { inscrito_no_workshop: "Inscrito no workshop", venda_fechada: "Venda fechada", comprou_a_plataforma: "Comprou a plataforma", renovacao: "Renovação" };

function celula(v: unknown): string {
  const s = v == null ? "" : String(v);
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const reais = (n: number | null) => (n == null ? "" : n.toFixed(2).replace(".", ","));
const ddmmaaaa = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export async function GET(req: NextRequest) {
  const perfil = await exigirGestor();
  const { atual } = await empresas(perfil);
  const db = await createClient();
  const sp = req.nextUrl.searchParams;
  const periodo = lerPeriodo({ p: sp.get("p") ?? undefined, de: sp.get("de") ?? undefined, ate: sp.get("ate") ?? undefined }, "mes");
  const { data: orgAtual } = await db.rpc("org_atual");
  const org = (orgAtual as string) ?? atual?.id ?? "";

  const [res, rPerf, rInst] = await Promise.all([
    listarResultados(db, org, periodo.de, periodo.ate),
    db.from("profiles").select("id,nome,ativo").limit(1000),
    db.from("instancias_whatsapp").select("vendedor_id").eq("org_id", org),
  ]);
  if (res.erro) return NextResponse.json({ ok: false, erro: res.erro }, { status: 500 });
  const perfis = (rPerf.data ?? []) as { id: string; nome: string; ativo: boolean }[];
  const nomes = new Map(perfis.map((p) => [p.id, p.nome]));
  const equipe = new Set(((rInst.data ?? []) as { vendedor_id: string }[]).map((i) => i.vendedor_id));
  const doTime = new Set(perfis.filter((p) => p.ativo && equipe.has(p.id)).map((p) => p.id));
  const somaNaTv = (r: Resultado) => contaNoFaturamento(r) && (r.origem !== "ia" || (r.vendedorId != null && doTime.has(r.vendedorId)));
  const motivo = (r: Resultado) =>
    r.excluida ? "tirada do faturamento na aba Resultados"
      : r.duplicada ? r.duplicada
      : r.naoLancada ? "venda alta só na conversa, não lançada no CRM"
      : r.cortesia ? "cortesia do workshop (R$ 0)"
      : (r.valor ?? 0) <= 0 ? "sem valor"
      : !somaNaTv(r) ? "venda da IA de quem não é do time"
      : "";

  const cab = ["Data", "Soma na TV", "Motivo de não somar", "Valor (R$)", "Origem", "Produto", "Etapa do CRM", "Cliente", "Empresa", "Vendedor", "Forma de pagamento",
    "Indicado por", "Valor lido pela IA (R$)", "Valor estimado", "Ajustada à mão", "Vista na conversa", "Conversa não acompanhada", "Chave"];
  const linhas = [...res.linhas].sort((a, b) => a.data.localeCompare(b.data) || a.chave.localeCompare(b.chave)).map((r) => [
    ddmmaaaa(r.data), somaNaTv(r) ? "Sim" : "Não", motivo(r), reais(r.valor), ORIGEM[r.origem], rotuloProduto(r.produto), r.etapa ? ETAPA[r.etapa] ?? r.etapa : "",
    r.cliente, r.empresa, r.vendedorId ? nomes.get(r.vendedorId) ?? r.vendedorId : "", r.forma ? rotuloForma(r.forma) : "",
    r.indicadoPor ?? "", reais(r.valorIA), r.valorEstimado === "crm" ? "valor do CRM" : r.valorEstimado === "padrao" ? "valor padrão" : "",
    r.ajustada ? "Sim" : "", r.naConversa ? "Sim" : "", r.naoAcompanhada ? "Sim" : "", r.chave,
  ]);
  const total = res.linhas.filter(somaNaTv).reduce((s, r) => s + (r.valor ?? 0), 0);
  linhas.push([], ["TOTAL que soma na TV", "", "", reais(Math.round(total * 100) / 100)]);

  const csv = "﻿" + [cab, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="faturamento_${periodo.de}_a_${periodo.ate}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
