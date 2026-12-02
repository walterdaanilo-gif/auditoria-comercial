import { NextResponse, type NextRequest } from "next/server";
import { empresas, exigirGestor } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { lerPeriodo } from "@/lib/periodo";
import { contaNoFaturamento, etapaDeVenda, listarResultados, REGRA_ETAPAS_DESDE, rotuloForma, rotuloProduto, type Resultado } from "@/lib/resultados";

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
// data e hora de Brasilia (dd/mm/aaaa hh:mm)
const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
const quando = (t: string | null | undefined) => (t ? fmtHora.format(new Date(t)).replace(",", "") : "");
const diaSP = (t: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(t));
const fone = (t: string | null | undefined) => {
  const d = String(t ?? "").split("@")[0].replace(/\D/g, "");
  const m = d.match(/^55(\d{2})(\d{4,5})(\d{4})$/);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : d;
};
const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");
type Negocio = { deal_id: string; chat_id: string | null; telefone: string | null; valor_cents: number | null; aberto_em: string | null; ganho_em: string | null;
  status: string | null; campos: Record<string, unknown> | null; produtos: { nome?: string; quantidade?: number; total_cents?: number }[] | null; dia_venda_manual: string | null };

// busca em lotes (o .in() tem limite de tamanho na URL)
async function emLotes<T>(ids: string[], f: (lote: string[]) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 150) {
    const r = await f(ids.slice(i, i + 150));
    if (!r.error) out.push(...((r.data ?? []) as T[]));
  }
  return out;
}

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

  // ---- dados para cruzar com outra fonte (SSB): telefone, e-mail, ids do CRM, datas exatas do ganho e da entrada na etapa
  // chave: "c:<negocio>" (CRM), "e:<cartao>:<etapa>:<dia>" (entrada em etapa sem negocio / Renovacao), "a:<auditoria>" (IA), "m:<id>" (manual)
  // venda dividida por produto: "c:<negocio>#<n>"
  const dealDe = (r: Resultado) => (r.chave.startsWith("c:") ? r.chave.slice(2).split("#")[0] : null);
  const dealIds = [...new Set(res.linhas.map(dealDe).filter((x): x is string => !!x))];
  const audIds = [...new Set(res.linhas.filter((r) => r.chave.startsWith("a:")).map((r) => r.chave.slice(2)))];
  const negocios = await emLotes<Negocio>(dealIds, (l) =>
    db.from("crm_vendas").select("deal_id,chat_id,telefone,valor_cents,aberto_em,ganho_em,status,campos,produtos,dia_venda_manual").eq("org_id", org).in("deal_id", l));
  const negDe = new Map(negocios.map((n) => [n.deal_id, n]));
  const cartaoDe = (r: Resultado) => (r.chave.startsWith("e:") ? r.chave.split(":")[1] : dealDe(r) ? negDe.get(dealDe(r)!)?.chat_id ?? null : null);
  const cartoes = [...new Set(res.linhas.map(cartaoDe).filter((x): x is string => !!x))];
  const [convs, etapas, auds] = await Promise.all([
    emLotes<{ id: string; telefone: string | null; status: string | null }>(cartoes, (l) => db.from("crm_conversas").select("id,telefone,status").in("id", l)),
    emLotes<{ conversa_id: string; etapa: string; em: string }>(cartoes, (l) =>
      db.from("crm_etapas").select("conversa_id,etapa,em").eq("org_id", org).in("conversa_id", l).gte("em", `${REGRA_ETAPAS_DESDE}T00:00:00-03:00`).order("em")),
    emLotes<{ id: string; conversas: { telefone: string | null; contato: string | null } | { telefone: string | null; contato: string | null }[] | null }>(audIds, (l) =>
      db.from("auditorias").select("id,conversas(telefone,contato)").in("id", l)),
  ]);
  const convDe = new Map(convs.map((c) => [c.id, c]));
  const foneAud = new Map(auds.map((a) => { const c = Array.isArray(a.conversas) ? a.conversas[0] : a.conversas; return [a.id, c?.telefone || c?.contato || ""]; }));
  // entrada na etapa de venda que deu o dia da linha (a do mesmo dia; senao a primeira)
  const entradaDe = (r: Resultado) => {
    const c = cartaoDe(r);
    const l = c ? etapas.filter((e) => e.conversa_id === c && etapaDeVenda(e.etapa)) : [];
    return l.find((e) => diaSP(e.em) === r.data) ?? l[0];
  };
  const extras = (r: Resultado) => {
    const d = dealDe(r), n = d ? negDe.get(d) : undefined;
    const c = cartaoDe(r);
    const tel = n?.telefone || (c ? convDe.get(c)?.telefone : null) || (r.chave.startsWith("a:") ? foneAud.get(r.chave.slice(2)) : "") || "";
    const ent = entradaDe(r);
    const prods = (n?.produtos ?? []).map((p) => `${p.nome ?? "?"}${(p.quantidade ?? 1) > 1 ? ` x${p.quantidade}` : ""} (${reais((p.total_cents ?? 0) / 100)})`).join(" + ");
    return [
      fone(tel), texto(n?.campos?.["email-lead"]), texto(n?.campos?.closer), texto(n?.campos?.["sdr-2"]) || texto(n?.campos?.sdr), prods,
      reais(n?.valor_cents != null ? n.valor_cents / 100 : null), n?.status === "won" ? "Ganho" : n?.status === "open" ? "Aberto" : n?.status ?? "",
      quando(n?.aberto_em), quando(n?.ganho_em), ent ? `${quando(ent.em)} (${ent.etapa})` : "", n?.dia_venda_manual ? ddmmaaaa(n.dia_venda_manual) : "",
      n?.deal_id ?? "", c ?? "",
    ];
  };

  const cab = ["Data", "Soma na TV", "Motivo de não somar", "Valor (R$)", "Origem", "Produto", "Etapa do CRM", "Cliente", "Empresa", "Vendedor", "Forma de pagamento",
    "Indicado por", "Valor lido pela IA (R$)", "Valor estimado", "Ajustada à mão", "Vista na conversa", "Conversa não acompanhada",
    "Telefone", "E-mail", "Closer (CRM)", "SDR (CRM)", "Produtos do negócio no CRM", "Valor total do negócio no CRM (R$)", "Situação do negócio",
    "Negócio aberto em", "Ganho no CRM em", "Entrou na etapa de venda em", "Dia acertado à mão", "ID do negócio no CRM", "ID do cartão no CRM", "Movido por (CRM)", "Chave"];
  const linhas: (string | number)[][] = [...res.linhas].sort((a, b) => a.data.localeCompare(b.data) || a.chave.localeCompare(b.chave)).map((r) => [
    ddmmaaaa(r.data), somaNaTv(r) ? "Sim" : "Não", motivo(r), reais(r.valor), ORIGEM[r.origem], rotuloProduto(r.produto), r.etapa ? ETAPA[r.etapa] ?? r.etapa : "",
    r.cliente, r.empresa, r.vendedorId ? nomes.get(r.vendedorId) ?? r.vendedorId : "", r.forma ? rotuloForma(r.forma) : "",
    r.indicadoPor ?? "", reais(r.valorIA), r.valorEstimado === "crm" ? "valor do CRM" : r.valorEstimado === "padrao" ? "valor padrão" : "",
    r.ajustada ? "Sim" : "", r.naConversa ? "Sim" : "", r.naoAcompanhada ? "Sim" : "", ...extras(r), r.movidoPor ?? "", r.chave,
  ]);
  const somam = res.linhas.filter(somaNaTv);
  const soma = (l: Resultado[]) => reais(Math.round(l.reduce((s, r) => s + (r.valor ?? 0), 0) * 100) / 100);
  const grupos = (rot: string, k: (r: Resultado) => string) => {
    const m = new Map<string, Resultado[]>();
    for (const r of somam) m.set(k(r), [...(m.get(k(r)) ?? []), r]);
    return [[], [`TOTAL POR ${rot}`, "Linhas", "", "Valor (R$)"], ...[...m].sort((a, b) => a[0].localeCompare(b[0])).map(([g, l]) => [g || "—", l.length, "", soma(l)])];
  };
  linhas.push(
    [], ["TOTAL que soma na TV", somam.length, "", soma(somam)],
    ["Linhas que não somam (com o motivo na coluna C)", res.linhas.length - somam.length, "", ""],
    ...grupos("PRODUTO", (r) => rotuloProduto(r.produto)),
    ...grupos("ORIGEM", (r) => ORIGEM[r.origem]),
    ...grupos("VENDEDOR", (r) => (r.vendedorId ? nomes.get(r.vendedorId) ?? r.vendedorId : "sem vendedor")),
    [], ["Regras: o dia da venda do CRM é o dia em que o cartão entrou na etapa de venda (desde 24/11) ou o ganho do negócio; negócio com produtos novos e já comprados soma só os novos."],
  );

  const csv = "﻿" + [cab, ...linhas].map((l) => l.map(celula).join(";")).join("\r\n") + "\r\n";
  return new NextResponse(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="faturamento_${periodo.de}_a_${periodo.ate}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
