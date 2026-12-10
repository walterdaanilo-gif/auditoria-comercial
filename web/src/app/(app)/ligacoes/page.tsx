import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, PhoneCall, PhoneMissed, Phone } from "lucide-react";
import AutoRefresh from "@/components/AutoRefresh";
import FiltroPeriodo from "@/components/FiltroPeriodo";
import { exigirPerfil } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { corNota, duracao, fmtData, fmtHora, nota, telefone, um } from "@/lib/format";
import { lerPeriodo } from "@/lib/periodo";
import { corSdr } from "@/lib/metas";
import UploadLigacao from "./UploadLigacao";

export const dynamic = "force-dynamic";

// Mesmo formato da tela de Conversas (pedido da gestao, 10/12/2026): periodo, perfis do time, abas com contagem e a nota na lista
type Aba = "atendidas" | "nao" | "todas";
const ABAS: { k: Aba; t: string; Icone: typeof Phone }[] = [
  { k: "atendidas", t: "Atendidas", Icone: PhoneCall },
  { k: "nao", t: "Não atendidas", Icone: PhoneMissed },
  { k: "todas", t: "Todas", Icone: Phone },
];
const RESULTADO: Record<string, string> = { recusada: "Recusada", cancelada: "Cancelada", falhou: "Falhou", perdida: "Perdida" };
const dia = (iso: string) => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));

