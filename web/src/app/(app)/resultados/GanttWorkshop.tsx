"use client";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { C, br, chaveDoPasso, diasDoPasso, donoDoPasso, pessoa, somarDias, type Responsaveis, type Workshop } from "@/lib/rotina/regras";
import { marcarFeito } from "../rotina/actions";

// Gantt do workshop (aba de Resultados): cada passo dos POPs do workshop numa linha, do D-21 ao D+7, pintado pelo que foi
// marcado na Rotina vendedor (mesma tabela rotina_tarefas_feitas: marcar aqui ou la da no mesmo). Uma caixa por dia em que
// o passo vale (passo diario, como o do D+1 ao D+7, tem uma caixa por dia).
const INI = -21, FIM = 7;
const OFFSETS = Array.from({ length: FIM - INI + 1 }, (_, i) => INI + i);
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const diaSemana = (dia: string) => { const [y, m, d] = dia.split("-").map(Number); return SEMANA[new Date(y, m - 1, d).getDay()]; };
const rotuloD = (k: number) => (k === 0 ? "D0" : k < 0 ? `D${k}` : `D+${k}`);

type Estado = "feito" | "atrasado" | "hoje" | "futuro";
const COR: Record<Estado, string> = {
  feito: "bg-ok text-black",
  atrasado: "bg-bad/80 text-white",
  hoje: "bg-warn text-black",
  futuro: "bg-brand/25 text-ink",
};
const NOME: Record<Estado, string> = { feito: "feito", atrasado: "atrasado", hoje: "para hoje", futuro: "a fazer" };

type Props = { hoje: string; workshops: Workshop[]; ws: Workshop | null; resp: Responsaveis; feitos: string[] };

