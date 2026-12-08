"use client";
import { useMemo, useState, useTransition } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, Settings, X } from "lucide-react";
import {
  C, SEM_DONO, br, comecaAntesDoMeioDia, donoDoPasso, iso, montarDia, naRotinaDoDia, pessoa, pessoaDoPerfil, tarefasDoDia,
  type Responsaveis, type Tarefa, type Workshop,
} from "@/lib/rotina/regras";
import { definirResponsavel, marcarFeito, salvarWorkshop, tirarWorkshop } from "./actions";

// Primeira tela da aba SDR: a rotina do SDR 1 e do SDR 2, cada um na sua aba (gestao, 08/12/2026: nao lado a lado).
// Calendario de workshops, POPs e responsaveis e Regras ficam na engrenagem; so gestor e administrador alteram.
const COLUNAS: [string, string][] = [["daniel", "SDR 1"], ["wyllyanne", "SDR 2"]];
type Config = "calendario" | "pops" | "regras";
const CONFIGS: [Config, string][] = [["calendario", "Calendário de workshops"], ["pops", "POPs e responsáveis"], ["regras", "Regras e indicadores"]];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

type Props = { hoje: string; nomePerfil?: string | null; podeEditar: boolean; workshops: Workshop[]; responsaveis: Responsaveis; feitos: string[]; erro: string | null };

