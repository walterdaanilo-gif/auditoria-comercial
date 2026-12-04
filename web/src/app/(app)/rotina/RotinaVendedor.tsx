"use client";
import { useMemo, useState, useTransition } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  C, SEM_DONO, br, comecaAntesDoMeioDia, donoDoPasso, iso, pessoa, tarefasDoDia,
  type Responsaveis, type Workshop,
} from "@/lib/rotina/regras";
import { definirResponsavel, marcarFeito, salvarWorkshop, tirarWorkshop } from "./actions";

type Tela = "hoje" | "calendario" | "pops" | "regras";
const TELAS: [Tela, string][] = [["hoje", "Hoje"], ["calendario", "Calendário de workshops"], ["pops", "POPs e responsáveis"], ["regras", "Regras e indicadores"]];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const PESSOAS = C.people.filter((p) => p.id !== SEM_DONO);

type Props = { hoje: string; pessoaLogada: string | null; workshops: Workshop[]; responsaveis: Responsaveis; feitos: string[]; erro: string | null };

export default function RotinaVendedor(props: Props) {
  const [tela, setTela] = useState<Tela>("hoje");
  const [workshops, setWorkshops] = useState(props.workshops);
  const [resp, setResp] = useState(props.responsaveis);
  const [feitos, setFeitos] = useState(() => new Set(props.feitos));
  const [erro, setErro] = useState<string | null>(props.erro);
  const [, start] = useTransition();

  // grava no banco depois de mudar a tela; se falhar, volta o estado anterior e mostra o erro
  function gravar(acao: () => Promise<string | null>, desfazer: () => void) {
    start(async () => {
      const e = await acao().catch((x) => String(x?.message ?? x));
      if (e) { desfazer(); setErro(e); } else setErro(null);
    });
  }

  const marcar = (dia: string, pessoaId: string, chave: string, on: boolean) => {
    const k = `${dia}|${pessoaId}|${chave}`;
    const mudar = (v: boolean) => setFeitos((s) => { const n = new Set(s); v ? n.add(k) : n.delete(k); return n; });
    mudar(on);
    gravar(() => marcarFeito(dia, pessoaId, chave, on), () => mudar(!on));
  };
  const mudarWorkshop = (dia: string, hora: string | null) => {
    const antes = workshops;
    setWorkshops(hora === null ? antes.filter((w) => w.data !== dia) : [...antes.filter((w) => w.data !== dia), { data: dia, hora }].sort((a, b) => a.data.localeCompare(b.data)));
    gravar(() => (hora === null ? tirarWorkshop(dia) : salvarWorkshop(dia, hora)), () => setWorkshops(antes));
  };
  const mudarDono = (popId: string, passoId: number | null, pessoaId: string) => {
    const antes = resp;
    const pop = C.pops.find((p) => p.id === popId)!;
    const ids = passoId === null ? pop.steps.map((s) => s.id) : [passoId];
    setResp({ ...antes, ...Object.fromEntries(ids.map((id) => [`${popId}:${id}`, pessoaId])) });
    gravar(() => definirResponsavel(popId, passoId, pessoaId), () => setResp(antes));
  };

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="page-title">Rotina vendedor</h1>
      <p className="page-sub">Rotina diária, POPs do workshop e calendário de quem faz o quê.</p>

      <div className="mt-5 flex gap-2 border-b border-line">
        <button className="border-b-2 border-brand px-3 py-2 text-sm font-bold">SDR</button>
        <button disabled title="Será adicionada depois" className="cursor-not-allowed border-b-2 border-transparent px-3 py-2 text-sm text-mute opacity-50">Closer (em breve)</button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {TELAS.map(([k, t]) => (
          <button key={k} onClick={() => setTela(k)} className={`chip px-3 py-1.5 text-sm ${tela === k ? "chip-on" : "border-line text-mute"}`}>{t}</button>
        ))}
      </div>

      {erro && <div className="aviso mt-4">{erro}</div>}

      <div className="mt-5">
        {tela === "hoje" && <Hoje hoje={props.hoje} pessoaInicial={props.pessoaLogada} achouPessoa={!!props.pessoaLogada} workshops={workshops} resp={resp} feitos={feitos} marcar={marcar} />}
        {tela === "calendario" && <Calendario hoje={props.hoje} workshops={workshops} resp={resp} mudar={mudarWorkshop} />}
        {tela === "pops" && <Pops resp={resp} mudar={mudarDono} />}
        {tela === "regras" && <Regras />}
      </div>
    </div>
  );
}