export default async function Ligacoes({ searchParams: spP }: { searchParams: Promise<{ p?: string; de?: string; ate?: string; v?: string; aba?: string; f?: string }> }) {
  const sp = await spP;
  const perfil = await exigirPerfil();
  const gestor = perfil.papel !== "vendedor";
  const periodo = lerPeriodo(sp, "7");
  const pedida = sp.aba ?? sp.f; // ?f= era o filtro antigo
  const aba: Aba = pedida === "nao" || pedida === "todas" ? pedida : "atendidas";
  const supabase = await createClient();
  const desde = `${periodo.de}T00:00:00-03:00`, ate = `${periodo.ate}T23:59:59.999-03:00`;

  let q = supabase.from("ligacoes")
    .select("id,vendedor_id,contato,origem,direcao,atendida,resultado,duracao_seg,audio_url,transcricao,iniciada_em,nao_auditar,auditorias(nota_geral,qualidade,agendou,remarcacao,resumo,venda,venda_tipo)")
    .gte("iniciada_em", desde).lte("iniciada_em", ate).order("iniciada_em", { ascending: false }).limit(500);
  if (gestor && sp.v) q = q.eq("vendedor_id", sp.v);
  const [{ data }, { data: perfis }, { data: insts }, { data: porVend }] = await Promise.all([
    q,
    supabase.from("profiles").select("id,nome,papel,funcao,ativo,foto_url").order("nome"),
    gestor ? supabase.from("instancias_whatsapp").select("vendedor_id") : Promise.resolve({ data: [] as any[] }),
    gestor ? supabase.from("ligacoes").select("vendedor_id").gte("iniciada_em", desde).lte("iniciada_em", ate).limit(10000) : Promise.resolve({ data: [] as any[] }),
  ]);
  const nomes = new Map<string, string>((perfis ?? []).map((x: any) => [x.id, x.nome]));
  const donos = new Set(((insts ?? []) as { vendedor_id: string }[]).map((i) => i.vendedor_id));
  const time = ((perfis ?? []) as { id: string; nome: string; papel: string; funcao: string | null; ativo: boolean; foto_url: string | null }[]).filter((x) => x.ativo && donos.has(x.id));
  const qtd = new Map<string, number>();
  for (const r of (porVend ?? []) as { vendedor_id: string }[]) qtd.set(r.vendedor_id, (qtd.get(r.vendedor_id) ?? 0) + 1);
  const totalPeriodo = (porVend ?? []).length;

  const linhas = (data ?? []).map((l: any) => ({ ...l, aud: um<any>(l.auditorias) }));
  const cont = { atendidas: linhas.filter((l) => l.atendida || l.origem === "manual").length, nao: linhas.filter((l) => !l.atendida && l.origem !== "manual").length, todas: linhas.length };
  const lista = aba === "todas" ? linhas : linhas.filter((l) => (aba === "atendidas" ? l.atendida || l.origem === "manual" : !l.atendida && l.origem !== "manual"));
  const extra: Record<string, string> = { ...(periodo.p === "livre" ? { de: periodo.de, ate: periodo.ate } : { p: periodo.p }), ...(sp.v ? { v: sp.v } : {}) };
  const linkAba = (k: Aba) => "/ligacoes?" + new URLSearchParams({ ...extra, aba: k });
  const nomeContato = (c: string) => (/^\d{10,13}$/.test(c) ? telefone(c) : c);
  const qualidade = (a: any) => <span className={`chip ${a.qualidade === "boa" ? "border-ok text-ok" : a.qualidade === "regular" ? "border-warn text-warn" : "border-bad text-bad"}`}>{a.qualidade}</span>;
  const situacao = (l: any) => l.origem !== "manual" && !l.audio_url ? "sem gravação" : l.nao_auditar ? "auditoria removida" : !l.transcricao ? "transcrevendo..." : l.transcricao.startsWith("[") ? l.transcricao.slice(1, -1) : "aguardando auditoria";

  return (
    <div className="space-y-5">
      <AutoRefresh segundos={60} />
      <div><h1 className="page-title">Ligações</h1>
        <p className="page-sub">As ligações de WhatsApp dos números conectados entram sozinhas (quem ligou, se atendeu e quanto durou). O WhatsApp não grava o áudio: para a IA auditar uma ligação, envie a gravação abaixo. A nota sai em cerca de 2 minutos, com a mesma rubrica das conversas.</p></div>

      <UploadLigacao vendedores={((perfis ?? []) as { id: string; nome: string; ativo: boolean }[]).filter((x) => x.ativo).map((x) => ({ id: x.id, nome: x.nome }))} meuId={perfil.id} />

      <FiltroPeriodo base="/ligacoes" periodo={periodo} />

      {gestor && (
        <div className="flex flex-wrap gap-3" role="tablist" aria-label="Ligações por vendedor">
          {[{ id: "", nome: "Todos", funcao: null as string | null, foto: null as string | null, cor: "#6dcfc0", n: totalPeriodo }, ...time.map((x, i) => ({ id: x.id, nome: x.nome, funcao: x.funcao, foto: x.foto_url, cor: corSdr(i), n: qtd.get(x.id) ?? 0 }))].map((p) => {
            const on = (sp.v ?? "") === p.id;
            const href = "/ligacoes?" + new URLSearchParams({ ...(periodo.p === "livre" ? { de: periodo.de, ate: periodo.ate } : { p: periodo.p }), ...(p.id ? { v: p.id } : {}), aba });
            return (
              <Link key={p.id || "todos"} href={href} role="tab" aria-selected={on}
                className={`flex min-w-[150px] items-center gap-3 rounded-2xl border px-4 py-3 transition ${on ? "border-side-edge bg-side-active" : "border-line hover:border-side-edge"}`}>
                {p.foto
                  ? <img src={p.foto} alt={`Foto de ${p.nome}`} className="h-10 w-10 shrink-0 rounded-full object-cover" style={{ boxShadow: `0 0 0 2px ${p.cor}` }} />
                  : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-extrabold text-bg" style={{ background: p.cor }}>{p.id ? p.nome.slice(0, 1).toUpperCase() : <Phone size={18} />}</span>}
                <span className="min-w-0">
                  <b className={`block truncate ${on ? "text-ink" : ""}`}>{p.nome}</b>
                  <span className="text-xs text-mute">{p.id ? `${p.funcao === "closer" ? "Closer" : p.funcao === "gestao" ? "Gestão" : "SDR"} · ` : ""}{p.n} ligaç{p.n === 1 ? "ão" : "ões"}</span>
                </span>
              </Link>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        {ABAS.map(({ k, t, Icone }) => (
          <Link key={k} href={linkAba(k)} className={`flex items-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition ${aba === k ? "border-side-edge bg-side-active text-ink" : "border-line text-mute hover:border-side-edge hover:text-ink"}`}>
            <Icone size={16} />{t}<span className={`rounded-full px-2 text-xs ${aba === k ? "bg-brand text-bg" : "bg-track"}`}>{cont[k]}</span>
          </Link>
        ))}
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full"><thead><tr><th className="th">Quando</th><th className="th">Vendedor</th><th className="th">Contato</th><th className="th">Ligação</th><th className="th">Nota</th><th className="th">Qualidade</th><th className="th">Resumo</th></tr></thead>
          <tbody>
            {lista.map((l) => {
              const a = l.aud;
              return (
                <tr key={l.id}>
                  <td className="td text-mute">{fmtData(dia(l.iniciada_em)).slice(0, 5)} {fmtHora(l.iniciada_em)}</td>
                  <td className="td">{nomes.get(l.vendedor_id) ?? "—"}</td>
                  <td className="td"><Link className="text-brand" href={`/ligacoes/${l.id}`}>{nomeContato(l.contato)}</Link>{l.origem === "manual" && <span className="chip ml-2 border-line text-mute">gravação</span>}{l.origem === "crm" && <span className="chip ml-2 border-line text-mute">CRM</span>}</td>
                  <td className="td whitespace-nowrap">
                    <span className="flex items-center gap-1.5">
                      {l.origem !== "manual" ? (l.direcao === "entrada" ? <ArrowDownLeft size={15} className="text-mute" aria-label="Recebida" /> : <ArrowUpRight size={15} className="text-mute" aria-label="Feita" />) : null}
                      {l.atendida || l.origem === "manual" ? <span className="font-semibold text-ok">Atendida</span> : <span className="text-bad">{RESULTADO[l.resultado ?? ""] ?? "Não atendida"}</span>}
                      {l.duracao_seg ? <span className="text-mute">· {duracao(l.duracao_seg)}</span> : null}
                    </span>
                  </td>
                  <td className={`td font-bold ${corNota(a?.nota_geral)}`}>{a ? nota(a.nota_geral) : "—"}</td>
                  <td className="td">{a ? <>{qualidade(a)}{a.agendou && <span className="chip ml-1 border-ok text-ok">agendou</span>}{a.remarcacao && <span className="chip ml-1 border-warn text-warn">remarcação</span>}{a.venda && <span className="chip ml-1 border-ok text-ok">venda</span>}</>
                    : <span className="text-mute">{situacao(l)}</span>}</td>
                  <td className="td text-mute">{a?.resumo}</td>
                </tr>
              );
            })}
            {!lista.length && <tr><td className="td text-mute" colSpan={7}>{aba === "atendidas" ? "Nenhuma ligação atendida no período." : aba === "nao" ? "Nenhuma ligação não atendida no período." : "Nenhuma ligação no período."}</td></tr>}
          </tbody></table>
      </div>
    </div>
  );
}