export default function RotinaVendedor(props: Props) {
  const [dia, setDia] = useState(props.hoje);
  const [config, setConfig] = useState<Config | null>(null);
  // SDR 1 e SDR 2 em abas (um de cada vez); abre na aba de quem esta logado, senao no SDR 1
  const [sdr, setSdr] = useState(() => { const eu = pessoaDoPerfil(props.nomePerfil); return COLUNAS.some(([id]) => id === eu) ? eu! : COLUNAS[0][0]; });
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
  const marcar = (pessoaId: string, chave: string, on: boolean) => {
    const k = `${dia}|${pessoaId}|${chave}`, d = dia;
    const mudar = (v: boolean) => setFeitos((s) => { const n = new Set(s); v ? n.add(k) : n.delete(k); return n; });
    mudar(on);
    gravar(() => marcarFeito(d, pessoaId, chave, on), () => mudar(!on));
  };
  const mudarWorkshop = (d: string, hora: string | null) => {
    const antes = workshops;
    setWorkshops(hora === null ? antes.filter((w) => w.data !== d) : [...antes.filter((w) => w.data !== d), { data: d, hora }].sort((a, b) => a.data.localeCompare(b.data)));
    gravar(() => (hora === null ? tirarWorkshop(d) : salvarWorkshop(d, hora)), () => setWorkshops(antes));
  };
  const mudarDono = (popId: string, passoId: number | null, pessoaId: string) => {
    const antes = resp;
    const pop = C.pops.find((p) => p.id === popId)!;
    const ids = passoId === null ? pop.steps.map((s) => s.id) : [passoId];
    setResp({ ...antes, ...Object.fromEntries(ids.map((id) => [`${popId}:${id}`, pessoaId])) });
    gravar(() => definirResponsavel(popId, passoId, pessoaId), () => setResp(antes));
  };

  // rotina diaria: so atividades de workshop a 7 dias ou menos (naRotinaDoDia)
  const tarefas = useMemo(() => tarefasDoDia(dia, workshops, resp).filter((t) => naRotinaDoDia(t, dia)), [dia, workshops, resp]);
  const feito = (pessoaId: string, chave: string) => feitos.has(`${dia}|${pessoaId}|${chave}`);
  const semDono = tarefas.filter((t) => t.dono === SEM_DONO);

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="page-title">Rotina vendedor</h1>
      <p className="page-sub">A rotina do dia de cada SDR e as tarefas dos POPs do workshop.</p>

      <div className="mt-5 flex gap-2 border-b border-line">
        <button className="border-b-2 border-brand px-3 py-2 text-sm font-bold">SDR</button>
        <button disabled title="Será adicionada depois" className="cursor-not-allowed border-b-2 border-transparent px-3 py-2 text-sm text-mute opacity-50">Closer (em breve)</button>
      </div>

      <div role="tablist" aria-label="SDR" className="mt-3 flex gap-2 border-b border-line">
        {COLUNAS.map(([id, rotulo]) => (
          <button key={id} role="tab" aria-selected={sdr === id} onClick={() => setSdr(id)}
            className={`border-b-2 px-3 py-2 text-sm ${sdr === id ? "border-brand font-bold" : "border-transparent text-mute hover:text-ink"}`}>
            {rotulo} <span className="font-normal text-mute">· {pessoa(id).nome}</span>
          </button>
        ))}
      </div>

      {erro && <div className="aviso mt-4">{erro}</div>}

      <div className="card mt-4 flex flex-wrap items-center gap-3">
        <span className="label">Dia</span>
        <input type="date" className="input w-auto" value={dia} onChange={(e) => e.target.value && setDia(e.target.value)} />
        <button className="btn-ghost" onClick={() => setDia(props.hoje)}>Hoje</button>
        {workshops.some((w) => w.data === dia) && <span className="chip border-warn text-warn">Dia de workshop</span>}
        {/* configuracoes da aba SDR: calendario de workshops, POPs e responsaveis, regras */}
        <button className="btn-ghost ml-auto" onClick={() => setConfig("calendario")} title="Calendário de workshops, POPs e responsáveis, regras">
          <Settings size={16} />Configurações do SDR
        </button>
      </div>

      <div className="mt-4">
        {COLUNAS.filter(([id]) => id === sdr).map(([id, rotulo]) => (
          <Coluna key={id} pessoaId={id} rotulo={rotulo} dia={dia} tarefas={tarefas.filter((t) => t.dono === id)} feito={(c) => feito(id, c)} marcar={(c, v) => marcar(id, c, v)} />
        ))}
      </div>

      {semDono.length > 0 && (
        <div className="card mt-4">
          <h2 className="text-lg font-bold">Tarefas de POP do dia sem responsável</h2>
          <p className="text-sm text-mute">Escolha quem faz em Configurações → POPs e responsáveis.</p>
          <ListaTarefas tarefas={semDono} feito={(c) => feito(SEM_DONO, c)} marcar={(c, v) => marcar(SEM_DONO, c, v)} />
        </div>
      )}

      {config && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/60" onClick={() => setConfig(null)}>
          <aside role="dialog" aria-modal="true" aria-label="Configurações da rotina" className="relative h-full w-full max-w-4xl overflow-y-auto border-l border-line bg-card p-5 md:p-7" onClick={(e) => e.stopPropagation()}>
            <button aria-label="Fechar" className="absolute right-4 top-4 rounded-lg p-1.5 text-mute hover:bg-track hover:text-ink" onClick={() => setConfig(null)}><X size={20} /></button>
            <h2 className="text-2xl font-extrabold">Configurações do SDR</h2>
            {!props.podeEditar && (
              <p className="mt-2 flex items-center gap-2 text-sm text-mute"><Eye size={15} />Só para consulta: quem altera é o gestor ou o administrador.</p>
            )}
            <div className="mt-4 flex flex-wrap gap-2">
              {CONFIGS.map(([k, t]) => (
                <button key={k} onClick={() => setConfig(k)} className={`chip px-3 py-1.5 text-sm ${config === k ? "chip-on" : "border-line text-mute"}`}>{t}</button>
              ))}
            </div>
            {erro && <div className="aviso mt-4">{erro}</div>}
            <div className="mt-5">
              {config === "calendario" && <Calendario hoje={props.hoje} workshops={workshops} resp={resp} mudar={mudarWorkshop} pode={props.podeEditar} />}
              {config === "pops" && <Pops resp={resp} mudar={mudarDono} pode={props.podeEditar} />}
              {config === "regras" && <Regras />}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

// tarefas de POP separadas por workshop (cada data no seu bloquinho), do workshop mais proximo para o mais distante
function porWorkshop(tarefas: Tarefa[]): [Workshop, Tarefa[]][] {
  const m = new Map<string, [Workshop, Tarefa[]]>();
  for (const t of tarefas) { const k = t.ws.data + " " + t.ws.hora; if (!m.has(k)) m.set(k, [t.ws, []]); m.get(k)![1].push(t); }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
}
const rotuloWs = (ws: Workshop) => { const [y, mo, d] = ws.data.split("-").map(Number); return `Workshop ${SEMANA[new Date(y, mo - 1, d).getDay()]} ${br(ws.data).slice(0, 5)} às ${ws.hora}`; };

function Caixa({ on, onChange, children }: { on: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 border-t border-line py-3 first:border-t-0">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#5fd39a]" />
      <div className={on ? "text-mute line-through" : ""}>{children}</div>
    </label>
  );
}
const Mata = () => <span className="chip border-bad/40 bg-bad/10 text-bad">● MATA</span>;

function ListaTarefas({ tarefas, feito, marcar }: { tarefas: Tarefa[]; feito: (c: string) => boolean; marcar: (c: string, v: boolean) => void }) {
  return <>{porWorkshop(tarefas).map(([ws, ts]) => (
    <div key={ws.data + ws.hora} className="mt-3 rounded-xl border border-line px-3 pb-1 pt-2">
      <h4 className="text-sm font-bold text-warn">{rotuloWs(ws)} <span className="font-normal text-mute">· {ts.filter((t) => feito(t.chave)).length} de {ts.length} feitas</span></h4>
      <ItensPop tarefas={ts} feito={feito} marcar={marcar} />
    </div>
  ))}</>;
}

function ItensPop({ tarefas, feito, marcar }: { tarefas: Tarefa[]; feito: (c: string) => boolean; marcar: (c: string, v: boolean) => void }) {
  let ultimo = "";
  return <>{tarefas.map((t) => {
    const cab = t.pop.id !== ultimo; ultimo = t.pop.id;
    return (
      <div key={t.chave}>
        {cab && <h5 className="mt-2 text-xs font-semibold uppercase tracking-wider text-mute">{t.pop.code} · {t.pop.nome}</h5>}
        <Caixa on={feito(t.chave)} onChange={(v) => marcar(t.chave, v)}>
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
  })}</>;
}

function Subtarefa({ t, feito, marcar }: { t: Tarefa; feito: (c: string) => boolean; marcar: (c: string, v: boolean) => void }) {
  return (
    <Caixa on={feito(t.chave)} onChange={(v) => marcar(t.chave, v)}>
      <div className="text-sm">{t.passo.t}</div>
      <div className="mt-1 flex flex-wrap gap-1">
        <span className="chip border-line text-mute">{t.pop.code}</span>
        <span className="chip border-line text-mute">{t.passo.when}</span>
        {t.passo.mata && <Mata />}
        {t.passo.proof && <span className="chip border-line text-mute">prova: {t.passo.proof}</span>}
      </div>
      {t.passo.why && <div className="mt-1 text-xs text-mute">{t.passo.why}</div>}
    </Caixa>
  );
}

// Dia da pessoa montado pelos POPs (montarDia): macroetapas de POP primeiro, rotina padrao nos horarios livres
function Coluna({ pessoaId, rotulo, dia, tarefas, feito, marcar }: { pessoaId: string; rotulo: string; dia: string; tarefas: Tarefa[]; feito: (c: string) => boolean; marcar: (c: string, v: boolean) => void }) {
  const p = pessoa(pessoaId);
  const { blocos, fora, substituidos } = montarDia(pessoaId, dia, tarefas);
  const caixas = [...blocos.filter((b) => b.chave).map((b) => b.chave!), ...blocos.flatMap((b) => b.fixas.map((f) => f.chave)), ...tarefas.map((t) => t.chave)];
  const ok = caixas.filter(feito).length, total = caixas.length;
  const pct = total ? Math.round((ok / total) * 100) : 0;
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set());
  const alternar = (id: string) => setAbertos((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  return (
    <div className="card">
      <div className="label">{rotulo}</div>
      <h2 className="text-xl font-extrabold">{p.nome}</h2>
      <p className="text-sm text-mute">{p.papel}</p>
      <div className="mt-3 flex items-center justify-between text-sm"><b>{ok} de {total} feitos</b><span className="text-mute">{pct}%</span></div>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-track"><div className="h-full bg-ok" style={{ width: `${pct}%` }} /></div>

      <h3 className="mt-5 text-sm font-bold uppercase tracking-wider text-mute">Rotina do dia</h3>
      {blocos.map((b) => {
        const cab = (
          <>
            <span className={`font-mono text-xs font-semibold ${b.pop ? "text-warn" : "text-brand"}`}>{b.hora}</span> <b>{b.nome}</b>
            {b.pop && <span className="chip ml-2 border-warn text-warn">POP</span>}
            <div className="text-sm text-mute">{b.oque}</div>
          </>
        );
        const id = b.chave ?? b.nome;
        return (
          <div key={id} className="border-t border-line first:border-t-0">
            {b.chave ? <Caixa on={feito(b.chave)} onChange={(v) => marcar(b.chave!, v)}>{cab}</Caixa> : <div className="py-3">{cab}</div>}
            {b.fixas.length > 0 && (() => {
              // subtarefas fixas do bloco: recolhidas por padrao, abrem e fecham no botao
              const fid = `${id}|fixas`, aberto = abertos.has(fid), feitas = b.fixas.filter((f) => feito(f.chave)).length;
              return (
                <div className="mb-2 ml-8">
                  <button type="button" onClick={() => alternar(fid)} aria-expanded={aberto}
                    className="flex items-center gap-1.5 rounded-lg border border-brand/40 bg-brand/5 px-2.5 py-1 text-xs font-semibold text-brand hover:bg-brand/10">
                    {aberto ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {b.fixas.length} {b.fixas.length === 1 ? "subtarefa" : "subtarefas"} · {feitas} {feitas === 1 ? "feita" : "feitas"}
                    <span className="font-normal text-mute">({aberto ? "esconder" : "ver"})</span>
                  </button>
                  {aberto && (
                    <div className="mt-1 border-l-2 border-brand/40 pl-3">
                      {b.fixas.map((f) => <Caixa key={f.chave} on={feito(f.chave)} onChange={(v) => marcar(f.chave, v)}><div className="text-sm">{f.t}</div></Caixa>)}
                    </div>
                  )}
                </div>
              );
            })()}
            {b.subs.length > 0 && (
              <div className="mb-3 ml-8 space-y-1.5">
                {/* atividades do bloco separadas por workshop, cada uma recolhida por padrao: data do workshop e quantas atividades tem */}
                {porWorkshop(b.subs).map(([ws, ts]) => {
                  const gid = `${id}|${ws.data}|${ws.hora}`, aberto = abertos.has(gid), feitas = ts.filter((t) => feito(t.chave)).length;
                  return (
                    <div key={gid}>
                      <button type="button" onClick={() => alternar(gid)} aria-expanded={aberto}
                        className="flex items-center gap-1.5 rounded-lg border border-warn/40 bg-warn/5 px-2.5 py-1 text-xs font-semibold text-warn hover:bg-warn/10">
                        {aberto ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        {rotuloWs(ws)} · {ts.length} {ts.length === 1 ? "atividade" : "atividades"} · {feitas} {feitas === 1 ? "feita" : "feitas"}
                        <span className="font-normal text-mute">({aberto ? "esconder" : "ver"})</span>
                      </button>
                      {aberto && (
                        <div className="mt-1 border-l-2 border-warn/40 pl-3">
                          {ts.map((t) => <Subtarefa key={t.chave} t={t} feito={feito} marcar={marcar} />)}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}

      {substituidos.length > 0 && (
        <p className="mt-3 text-xs text-mute">Fora da rotina hoje por causa do workshop: {substituidos.map((s) => `${s.nome} (${s.hora}, cede para ${s.por})`).join("; ")}.</p>
      )}

      <h3 className="mt-5 text-sm font-bold uppercase tracking-wider text-mute">Outras tarefas de POP do dia</h3>
      {fora.length ? <ListaTarefas tarefas={fora} feito={feito} marcar={marcar} /> : <p className="mt-2 text-sm italic text-mute">Nenhuma.</p>}
    </div>
  );
}

function Calendario({ hoje, workshops, resp, mudar, pode }: { hoje: string; workshops: Workshop[]; resp: Responsaveis; mudar: (dia: string, hora: string | null) => void; pode: boolean }) {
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
    <div className="grid gap-4 lg:grid-cols-2">
      <div>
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
      <div>
        <h3 className="mb-3 text-lg font-bold">Dia {br(sel)}</h3>
        {w ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip border-brand text-brand">Dia de workshop</span>
            <span className="text-sm">início</span>
            <input type="time" className="input w-auto" value={w.hora} disabled={!pode} onChange={(e) => mudar(sel, e.target.value || "16:00")} />
            {pode && <button className="btn-ghost" onClick={() => mudar(sel, null)}>Tirar workshop</button>}
          </div>
        ) : pode ? <button className="btn" onClick={() => mudar(sel, "16:00")}>Marcar workshop neste dia</button> : <p className="text-sm text-mute">Sem workshop neste dia.</p>}
        {w && comecaAntesDoMeioDia(w.hora) && <div className="aviso mt-3">Evento antes das 12h: montagem da sala, coffee e aviso à limpeza andam 1 dia antes.</div>}
        <h4 className="mt-4 text-sm font-bold">Tarefas dos POPs neste dia</h4>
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

function Pops({ resp, mudar, pode }: { resp: Responsaveis; mudar: (pop: string, passo: number | null, pessoa: string) => void; pode: boolean }) {
  const abertos = C.pops.flatMap((p) => p.steps.filter((s) => donoDoPasso(p, s, resp) === SEM_DONO).map((s) => `${p.code} passo ${s.id}`));
  return (
    <div className="space-y-6">
      <p className="text-sm text-mute">Quem faz cada passo. A escolha vira tarefa no dia certo, na coluna da pessoa.</p>
      {abertos.length > 0 && <div className="aviso">Sem responsável ainda ({abertos.length}): {abertos.join(", ")}.</div>}
      {C.pops.map((p) => (
        <div key={p.id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">{p.code} · {p.nome}</h3>
              <p className="text-sm text-mute">Responsável no POP: {p.resp} · Quando: {p.quando}</p>
            </div>
            {pode && (
              <label className="flex items-center gap-2 text-xs text-mute">
                Trocar todos os passos para
                <select className="input w-auto" value="" onChange={(e) => e.target.value && mudar(p.id, null, e.target.value)}>
                  <option value="">escolher…</option>
                  {C.people.map((pp) => <option key={pp.id} value={pp.id}>{pp.nome}</option>)}
                </select>
              </label>
            )}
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
                        <select className={`input w-auto ${dono === SEM_DONO ? "border-warn text-warn" : ""}`} value={dono} disabled={!pode} onChange={(e) => mudar(p.id, s.id, e.target.value)}>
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
            <h4 className="mt-3 text-sm font-bold">Se der errado</h4>
            <ul className="ml-5 list-disc text-sm">{p.erra.map((x, i) => <li key={i}>{x}</li>)}</ul>
          </>}
        </div>
      ))}
      <div>
        <h3 className="text-lg font-bold">Lacunas e conflitos entre o POP e o checklist de montagem</h3>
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
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-bold">Regras de resposta (horário comercial, 08:30 às 18:00)</h3>
        <p className="mb-3 text-sm text-mute">Lead que escreve interrompe qualquer tarefa de fila. Exceção: na daily comercial (09:00 às 09:20) o prazo conta do fim da reunião.</p>
        <Tabela cab={["Situação", "Quem", "Prazo", "Para o que está fazendo?"]} linhas={C.rules} />
      </div>
      <div>
        <h3 className="text-lg font-bold">Como cada contato é feito (método QUENTE)</h3>
        <ul className="ml-5 mt-2 list-disc space-y-1 text-sm">{C.quente.map((x, i) => <li key={i}>{x}</li>)}</ul>
        <h4 className="mt-4 text-sm font-bold">Follow-ups atrasados</h4>
        <ul className="ml-5 mt-1 list-disc space-y-1 text-sm">{C.followups.map((x, i) => <li key={i}>{x}</li>)}</ul>
      </div>
      <div>
        <h3 className="mb-3 text-lg font-bold">Indicadores diários</h3>
        <Tabela cab={["Indicador", "Daniel", "Wyllyanne"]} linhas={C.indic} />
      </div>
    </div>
  );
}