function Caixa({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 border-t border-line py-3 first:border-t-0">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#5fd39a]" />
      <div className={on ? "text-mute line-through" : ""}>{children}</div>
    </label>
  );
}
const Mata = () => <span className="chip border-bad/40 bg-bad/10 text-bad">● MATA</span>;

function Hoje({ hoje, pessoaInicial, achouPessoa, workshops, resp, feitos, marcar }: {
  hoje: string; pessoaInicial: string | null; achouPessoa: boolean; workshops: Workshop[]; resp: Responsaveis; feitos: Set<string>;
  marcar: (dia: string, pessoa: string, chave: string, on: boolean) => void;
}) {
  const [quem, setQuem] = useState(pessoaInicial ?? "wyllyanne");
  const [dia, setDia] = useState(hoje);
  const rotina = C.routines[quem];
  const tarefas = useMemo(() => tarefasDoDia(dia, workshops, resp).filter((t) => t.dono === quem), [dia, workshops, resp, quem]);
  const feito = (chave: string) => feitos.has(`${dia}|${quem}|${chave}`);
  const total = (rotina?.length ?? 0) + tarefas.length;
  const ok = (rotina ?? []).filter((_, i) => feito(`r${i}`)).length + tarefas.filter((t) => feito(t.chave)).length;
  const pct = total ? Math.round((ok / total) * 100) : 0;
  let ultimo = "";

  return (
    <div className="space-y-4">
      <div className="card">
        <div className="flex flex-wrap items-center gap-3">
          <span className="label">Pessoa</span>
          <select className="input w-auto" value={quem} onChange={(e) => setQuem(e.target.value)}>
            {PESSOAS.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
          <span className="label">Dia</span>
          <input type="date" className="input w-auto" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
          <button className="btn-ghost" onClick={() => setDia(hoje)}>Hoje</button>
        </div>
        <p className="mt-2 text-sm text-mute">{pessoa(quem).papel}</p>
        {!achouPessoa && <p className="mt-1 text-xs text-mute">Seu usuário não corresponde a ninguém da rotina; escolha a pessoa acima.</p>}
      </div>

      <div className="card">
        <b>{ok} de {total} itens feitos ({pct}%)</b>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-track"><div className="h-full bg-ok" style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="mb-2 text-lg font-bold">Rotina do dia</h2>
          {rotina ? rotina.map(([hora, bloco, oque], i) => (
            <Caixa key={i} on={feito(`r${i}`)} onChange={(v) => marcar(dia, quem, `r${i}`, v)}>
              <span className="font-mono text-xs font-semibold text-brand">{hora}</span> <b>{bloco}</b>
              <div className="text-sm text-mute">{oque}</div>
            </Caixa>
          )) : <p className="text-sm italic text-mute">Esta pessoa não tem rotina diária cadastrada, só tarefas de POP.</p>}
        </div>
        <div className="card">
          <h2 className="mb-2 text-lg font-bold">POPs do dia</h2>
          {!tarefas.length && <p className="text-sm italic text-mute">Nenhuma tarefa de POP para esta pessoa neste dia. Cadastre os dias de workshop no calendário.</p>}
          {tarefas.map((t) => {
            const grupo = t.pop.id + t.ws.data, cab = grupo !== ultimo; ultimo = grupo;
            return (
              <div key={t.chave}>
                {cab && <h3 className="mt-3 text-sm font-bold">{t.pop.code} · {t.pop.nome} (workshop de {br(t.ws.data)})</h3>}
                <Caixa on={feito(t.chave)} onChange={(v) => marcar(dia, quem, t.chave, v)}>
                  <div>{t.passo.t}</div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    <span className="chip border-line text-mute">{t.passo.when}</span>
                    {t.passo.mata && <Mata />}
                    {t.passo.proof && <span className="chip border-line text-mute">prova: {t.passo.proof}</span>}
                  </div>
                  {t.passo.why && <div className="mt-1 text-xs text-mute">{t.passo.why}</div>}
                </Caixa>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function Calendario({ hoje, workshops, resp, mudar }: { hoje: string; workshops: Workshop[]; resp: Responsaveis; mudar: (dia: string, hora: string | null) => void }) {
  const [ano, mes0] = hoje.split("-").map(Number);
  const [ym, setYm] = useState({ y: ano, m: mes0 - 1 });
  const [sel, setSel] = useState(hoje);
  const ws = (d: string) => workshops.find((w) => w.data === d);
  const inicio = new Date(ym.y, ym.m, 1 - new Date(ym.y, ym.m, 1).getDay());
  const dias = Array.from({ length: 42 }, (_, i) => new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + i));
  const andar = (n: number) => setYm(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const w = ws(sel);
  const ts = tarefasDoDia(sel, workshops, resp);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="card">
        <div className="mb-3 flex items-center justify-between">
          <button className="btn-ghost" onClick={() => andar(-1)} aria-label="Mês anterior"><ChevronLeft size={16} /></button>
          <b className="capitalize">{MESES[ym.m]} {ym.y}</b>
          <button className="btn-ghost" onClick={() => andar(1)} aria-label="Próximo mês"><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {SEMANA.map((s) => <div key={s} className="text-center text-xs text-mute">{s}</div>)}
          {dias.map((d) => {
            const s = iso(d), w2 = ws(s), n = tarefasDoDia(s, workshops, resp).length;
            return (
              <button key={s} onClick={() => setSel(s)}
                className={`flex min-h-[56px] flex-col gap-0.5 rounded-lg border p-1 text-left ${w2 ? "border-warn bg-warn/10" : "border-line bg-track"} ${d.getMonth() !== ym.m ? "opacity-35" : ""} ${s === sel ? "outline outline-2 outline-brand" : ""}`}>
                <span className={`text-xs ${s === hoje ? "font-bold text-brand" : ""}`}>{d.getDate()}</span>
                {w2 && <span className="text-[10px] text-warn">workshop {w2.hora}</span>}
                {n > 0 && <span className="text-[10px] text-mute">{n} tarefas</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Dia {br(sel)}</h2>
        {w ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip border-brand text-brand">Dia de workshop</span>
            <span className="text-sm">início</span>
            <input type="time" className="input w-auto" value={w.hora} onChange={(e) => mudar(sel, e.target.value || "16:00")} />
            <button className="btn-ghost" onClick={() => mudar(sel, null)}>Tirar workshop</button>
          </div>
        ) : <button className="btn" onClick={() => mudar(sel, "16:00")}>Marcar workshop neste dia</button>}
        {w && comecaAntesDoMeioDia(w.hora) && <div className="aviso mt-3">Evento antes das 12h: montagem da sala, coffee e aviso à limpeza andam 1 dia antes.</div>}
        <h3 className="mt-4 text-sm font-bold">Tarefas dos POPs neste dia</h3>
        {!ts.length && <p className="text-sm italic text-mute">Nenhuma.</p>}
        {ts.map((x) => (
          <div key={x.chave} className="border-t border-line py-2.5 first:border-t-0">
            <div className="text-sm">{x.passo.t}</div>
            <div className="mt-1 flex flex-wrap gap-1">
              <span className="chip border-line text-mute">{x.pop.code}</span>
              <span className={`chip ${x.dono === SEM_DONO ? "border-warn text-warn" : "border-brand text-brand"}`}>{pessoa(x.dono).nome}</span>
              {x.passo.mata && <Mata />}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Pops({ resp, mudar }: { resp: Responsaveis; mudar: (pop: string, passo: number | null, pessoa: string) => void }) {
  const abertos = C.pops.flatMap((p) => p.steps.filter((s) => donoDoPasso(p, s, resp) === SEM_DONO).map((s) => `${p.code} passo ${s.id}`));
  return (
    <div className="space-y-4">
      <div className="card">
        <b>Responsáveis dos passos</b>
        <p className="text-sm text-mute">Escolha quem faz cada passo. A escolha vira tarefa no dia certo, na tela Hoje de cada pessoa, e vale para todo mundo.</p>
        {abertos.length > 0 && <div className="aviso mt-3">Sem responsável ainda ({abertos.length}): {abertos.join(", ")}.</div>}
      </div>
      {C.pops.map((p) => (
        <div key={p.id} className="card">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">{p.code} · {p.nome}</h2>
              <p className="text-sm text-mute">Responsável no POP: {p.resp} · Quando: {p.quando}</p>
            </div>
            <label className="flex items-center gap-2 text-xs text-mute">
              Trocar todos os passos para
              <select className="input w-auto" value="" onChange={(e) => e.target.value && mudar(p.id, null, e.target.value)}>
                <option value="">escolher…</option>
                {C.people.map((pp) => <option key={pp.id} value={pp.id}>{pp.nome}</option>)}
              </select>
            </label>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full">
              <thead><tr><th className="th">#</th><th className="th">Passo</th><th className="th">Quando</th><th className="th">Papel no POP</th><th className="th">Responsável</th></tr></thead>
              <tbody>
                {p.steps.map((s) => {
                  const dono = donoDoPasso(p, s, resp);
                  return (
                    <tr key={s.id}>
                      <td className="td">{s.id}</td>
                      <td className="td">
                        <div>{s.t}</div>
                        <div className="mt-1 flex flex-wrap gap-1">{s.mata && <Mata />}{s.proof && <span className="chip border-line text-mute">prova: {s.proof}</span>}</div>
                      </td>
                      <td className="td whitespace-nowrap">{s.when}</td>
                      <td className="td">{s.role}</td>
                      <td className="td">
                        <select className={`input w-auto ${dono === SEM_DONO ? "border-warn text-warn" : ""}`} value={dono} onChange={(e) => mudar(p.id, s.id, e.target.value)}>
                          {C.people.map((pp) => <option key={pp.id} value={pp.id}>{pp.nome}</option>)}
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {p.erra.length > 0 && <>
            <h3 className="mt-3 text-sm font-bold">Se der errado</h3>
            <ul className="ml-5 list-disc text-sm">{p.erra.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </>}
        </div>
      ))}
      <div className="card">
        <h2 className="text-lg font-bold">Lacunas e conflitos entre o POP e o checklist de montagem</h2>
        <ul className="ml-5 mt-2 list-disc space-y-1 text-sm">{C.gaps.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>
    </div>
  );
}

function Tabela({ cab, linhas }: { cab: string[]; linhas: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr>{cab.map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
        <tbody>{linhas.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Regras() {
  return (
    <div className="space-y-4">
      <div className="card">
        <h2 className="text-lg font-bold">Regras de resposta (horário comercial, 08:30 às 18:00)</h2>
        <p className="mb-3 text-sm text-mute">Lead que escreve interrompe qualquer tarefa de fila. Exceção: na daily comercial (09:00 às 09:20) o prazo conta do fim da reunião.</p>
        <Tabela cab={["Situação", "Quem", "Prazo", "Para o que está fazendo?"]} linhas={C.rules} />
      </div>
      <div className="card">
        <h2 className="text-lg font-bold">Como cada contato é feito (método QUENTE)</h2>
        <ul className="ml-5 mt-2 list-disc space-y-1 text-sm">{C.quente.map((x, i) => <li key={i}>{x}</li>)}</ul>
        <h3 className="mt-4 text-sm font-bold">Follow-ups atrasados</h3>
        <ul className="ml-5 mt-1 list-disc space-y-1 text-sm">{C.followups.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>
      <div className="card">
        <h2 className="mb-3 text-lg font-bold">Indicadores diários</h2>
        <Tabela cab={["Indicador", "Daniel", "Wyllyanne"]} linhas={C.indic} />
      </div>
    </div>
  );
}
