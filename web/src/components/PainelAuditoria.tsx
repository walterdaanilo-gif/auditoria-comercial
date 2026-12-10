import { corDuracao, corNota, duracao, nota } from "@/lib/format";
import { CRITERIOS, GATILHOS, type Auditoria } from "@/lib/types";

// Painel da nota da IA: o mesmo na conversa e na ligacao (pedido da gestao, 10/12/2026). Na ligacao nao existe tempo de resposta.
const OPORT: Record<string, string> = { interesse_workshop: "interesse no workshop", interesse_imersao: "interesse na imersão", reuniao_imersao: "reunião de imersão marcada", reuniao_implementacao: "reunião de implementação marcada" };
const brl = (n: number) => Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function PainelAuditoria({ a, naAgenda, tempos = true }: { a: Auditoria; naAgenda?: { inicio: string; link: string | null; erro: string | null } | null; tempos?: boolean }) {
  return (
            <div className="space-y-3 text-sm">
              <div className="flex flex-wrap items-center gap-2"><span className={`text-4xl font-bold ${corNota(a.nota_geral)}`}>{nota(a.nota_geral)}</span>
                {a.qualidade && <span className={`chip ${a.qualidade === "boa" ? "border-ok text-ok" : a.qualidade === "regular" ? "border-warn text-warn" : "border-bad text-bad"}`}>{a.qualidade}</span>}
                {a.agendou && <span className="chip border-ok text-ok">agendou</span>}{a.remarcacao && <span className="chip border-warn text-warn" title="Reunião que já estava marcada e mudou de horário: só atualiza a agenda, não conta como marcação">remarcação</span>}{a.efetiva && <span className="chip border-ok text-ok">conversa efetiva</span>}
                {a.so_bot && <span className="chip border-warn text-warn">conversa só de bot (sem nota)</span>}</div>
              {a.venda && <div className="rounded-xl border border-ok/40 bg-ok/10 p-3"><b className="text-ok">💰 Venda de {a.venda_tipo === "imersao" ? "imersão" : "workshop"}</b>
                <span className="ml-2">{a.venda_cupom ? `cupom de convite · ${brl(0)}` : a.venda_valor != null ? brl(a.venda_valor) : "valor não informado"}</span>
                {a.venda_evidencia && <p className="mt-1 text-xs text-mute">{a.venda_evidencia}</p>}</div>}
              {a.oportunidade && <div className="rounded-xl border border-brand/40 bg-brand/10 p-3"><b className="text-brand">🎯 Oportunidade</b><span className="ml-2">{OPORT[a.oportunidade_tipo ?? ""] ?? ""}</span>
                {a.oportunidade_evidencia && <p className="mt-1 text-xs text-mute">{a.oportunidade_evidencia}</p>}</div>}
              {naAgenda && (naAgenda.erro
                ? <div className="rounded-xl border border-bad/40 bg-bad/10 p-3 text-xs"><b className="text-bad">Agenda Google: não consegui criar o evento.</b> {naAgenda.erro}</div>
                : <div className="rounded-xl border border-warn/40 bg-warn/10 p-3"><b className="text-warn">📅 Na sua Agenda Google</b><span className="ml-2">{new Date(naAgenda.inicio).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" })}</span>
                  {naAgenda.link && <a href={naAgenda.link} target="_blank" rel="noreferrer" className="ml-2 text-brand hover:underline">abrir evento</a>}</div>)}
              {a.critico && <div className="rounded-xl border border-bad/40 bg-bad/10 p-3"><b className="text-bad">⚠ Crítico</b><span className="ml-2">{a.critico_motivo}</span></div>}
              <p>{a.resumo}</p>
              {tempos && <div className="grid grid-cols-2 gap-3 rounded-xl border border-line p-3">
                <div><div className="label">1ª resposta</div><b className={`text-xl ${corDuracao(a.primeira_resposta_seg)}`}>{duracao(a.primeira_resposta_seg)}</b></div>
                <div><div className="label">Tempo médio</div><b className={`text-xl ${corDuracao(a.tempo_medio_resposta_seg)}`}>{duracao(a.tempo_medio_resposta_seg)}</b>{a.respostas_sdr ? <span className="ml-1 text-xs text-mute">em {a.respostas_sdr} resposta{a.respostas_sdr > 1 ? "s" : ""}</span> : null}</div>
              </div>}
              <div><div className="label">Pontos fortes</div><p>{a.pontos_fortes || "—"}</p></div>
              <div><div className="label">O que melhorar</div><p>{a.pontos_melhoria || "—"}</p></div>
              <div><div className="label">Objeções</div><p>{a.objecoes || "—"}</p></div>
              <div><div className="label mb-1">Notas por critério{a.rubrica && <span className="normal-case tracking-normal"> · rubrica {a.rubrica === "closer" ? "do Closer" : a.rubrica === "sdr" ? "do SDR" : "personalizada"}</span>}</div>
                {a.notas_1a5?.length
                  ? a.notas_1a5.map((c) => (
                    <div key={c.chave} className="border-b border-line/60 py-1.5 last:border-0">
                      <div className="flex justify-between gap-3"><span>{c.nome} <span className="text-xs text-mute">· peso {c.peso}%</span></span><b className={c.nota >= 4 ? "text-ok" : c.nota >= 3 ? "text-warn" : "text-bad"}>{c.nota}/5</b></div>
                      {c.justificativa && <p className="text-xs text-mute">{c.justificativa}</p>}
                    </div>))
                  : Object.entries(CRITERIOS).map(([k, t]) => <div key={k} className="flex justify-between py-0.5"><span>{t}</span><b className={corNota(a.notas?.[k])}>{nota(a.notas?.[k])}</b></div>)}</div>
              <div><div className="label mb-1">Gatilhos</div>
                {Object.entries(GATILHOS).map(([k, t]) => <div key={k} className="flex justify-between py-0.5"><span>{t}</span><span className={a.gatilhos?.[k] ? "text-ok" : "text-mute"}>{a.gatilhos?.[k] ? "usou" : "não"}</span></div>)}</div>
            </div>
  );
}