export default function GanttWorkshop({ hoje, workshops, ws, resp, feitos: feitos0 }: Props) {
  const router = useRouter();
  const [feitos, setFeitos] = useState(() => new Set(feitos0)); // "dia|chave", de qualquer pessoa
  const [erro, setErro] = useState<string | null>(null);
  const [, start] = useTransition();
  const [soMata, setSoMata] = useState(false);

  const linhas = useMemo(() => {
    if (!ws) return [];
    return C.pops.map((pop) => ({
      pop,
      passos: pop.steps.filter((s) => !soMata || s.mata).map((passo) => {
        const chave = chaveDoPasso(pop, passo, ws), dono = donoDoPasso(pop, passo, resp);
        const dias = new Set(diasDoPasso(passo, ws).filter((k) => k >= INI && k <= FIM));
        return { passo, chave, dono, dias };
      }).filter((l) => l.dias.size > 0),
    })).filter((g) => g.passos.length > 0);
  }, [ws, resp, soMata]);

  if (!ws) return <p className="card text-sm text-mute">Nenhum workshop no calendário. Marque as datas em Rotina vendedor → Configurações do SDR → Calendário de workshops.</p>;

  const dataDe = (k: number) => somarDias(ws.data, k);
  const estado = (chave: string, k: number): Estado => {
    const d = dataDe(k);
    if (feitos.has(`${d}|${chave}`)) return "feito";
    return d < hoje ? "atrasado" : d === hoje ? "hoje" : "futuro";
  };
  const conta = (ls: { chave: string; dias: Set<number> }[]) => {
    let total = 0, feito = 0, atrasado = 0, vencido = 0;
    for (const l of ls) for (const k of l.dias) {
      total++;
      const e = estado(l.chave, k);
      if (e === "feito") feito++;
      if (e === "atrasado") atrasado++;
      if (dataDe(k) <= hoje) vencido++;
    }
    return { total, feito, atrasado, vencido };
  };
  const tudo = conta(linhas.flatMap((g) => g.passos));
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const kHoje = OFFSETS.find((k) => dataDe(k) === hoje);

  function alternar(chave: string, dono: string, k: number) {
    const d = dataDe(k), id = `${d}|${chave}`, on = !feitos.has(id);
    const mudar = (v: boolean) => setFeitos((s) => { const n = new Set(s); v ? n.add(id) : n.delete(id); return n; });
    mudar(on);
    start(async () => {
      const e = await marcarFeito(d, dono, chave, on);
      if (e) { mudar(!on); setErro(e); } else setErro(null);
    });
  }

  // workshops para escolher: do mes passado ate 2 meses a frente
  const opcoes = workshops.filter((w) => w.data >= somarDias(hoje, -45) && w.data <= somarDias(hoje, 75));

  return (
    <div className="space-y-4">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="label mr-1">Workshop</span>
          {opcoes.map((w) => {
            const sel = w.data === ws.data;
            return (
              <button key={w.data} onClick={() => router.push(`/resultados?aba=gantt&ws=${w.data}`)}
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${sel ? "border-brand bg-brand/15 text-brand" : "border-line text-mute hover:text-ink"} ${w.data < hoje ? "opacity-70" : ""}`}>
                {diaSemana(w.data)} {br(w.data).slice(0, 5)} · {w.hora}
              </button>
            );
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <div><div className="label">Até hoje</div><div className="text-2xl font-extrabold tabular-nums">{pct(tudo.feito, tudo.vencido)}%</div><div className="text-xs text-mute">{tudo.feito} feitos de {tudo.vencido} que já venceram</div></div>
          <div><div className="label">Atrasados</div><div className={`text-2xl font-extrabold tabular-nums ${tudo.atrasado ? "text-bad" : "text-ok"}`}>{tudo.atrasado}</div><div className="text-xs text-mute">dia passou e não foi marcado</div></div>
          <div><div className="label">Edição inteira</div><div className="text-2xl font-extrabold tabular-nums">{pct(tudo.feito, tudo.total)}%</div><div className="text-xs text-mute">{tudo.feito} de {tudo.total}, do D-21 ao D+7</div></div>
          <div className="flex flex-col justify-center gap-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={soMata} onChange={(e) => setSoMata(e.target.checked)} className="accent-[#5fd39a]" />Só os itens que matam</label>
            <div className="flex flex-wrap gap-x-3 gap-y-1">{(Object.keys(COR) as Estado[]).map((e) => <span key={e} className="flex items-center gap-1"><span className={`inline-block h-3 w-3 rounded-sm ${COR[e]}`} />{NOME[e]}</span>)}</div>
          </div>
        </div>
        {erro && <p className="text-sm text-bad">{erro}</p>}
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-20 min-w-[320px] border-b border-line bg-card px-3 py-2 text-left font-semibold">
                Workshop {diaSemana(ws.data)} {br(ws.data)} às {ws.hora}
              </th>
              {OFFSETS.map((k) => (
                <th key={k} className={`border-b border-line px-0.5 py-1 text-center font-semibold ${k === kHoje ? "bg-warn/20" : k === 0 ? "bg-brand/15" : ""}`}>
                  <div className={k === 0 ? "text-brand" : ""}>{rotuloD(k)}</div>
                  <div className="font-normal text-mute">{br(dataDe(k)).slice(0, 5)}</div>
                  <div className="font-normal text-mute">{diaSemana(dataDe(k))}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map(({ pop, passos }) => {
              const c = conta(passos);
              return [
                <tr key={pop.id}>
                  <td className="sticky left-0 z-10 border-b border-line bg-track px-3 py-1.5 font-bold">
                    {pop.code} · {pop.nome} <span className="font-normal text-mute">· {c.feito}/{c.total}{c.atrasado ? ` · ${c.atrasado} atrasado${c.atrasado > 1 ? "s" : ""}` : ""}</span>
                  </td>
                  {OFFSETS.map((k) => <td key={k} className={`border-b border-line bg-track ${k === kHoje ? "bg-warn/20" : ""}`} />)}
                </tr>,
                ...passos.map(({ passo, chave, dono, dias }) => (
                  <tr key={chave} className="hover:bg-track/40">
                    <td className="sticky left-0 z-10 max-w-[320px] border-b border-line/60 bg-card px-3 py-1" title={passo.t}>
                      <div className="truncate">{passo.mata && <span className="mr-1 text-bad" title="Item que mata">●</span>}{passo.t}</div>
                      <div className="truncate text-[10px] text-mute">{pessoa(dono).nome === "A definir" ? passo.role : pessoa(dono).nome} · {passo.when}</div>
                    </td>
                    {OFFSETS.map((k) => {
                      const hojeCol = k === kHoje;
                      if (!dias.has(k)) return <td key={k} className={`border-b border-line/60 ${hojeCol ? "bg-warn/10" : k === 0 ? "bg-brand/5" : ""}`} />;
                      const e = estado(chave, k);
                      return (
                        <td key={k} className={`border-b border-line/60 p-0.5 ${hojeCol ? "bg-warn/10" : ""}`}>
                          <button type="button" onClick={() => alternar(chave, dono, k)}
                            title={`${rotuloD(k)} · ${br(dataDe(k))} · ${NOME[e]} · ${pessoa(dono).nome === "A definir" ? passo.role : pessoa(dono).nome}. Clique para ${e === "feito" ? "desmarcar" : "marcar como feito"}.`}
                            className={`flex h-6 w-7 items-center justify-center rounded ${COR[e]} hover:ring-2 hover:ring-ink/40`}>
                            {e === "feito" ? "✓" : ""}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-mute">
        Cada caixa é um dia em que o passo do POP vale. Marcar aqui ou na Rotina vendedor dá no mesmo. Na rotina diária só aparecem as tarefas do D-7 ao D+7;
        as do D-21 ao D-8 se marcam por aqui. Passo sem responsável aparece com o papel do POP: escolha a pessoa em Rotina vendedor → Configurações do SDR → POPs e responsáveis.
        Ficaram de fora os POPs 12, 13 e 17 e os que são só da imersão (05, 06 e 08).
      </p>
    </div>
  );
}
