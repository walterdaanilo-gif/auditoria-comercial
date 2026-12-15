"use client";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { duracao } from "@/lib/format";
import PeriodoSeletor from "./PeriodoSeletor";
import AtualizaSozinha from "./AtualizaSozinha";
import BotaoAtualizarCrm from "./BotaoAtualizarCrm";
import { CATALOGO, temItem, tituloDe, type QuadroCfg } from "@/lib/quadrosTv";
import { calcularRitmo, eixoY, seloFalta, inteiro, moeda, tomPorDiferenca, type Kpi, type LeadSemRetorno, type Pessoa, type Tom, type VisaoGeralDados } from "./calc";

// Tela fixa da TV do comercial (sem rodizio), fundo claro, 1920x1080 escalada para qualquer TV.
// So mostra o que o Cabueta mede. Cores de texto com contraste minimo de 4,5:1 sobre o branco.
// As cores sao variaveis CSS: o botao Modo claro/escuro troca os valores (paleta Weevo) sem mudar o resto do codigo.
const tom = (t: Tom) => ({ c: `var(--vg-${t}-c)`, bg: `var(--vg-${t}-bg)`, barra: `var(--vg-${t}-barra)` });
const TOM: Record<Tom, { c: string; bg: string; barra: string }> = { ok: tom("ok"), warn: tom("warn"), bad: tom("bad"), neutro: tom("neutro") };
const C = { texto: "var(--vg-texto)", mute: "var(--vg-mute)", label: "var(--vg-label)", linha: "var(--vg-linha)", trilho: "var(--vg-trilho)", real: "var(--vg-real)" };
// [claro, escuro] de cada cor
const TEMA_CLARO = "--vg-meta:#12a150;--vg-texto:#10201e;--vg-mute:#4f6462;--vg-label:#0d6b5f;--vg-linha:#d3dddb;--vg-trilho:#e2eae8;--vg-real:#0f9b86;--vg-ok-c:#0a7a4b;--vg-ok-bg:#dcf4e7;--vg-ok-barra:#1fa86a;--vg-warn-c:#8a5a00;--vg-warn-bg:#fdf0cc;--vg-warn-barra:#e0a100;--vg-bad-c:#b42318;--vg-bad-bg:#fde3e0;--vg-bad-barra:#e5484d;--vg-neutro-c:#3d5250;--vg-neutro-bg:#e6eeed;--vg-neutro-barra:#9bb0ad;--vg-quadro:#fff;--vg-caixa:#f7faf9;--vg-dentro:#eef6f4;--vg-destaque:#e3f4f0;--vg-grade:#d9e3e1;--vg-borda-fat:#b7dad3;--vg-tracejado:#b3c4c1;--vg-avatar:#c9d6d3;--vg-kpi-ruim-bg:#fff1ef;--vg-kpi-ruim-borda:#f1b8b2;--vg-fundo:#f3f6f5;--vg-brilho:rgba(109,207,192,.18);--vg-veu:rgba(16,32,30,.45);--vg-sombra:rgba(16,32,30,.05);--vg-forte-bg:#0f3b38;--vg-forte-texto:#fff;--vg-forte-borda:#0f3b38";
const TEMA_ESCURO = "--vg-meta:#3ee07f;--vg-texto:#f4fbf9;--vg-mute:#c3cdcb;--vg-label:#86e0d2;--vg-linha:#34403f;--vg-trilho:#26302f;--vg-real:#6dcfc0;--vg-ok-c:#7ce8b2;--vg-ok-bg:#163a2c;--vg-ok-barra:#5fd39a;--vg-warn-c:#ffcf7d;--vg-warn-bg:#3d2f15;--vg-warn-barra:#f0b45a;--vg-bad-c:#ffaaa0;--vg-bad-bg:#45201d;--vg-bad-barra:#ff6f61;--vg-neutro-c:#c3cdcb;--vg-neutro-bg:#26302f;--vg-neutro-barra:#5b6a68;--vg-quadro:#151b1e;--vg-caixa:#1a2225;--vg-dentro:#212b2e;--vg-destaque:#16302e;--vg-grade:#2b3433;--vg-borda-fat:#24433f;--vg-tracejado:#3a4746;--vg-avatar:#2b3433;--vg-kpi-ruim-bg:#2b1816;--vg-kpi-ruim-borda:#93433b;--vg-fundo:#0c1212;--vg-brilho:rgba(28,71,70,.45);--vg-veu:rgba(0,0,0,.6);--vg-sombra:rgba(0,0,0,.35);--vg-forte-bg:linear-gradient(90deg,#86dccd,#5fbcae);--vg-forte-texto:#0c1212;--vg-forte-borda:transparent";
type Tema = "claro" | "escuro";
const CSS = `
.vg{${TEMA_CLARO};color-scheme:light;font-family:'Inter Variable',Inter,system-ui,sans-serif;color:${C.texto}}
.vg[data-tema=escuro]{${TEMA_ESCURO};color-scheme:dark}
.vg select option{background:var(--vg-quadro);color:${C.texto}}
.vg *{box-sizing:border-box}
.vg .cd{background:var(--vg-quadro);border:1px solid ${C.linha};border-radius:20px;min-width:0;min-height:0;box-shadow:0 1px 2px var(--vg-sombra)}
.vg .lb{font-weight:700;font-size:16px;letter-spacing:.16em;text-transform:uppercase;color:${C.label}}
.vg .vl{font-weight:800;letter-spacing:-.03em;line-height:1;color:${C.texto}}
.vg .mu{font-weight:500;font-size:18px;color:${C.mute}}
.vg .row{display:flex;align-items:center;gap:12px;min-width:0}
.vg .st{font-weight:700;font-size:16px;border-radius:999px;padding:5px 14px;white-space:nowrap}
.vg .nw{white-space:nowrap}
.vg .bt{font-family:inherit;font-weight:700;font-size:16px;border-radius:999px;padding:8px 15px;cursor:pointer;text-decoration:none;flex-shrink:0;border:1px solid ${C.linha};background:var(--vg-quadro);color:${C.texto}}
.vg .bt:hover{border-color:${C.label}}
.vg .bt:focus-visible,.vg .pr:focus-visible{outline:2px solid ${C.label};outline-offset:2px}
.vg .bt-forte{background:var(--vg-forte-bg);border-color:var(--vg-forte-borda);color:var(--vg-forte-texto)}
.vg .pr{font-family:inherit;border:1px solid transparent;cursor:pointer;transition:border-color .15s,filter .15s}
.vg .pr:hover{border-color:${C.label};filter:brightness(1.05)}
.vg select,.vg input[type=date]{font-family:inherit;color:${C.texto};background:transparent;border:0;outline:none}
.vg select:focus-visible,.vg input[type=date]:focus-visible{outline:2px solid ${C.label}}
`;

// pequeno: nas linhas compactas do cartao (numero, barra e selo juntos), para sobrar espaco para a barra
function Selo({ tom, children, pequeno = false }: { tom: Tom; children: ReactNode; pequeno?: boolean }) {
  return <span className="st" style={{ color: TOM[tom].c, background: TOM[tom].bg, ...(pequeno ? { fontSize: 14, padding: "3px 10px" } : {}) }}>{children}</span>;
}
// Selo do canto do cartao, ao lado do nome ("Leads sem retorno" do SDR e "Conversao workshop" do closer): os dois com o mesmo
// formato, numero em cima e o nome numa linha embaixo, centralizados (antes o numero ficava torto ao lado de um texto de 2 linhas)
function SeloCanto({ rotulo, valor, cor, clica, abrir, dica }: { rotulo: string; valor: string; cor?: string; clica: boolean; abrir: () => void; dica: string }) {
  return (
    <button type="button" className="pr" onClick={() => clica && abrir()} disabled={!clica} aria-haspopup="dialog" title={clica ? dica : undefined} aria-label={rotulo}
      style={{ background: "var(--vg-dentro)", borderRadius: 12, padding: "6px 12px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3, minWidth: 104, flexShrink: 0, color: "inherit", cursor: clica ? "pointer" : "default" }}>
      <span className="vl nw" style={{ fontSize: 28, color: cor }}>{valor}</span>
      <span className="nw" style={{ fontWeight: 600, color: C.mute, fontSize: 12, lineHeight: 1 }}>{rotulo}</span>
    </button>
  );
}
const Barra = ({ pct, tom }: { pct: number; tom: Tom }) => (
  <div style={{ position: "relative", height: 12, background: C.trilho, borderRadius: 6 }}>
    <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.min(100, Math.max(0, pct))}%`, borderRadius: 6, background: TOM[tom].barra }} />
  </div>
);

// Tela cheia: o botao vira "Sair da tela cheia" quando ela esta ligada (o Esc do navegador tambem sai)
function BotaoTelaCheia() {
  const [cheia, setCheia] = useState(false);
  useEffect(() => {
    const f = () => setCheia(!!document.fullscreenElement);
    f(); document.addEventListener("fullscreenchange", f);
    return () => document.removeEventListener("fullscreenchange", f);
  }, []);
  const alternar = () => { try { if (document.fullscreenElement) void document.exitFullscreen(); else void document.documentElement.requestFullscreen(); } catch { /* navegador sem tela cheia */ } };
  return <button type="button" onClick={alternar} className={`bt nw${cheia ? "" : " bt-forte"}`}>{cheia ? "Sair da tela cheia" : "Tela cheia"}</button>;
}

// ---------------- cabecalho ----------------
function Cabecalho({ d, tema, trocarTema }: { d: VisaoGeralDados; tema: Tema; trocarTema: () => void }) {
  return (
    // uma linha so, altura fixa (a tela e 1920x1080: cabecalho mais alto esprime os cartoes). Sem espaco, o nome e o
    // "Atualizado as" encolhem com reticencias; o seletor de periodo e os botoes ficam inteiros
    <div className="row" style={{ gap: 12, height: 52, flexShrink: 0 }}>
      <Link href="/" title="Voltar ao painel" style={{ display: "flex", background: "#0f3b38", borderRadius: 14, padding: "8px 18px", flexShrink: 0 }}><img src="/weevo-logo.png" alt="Weevo" style={{ height: 30, width: "auto" }} /></Link>
      <span className="lb nw" style={{ color: C.mute, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>Cabueta do Elon Musk</span>
      <span className="mu nw" style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>Atualizado às {d.atualizadoEm}</span>
      <div style={{ flex: 1 }} />
      <Link href="/" className="bt nw" title="Voltar para a tela inicial do Cabueta">← Tela inicial</Link>
      {!d.demo && <><BotaoAtualizarCrm /><AtualizaSozinha /></>}
      <button type="button" onClick={trocarTema} className="bt nw" data-tema-botao aria-label={tema === "escuro" ? "Mudar para o modo claro" : "Mudar para o modo escuro"}>{tema === "escuro" ? "☀ Modo claro" : "☾ Modo escuro"}</button>
      <BotaoTelaCheia />
      {d.demo && <span className="st nw" style={{ background: TOM.neutro.bg, color: TOM.neutro.c }}>EXEMPLO · NÚMEROS FICTÍCIOS</span>}
      {(() => {
        const detalhe = detalheDe(d.periodo);
        return d.demo ? (
          <div className="row cd" style={{ borderRadius: 999, padding: "10px 24px", gap: 14 }}>
            <span className="lb nw" style={{ fontSize: 15 }}>Período</span>
            <span className="nw" style={{ fontWeight: 700, fontSize: 21 }}>{d.periodo.rotulo}</span>
            <span className="mu nw">{detalhe}</span>
          </div>
        ) : <PeriodoSeletor p={d.periodo.p} de={d.periodo.de} ate={d.periodo.ate} detalhe={detalhe} />;
      })()}
    </div>
  );
}

// ---------------- faturamento ----------------
function Grafico({ d }: { d: VisaoGeralDados }) {
  const { fat, periodo } = d;
  const [foco, setFoco] = useState<number | null>(null); // dia com o mouse em cima (indice em "dias")
  const N = periodo.diasUteisMes, du = periodo.diaUtil;
  const r = calcularRitmo(fat.real, fat.meta, du, N);
  const eixo = eixoY(Math.max(fat.meta ?? 0, r.projecao ?? 0, fat.real));
  // Eixo X = dias corridos do periodo (como no painel de referencia): as linhas so sobem nos dias uteis e ficam retas
  // nos fins de semana e feriados. A meta e distribuida pelos dias uteis; o realizado e o acumulado de cada dia.
  const ano = Number(periodo.de.slice(0, 4)) || new Date().getFullYear();
  const isoDe = (ddmm: string, base: number) => `${Number(ddmm.slice(3, 5)) < Number(periodo.de.slice(5, 7)) ? base + 1 : base}-${ddmm.slice(3, 5)}-${ddmm.slice(0, 2)}`; // virada de ano
  const uteis = new Set(fat.datasUteis.map((t) => isoDe(t, ano)));
  const ini = fat.datasUteis.length ? `${periodo.de.slice(0, 8)}01` : periodo.de;
  const fimIso = fat.datasUteis.length ? (() => { const u = isoDe(fat.datasUteis[fat.datasUteis.length - 1], ano); const f = new Date(u + "T12:00:00Z"); const ult = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)); return periodo.mensal ? ult.toISOString().slice(0, 10) : u; })() : periodo.ate;
  const dias: { iso: string; du: number }[] = [];
  for (let t = new Date((periodo.mensal ? ini : periodo.de) + "T12:00:00Z"), n = 0; t.toISOString().slice(0, 10) <= fimIso && dias.length < 62; t.setUTCDate(t.getUTCDate() + 1)) {
    const iso = t.toISOString().slice(0, 10);
    if (uteis.has(iso)) n++;
    dias.push({ iso, du: n });
  }
  const D = Math.max(dias.length, 2);
  const hojeK = Math.max(0, Math.min(D - 1, dias.findIndex((x) => x.iso === periodo.ate) >= 0 ? dias.findIndex((x) => x.iso === periodo.ate) : dias.filter((x) => x.du <= du).length - 1));
  const X0 = 150, XF = 1010;
  const X = (k: number) => X0 + (k / (D - 1)) * (XF - X0);
  const Y = (v: number) => Math.max(14, 480 - (v / eixo.topo) * 440);
  // acumulado realizado de cada dia: o da serie do ultimo dia util ate aquele dia
  const realAte = (dk: number) => { let v = 0; for (const s of fat.serie) if (s.du <= dk) v = s.real; return v; };
  const ptsReal = dias.slice(0, hojeK + 1).map((x, k) => [X(k), Y(k === hojeK ? fat.real : realAte(x.du))] as [number, number]);
  const linha = (P: [number, number][]) => P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const ptsMeta = fat.meta ? dias.map((x, k) => [X(k), Y((fat.meta! * x.du) / N)] as [number, number]) : [];
  const ritmoDia = fat.real / Math.max(du, 1);
  const ptsProj = du < N ? dias.slice(hojeK).map((x, k) => [X(hojeK + k), Y(fat.real + ritmoDia * Math.max(x.du - du, 0))] as [number, number]) : [];
  const xh = X(hojeK), yh = Y(fat.real);
  const mil = (v: number) => (v === 0 ? "0" : `${Math.round(v / 1000)} mil`);
  const ddmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  // meta e projecao: rotulo de duas linhas (nome e valor) na coluna da direita, na altura do fim de cada linha
  const fins = [
    ...(fat.meta ? [{ nome: "meta", valor: moeda(fat.meta), v: fat.meta, cor: "var(--vg-meta)" }] : []),
    ...(du < N && r.projecao !== null ? [{ nome: "projeção", valor: moeda(r.projecao), v: r.projecao, cor: C.texto }] : []),
  ].sort((a, b) => b.v - a.v);
  const rotulosFim: { nome: string; valor: string; y: number; cor: string }[] = [];
  fins.forEach((f, i) => {
    let y = Math.min(Math.max(Y(f.v), 34), 446);
    if (i > 0) y = Math.max(y, rotulosFim[0].y + 70);
    if (y > 446) { y = 446; rotulosFim[0].y = Math.min(rotulosFim[0].y, y - 70); }
    rotulosFim.push({ ...f, y });
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, minWidth: 0, minHeight: 0 }}>
      <div className="row" style={{ gap: 16 }}>
        <span className="lb nw" style={{ color: C.mute }}>Acumulado x meta</span><div style={{ flex: 1 }} />
        <span className="row" style={{ gap: 8 }}><span style={{ width: 24, height: 5, background: C.real, borderRadius: 3 }} /><span className="mu" style={{ fontSize: 16 }}>Realizado</span></span>
        <span className="row" style={{ gap: 8 }}><span style={{ width: 24, borderTop: "3px dashed var(--vg-meta)" }} /><span className="mu" style={{ fontSize: 16, color: "var(--vg-meta)", fontWeight: 700 }}>Meta pelos dias úteis</span></span>
        <span className="row" style={{ gap: 8 }}><span style={{ width: 24, borderTop: `3px dotted ${C.texto}` }} /><span className="mu" style={{ fontSize: 16 }}>Projeção</span></span>
      </div>
      <svg width="100%" viewBox="0 0 1240 560" preserveAspectRatio="xMidYMid meet" style={{ flex: 1, minHeight: 0 }} role="img" aria-label={`Faturamento acumulado: ${moeda(fat.real)} no dia útil ${du}${fat.meta ? `, meta ${moeda(fat.meta)}` : ""}`}>
        <defs><linearGradient id="vgar" x1="0" y1="0" x2="0" y2="1.3"><stop offset="0" stopColor={C.real} stopOpacity=".28" /><stop offset="1" stopColor={C.real} stopOpacity="0" /></linearGradient></defs>
        {/* linhas horizontais do eixo, bem visiveis */}
        <g stroke="var(--vg-tracejado)" strokeWidth="2.2">{eixo.marcas.map((m) => <line key={m} x1={X0} y1={Y(m)} x2={XF} y2={Y(m)} />)}</g>
        <g fill={C.mute} fontSize="28" textAnchor="end">{eixo.marcas.map((m) => <text key={m} x={X0 - 14} y={Y(m) + 10}>{mil(m)}</text>)}</g>
        {/* hoje: linha vertical pontilhada */}
        <line x1={xh} y1={Y(eixo.topo)} x2={xh} y2="480" stroke={C.mute} strokeWidth="2.5" strokeDasharray="3 6" />
        <text x={xh + 10} y={Y(eixo.topo) + 26} fill={C.texto} fontSize="26" fontWeight="700">hoje</text>
        {ptsReal.length > 1 && <path d={`${linha(ptsReal)} L${xh.toFixed(1)},480 L${X(0).toFixed(1)},480 Z`} fill="url(#vgar)" />}
        {ptsMeta.length > 1 && <path d={linha(ptsMeta)} fill="none" stroke="var(--vg-meta)" strokeWidth="5" strokeDasharray="14 9" strokeLinejoin="round" />}
        {ptsProj.length > 1 && <path d={linha(ptsProj)} fill="none" stroke={C.texto} strokeWidth="5.5" strokeDasharray="2 9" strokeLinecap="round" strokeLinejoin="round" />}
        {/* realizado: sobe nos dias com venda e fica reto nos dias sem venda e nos fins de semana */}
        {ptsReal.length > 1 && <path d={linha(ptsReal)} fill="none" stroke={C.real} strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />}
        <circle cx={xh} cy={yh} r="10" fill={C.real} stroke="var(--vg-quadro)" strokeWidth="3" />
        {rotulosFim.map((l) => <g key={l.nome}><text x={XF + 16} y={l.y - 6} fill={l.nome === "meta" ? "var(--vg-meta)" : C.mute} fontSize="25" fontWeight="600">{l.nome}</text><text x={XF + 16} y={l.y + 25} fill={l.cor} fontSize="29" fontWeight="800">{l.valor}</text></g>)}
        {/* datas de 7 em 7 dias, como no painel de referencia */}
        <g fill={C.mute} fontSize="26" textAnchor="middle">{dias.map((x, k) => (k % 7 === 0 ? <text key={x.iso} x={X(k)} y="520">{ddmm(x.iso)}</text> : null))}</g>
        {/* mouse em cima de um dia: linha do dia, pontos e o quadro com os valores daquele dia */}
        {foco !== null && dias[foco] && (() => {
          const k = foco, x = dias[k], xk = X(k);
          const acum = (i: number) => (i === hojeK ? fat.real : realAte(dias[i].du));
          const passado = k <= hojeK;
          const noDia = passado ? acum(k) - (k > 0 ? acum(k - 1) : 0) : null;
          const metaAte = fat.meta ? (fat.meta * x.du) / N : null;
          const proj = !passado && du < N ? fat.real + ritmoDia * Math.max(x.du - du, 0) : null;
          const semana = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(x.iso + "T12:00:00Z").getUTCDay()];
          const util = uteis.has(x.iso);
          const linhas: [string, string, string][] = [
            ...(passado ? [["Vendido no dia", moeda(noDia ?? 0), C.texto] as [string, string, string], ["Acumulado", moeda(acum(k)), C.real] as [string, string, string]] : []),
            ...(proj !== null ? [["Projeção", moeda(proj), C.texto] as [string, string, string]] : []),
            ...(metaAte !== null ? [["Meta até o dia", moeda(metaAte), "var(--vg-meta)"] as [string, string, string]] : []),
          ];
          const W = 400, H = 62 + linhas.length * 40, bx = xk + 20 + W > 1230 ? xk - 20 - W : xk + 20, by = 24;
          return (
            <g pointerEvents="none">
              <line x1={xk} y1={Y(eixo.topo)} x2={xk} y2="480" stroke={C.texto} strokeWidth="2" opacity=".5" />
              {passado && <circle cx={xk} cy={Y(acum(k))} r="9" fill={C.real} stroke="var(--vg-quadro)" strokeWidth="3" />}
              {metaAte !== null && <circle cx={xk} cy={Y(metaAte)} r="7" fill="var(--vg-meta)" stroke="var(--vg-quadro)" strokeWidth="3" />}
              <rect x={bx} y={by} width={W} height={H} rx="14" fill="var(--vg-quadro)" stroke="var(--vg-linha)" strokeWidth="2" />
              <text x={bx + 20} y={by + 40} fill={C.texto} fontSize="27" fontWeight="800">{semana}, {ddmm(x.iso)}{util ? "" : " · sem expediente"}</text>
              {linhas.map(([rot, val, cor], i) => <g key={rot}><text x={bx + 20} y={by + 84 + i * 40} fill={C.mute} fontSize="24">{rot}</text><text x={bx + W - 20} y={by + 84 + i * 40} fill={cor} fontSize="25" fontWeight="800" textAnchor="end">{val}</text></g>)}
            </g>
          );
        })()}
        {/* areas invisiveis por dia para o mouse */}
        <g onMouseLeave={() => setFoco(null)}>
          {dias.map((x, k) => <rect key={x.iso} x={X(k) - (XF - X0) / (D - 1) / 2} y={Y(eixo.topo)} width={(XF - X0) / (D - 1)} height={480 - Y(eixo.topo) + 50} fill="transparent" onMouseEnter={() => setFoco(k)} onClick={() => setFoco(k)} />)}
        </g>
      </svg>
    </div>
  );
}

// Ordem das listas dos modais: mais recente primeiro ou mais antigo primeiro (pela data/hora de cada linha, campo "em");
// a lista de vendas tem tambem "maior valor" (a ordem que vem do servidor)
type Ordem = "rec" | "ant" | "valor";
function ordenar<T extends { em?: string }>(l: T[], o: Ordem): T[] {
  if (o === "valor") return l;
  const s = [...l].sort((a, b) => (a.em ?? "").localeCompare(b.em ?? ""));
  return o === "ant" ? s : s.reverse();
}
const ROTULO_ORDEM: Record<Ordem, string> = { rec: "Mais recentes", ant: "Mais antigos", valor: "Maior valor" };
function SeletorOrdem({ o, trocar, opcoes = ["rec", "ant"] }: { o: Ordem; trocar: (o: Ordem) => void; opcoes?: Ordem[] }) {
  return (
    <div className="row" role="group" aria-label="Ordem da lista" style={{ gap: 6, flexShrink: 0 }}>
      <span className="lb nw" style={{ fontSize: 13, color: C.mute }}>Ordem</span>
      {opcoes.map((v) => <button key={v} type="button" aria-pressed={o === v} onClick={() => trocar(v)} className={`bt nw${o === v ? " bt-forte" : ""}`} style={{ fontSize: 15, padding: "6px 12px" }}>{ROTULO_ORDEM[v]}</button>)}
    </div>
  );
}
const NOME_PRODUTO: Record<string, string> = { plataforma: "Plataforma", imersao: "Imersão", incompany: "In-Company", workshop: "Workshop", outro: "Outro" };
// Lista das vendas de um produto, por cima da tela (fecha no X, clicando fora ou com Esc)
type ProdutoFat = NonNullable<VisaoGeralDados["fat"]["porProduto"]>[number];
const GRADE = "minmax(0,1fr) 260px 90px 200px";
function VendasDoProduto({ p, fechar }: { p: ProdutoFat; fechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [fechar]);
  const [ordem, setOrdem] = useState<Ordem>("valor");
  const nome = NOME_PRODUTO[p.produto] ?? p.produto, vendas = ordenar(p.vendas ?? [], ordem);
  return (
    // position fixed dentro da tela escalada: cobre a tela 1920x1080 inteira e escala junto
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={`Vendas de ${nome}`} onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 1100, maxHeight: 860, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">Vendas de {nome}</span>
            <span className="vl nw" style={{ fontSize: 52 }}>{moeda(p.valor)}</span>
            <span className="mu">{p.produto === "workshop" ? `${p.n} inscrito${p.n === 1 ? "" : "s"}${vendas.some((v) => v.cortesia) ? ` (${vendas.filter((v) => v.cortesia).length} cortesia${vendas.filter((v) => v.cortesia).length === 1 ? "" : "s"})` : ""}` : `${p.n} venda${p.n === 1 ? "" : "s"}`} no período</span>
          </div>
          <SeletorOrdem o={ordem} trocar={setOrdem} opcoes={["valor", "rec", "ant"]} />
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: GRADE, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Cliente</span><span>Vendedor</span><span>Data</span><span style={{ textAlign: "right" }}>Valor</span>
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
          {vendas.length ? vendas.map((v, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: GRADE, gap: "0 18px", alignItems: "center", background: "var(--vg-dentro)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span className="nw" style={{ fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{v.cliente}</span>
                {v.empresa && <span className="mu nw" style={{ fontSize: 16, overflow: "hidden", textOverflow: "ellipsis" }}>{v.empresa}</span>}
              </div>
              <span className="nw" style={{ fontSize: 20, color: v.vendedor ? C.texto : C.mute, overflow: "hidden", textOverflow: "ellipsis" }}>{v.vendedor ?? "—"}</span>
              <span className="mu nw" style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{v.data}</span>
              <span className="nw" style={{ fontSize: 24, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums", color: v.cortesia ? C.mute : undefined }}>{v.cortesia ? "Cortesia" : moeda(v.valor)}</span>
            </div>
          )) : <span className="mu">Sem vendas listadas.</span>}
        </div>
      </div>
    </div>
  );
}
function Faturamento({ d, q }: { d: VisaoGeralDados; q: QuadroCfg }) {
  const comGrafico = temItem(q, "grafico"), comPrecisa = temItem(q, "precisa"), comProjecao = temItem(q, "projecao") && d.periodo.mensal;
  const { fat, periodo } = d;
  const r = calcularRitmo(fat.real, fat.meta, periodo.diaUtil, periodo.diasUteisMes);
  const compacto = !!fat.porProduto?.length; // com a faixa de produtos, o resto encolhe para caber na mesma altura
  const caixa: CSSProperties = { display: "flex", flexDirection: "column", gap: compacto ? 0 : 4, background: "var(--vg-dentro)", borderRadius: 14, padding: compacto ? "8px 18px" : "12px 20px", minWidth: 0 };
  // destaque (11/12/2026, pedido da gestao): o quanto precisa vender por dia util fica em evidencia, em verde cheio
  const destaque: CSSProperties = { ...caixa, background: "linear-gradient(120deg,#1b9e88,#14806e)", padding: compacto ? "5px 20px 7px" : "8px 22px 10px", gap: 0 };
  const md = fat.metaDia ?? null; // periodo de um dia: meta do dia
  const faltaHoje = md ? Math.max(md.valor - fat.real, 0) : 0;
  const mh = fat.metaHoje ?? null; // Mes atual: precisa vender por dia util = a meta de hoje (mesma conta da meta do dia)
  const [aberto, setAberto] = useState<string | null>(null);
  const produtoAberto = fat.porProduto?.find((x) => x.produto === aberto) ?? null;
  return (
    <div className="cd" style={{ background: "linear-gradient(125deg,var(--vg-destaque) 0%,var(--vg-quadro) 62%)", borderColor: "var(--vg-borda-fat)", padding: "20px 34px 22px", overflow: "hidden", minHeight: 0, display: "grid", gridTemplateRows: "minmax(0,1fr)", gridTemplateColumns: comGrafico ? "minmax(0,1fr) minmax(0,1.2fr)" : "minmax(0,1fr)", gap: 28 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: fat.porProduto?.length ? 8 : 10, minWidth: 0, minHeight: 0 }}>
        <div className="row"><span className="lb nw" style={{ fontSize: 18 }}>{tituloDe(q)}</span><div style={{ flex: 1 }} />
          {r.selo && <Selo tom={r.selo.tom}>{r.selo.texto}</Selo>}</div>
        <span className="vl nw" style={{ fontSize: fat.porProduto?.length ? 72 : 108 }}>{moeda(fat.real)}</span>
        {fat.meta ? (
          <>
            <span className="nw" style={{ fontSize: 28, color: C.mute, fontWeight: 500 }}>{md ? "meta do dia " : "de "}<b style={{ color: C.texto }}>{moeda(fat.meta)}</b> · <b style={{ color: C.label, fontSize: 34 }}>{Math.round(r.pctMeta ?? 0)}%</b></span>
            <div style={{ position: "relative", paddingBottom: 26, marginTop: 4 }}>
              <div style={{ position: "relative", height: 34, background: C.trilho, borderRadius: 17 }}>
                <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.min(100, r.pctMeta ?? 0)}%`, borderRadius: 17, background: "linear-gradient(90deg,#1b9e88,#4cc5b0)" }} />
                {/* marca do ritmo: passa so um pouco da barra (antes subia ate encostar no "35%" de cima) */}
                {!md && <div style={{ position: "absolute", left: `${r.ritmoPct}%`, top: -8, bottom: -6, width: 4, background: C.texto, borderRadius: 2 }} />}
              </div>
              {!md && <span className="mu" style={{ position: "absolute", left: `calc(${r.ritmoPct}% - 70px)`, bottom: 0, width: 140, textAlign: "center", fontSize: 17 }}>ritmo {Math.round(r.ritmoPct)}%</span>}
            </div>
          </>
        ) : (
          <>
            <span className="mu nw" style={{ fontSize: 22 }}>{periodo.mensal ? "Meta do mês não cadastrada" : md ? <>Meta do mês <b style={{ color: TOM.ok.c }}>já batida</b>: {moeda(md.antes)} de {moeda(md.metaMes)}</> : "A meta de faturamento vale nos períodos \"Mês atual\" e \"Hoje\""}</span>
            {/* barra de progresso vazia: so enche quando ha meta do mes (Mes atual) */}
            <div style={{ paddingBottom: 26, marginTop: 4 }}>
              <div role="progressbar" aria-label="Progresso do faturamento contra a meta" aria-valuetext="sem meta cadastrada" style={{ height: 34, borderRadius: 17, border: "2px dashed var(--vg-tracejado)", background: C.trilho, display: "flex", alignItems: "center", justifyContent: "center" }}>
                <span className="mu nw" style={{ fontSize: 17 }}>{periodo.mensal || md ? "Cadastre a meta em Configurações → Apresentação (TV) para ver o progresso" : "Troque para \"Mês atual\" ou \"Hoje\" para ver o progresso da meta"}</span>
              </div>
            </div>
          </>
        )}
        {!!fat.porProduto?.length && (
          // uma linha so, cada produto numa coluna do mesmo tamanho (nome em cima, valor embaixo): cabe ate 5 produtos sem cortar
          <div style={{ display: "grid", gridTemplateColumns: `repeat(${fat.porProduto.length},minmax(0,1fr))`, gap: 8, flexShrink: 0 }} aria-label="Faturamento por produto">
            {fat.porProduto.map((x, i) => (
              // clicar no produto abre a lista das vendas dele (cliente, vendedor, data e valor)
              <button key={x.produto} type="button" className="pr" onClick={() => setAberto(x.produto)} aria-haspopup="dialog" title={`Ver as vendas de ${NOME_PRODUTO[x.produto] ?? x.produto}`}
                style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 0, minWidth: 0, borderRadius: 10, padding: "5px 10px", textAlign: "left",
                ...(i === 0 ? { background: "#1b9e88", color: "#fff" } : { background: "var(--vg-dentro)", color: C.texto }) }}>
                <span className="nw" style={{ fontSize: 14, fontWeight: 700, color: i === 0 ? "#e3f4f0" : C.mute, overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%" }}>{NOME_PRODUTO[x.produto] ?? x.produto}</span>
                <span className="nw" style={{ fontSize: fat.porProduto!.length > 4 ? 17 : 20, fontWeight: 800, lineHeight: 1.15, fontVariantNumeric: "tabular-nums" }}>{moeda(x.valor)}</span>
              </button>
            ))}
          </div>
        )}
        {produtoAberto && <VendasDoProduto p={produtoAberto} fechar={() => setAberto(null)} />}
        <div style={{ flex: 1 }} />
        <div style={{ display: "grid", gridTemplateColumns: fat.meta && comPrecisa && comProjecao ? "minmax(0,1.45fr) minmax(0,1fr)" : "1fr", gap: 14, alignItems: "stretch" }}>
          {fat.meta && comPrecisa && !md && (
            <div style={destaque}>
              <span className="lb nw" style={{ fontSize: compacto ? 16 : 18, color: "#e3f4f0" }}>Precisa vender por dia útil</span>
              <span className="vl nw" style={{ fontSize: compacto ? 40 : 50, lineHeight: 1.1, color: "#fff" }}>{mh ? (mh.valor > 0 ? moeda(mh.valor) : "meta batida") : r.precisaPorDia !== null ? moeda(r.precisaPorDia) : r.faltam === 0 ? "meta batida" : "—"}</span>
              <span className="nw" style={{ fontSize: 15, color: "#e3f4f0", overflow: "hidden", textOverflow: "ellipsis" }}>{mh ? (mh.valor > 0 ? `vendido hoje ${moeda(mh.vendidoHoje)} · ${mh.restam} dia${mh.restam === 1 ? " útil" : "s úteis"} contando hoje` : `${moeda(mh.antes)} de ${moeda(mh.metaMes)}`) : `média até hoje ${moeda(r.mediaAteHoje)}`}</span>
            </div>
          )}
          {md && md.valor > 0 && comPrecisa && (
            <div style={destaque}>
              <span className="lb nw" style={{ fontSize: compacto ? 16 : 18, color: "#e3f4f0" }}>{faltaHoje > 0 ? "Falta vender hoje" : "Meta do dia"}</span>
              <span className="vl nw" style={{ fontSize: compacto ? 40 : 50, lineHeight: 1.1, color: "#fff" }}>{faltaHoje > 0 ? moeda(faltaHoje) : "batida!"}</span>
              <span className="nw" style={{ fontSize: 15, color: "#e3f4f0", overflow: "hidden", textOverflow: "ellipsis" }}>meta do dia = falta no mês {moeda(md.metaMes - md.antes)} ÷ {md.restam} dia{md.restam === 1 ? "" : "s"} úte{md.restam === 1 ? "l" : "is"}</span>
            </div>
          )}
          {comProjecao && <div style={caixa}>
            <span className="lb nw" style={{ fontSize: 15, color: C.mute }}>Projeção do mês</span>
            <span className="vl nw" style={{ fontSize: compacto ? 32 : 40 }}>{moeda(r.projecao ?? 0)}</span>
            <span className="mu nw" style={{ fontSize: 17 }}>{r.projecaoPct !== null ? `${Math.round(r.projecaoPct)}% · faltam ${moeda(r.faltam ?? 0)}` : "no ritmo atual do mês"}</span>
          </div>}
        </div>
      </div>
      {comGrafico && <Grafico d={d} />}
    </div>
  );
}

// ---------------- por pessoa ----------------
// compacto: card do SDR com follow-ups (4 blocos no card): letras um pouco menores para nada passar da borda
// linha: cartao mais cheio (SDR com 3 metas e o grafico): numero, barra e selo na mesma linha, para o cartao nao passar da borda
function MetaBarra({ rotulo, extra, v, meta, ritmoPct, compacto = false, bloco = false, linha = false }: { rotulo: string; extra?: string; v: number; meta: number | null; ritmoPct: number; compacto?: boolean; bloco?: boolean; linha?: boolean }) {
  // extra: complemento pequeno ao lado do titulo (ex.: ligacoes "de 231 feitas")
  const titulo = <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: compacto ? 17 : 19 }}>{rotulo}{extra && <span style={{ fontWeight: 500, color: C.mute, fontSize: compacto ? 15 : 16 }}> · {extra}</span>}</span>;
  // sem meta, no modelo das conversas e inscricoes (quadros do SDR 2): titulo em cima e o numero grande embaixo
  if (meta == null && bloco) return (
    <div style={{ display: "flex", flexDirection: "column", gap: compacto ? 3 : 6 }}>
      {titulo}
      <span className="vl" style={{ fontSize: compacto ? 32 : 40 }}>{inteiro(v)}</span>
    </div>
  );
  // sem meta (ex.: ligacoes sem meta em Configuracoes): so o numero, na linha do titulo
  if (meta == null) return (
    <div className="row nw" style={{ alignItems: "baseline", gap: 8 }}>{titulo}<div style={{ flex: 1 }} /><span className="vl" style={{ fontSize: compacto ? 32 : 40 }}>{inteiro(v)}</span></div>
  );
  // meta 0 = ja passou da meta do mes, no periodo de um dia (meta do dia que compensa): conta como batida
  const pct = meta > 0 ? (v / meta) * 100 : 100;
  const dif = pct - ritmoPct, tom = tomPorDiferenca(dif);
  if (linha) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {titulo}
      <div className="row nw" style={{ alignItems: "center", gap: 10 }}>
        <span className="row nw" style={{ alignItems: "baseline", gap: 6, flexShrink: 0 }}><span className="vl" style={{ fontSize: 30 }}>{inteiro(v)}</span><span className="mu" style={{ fontSize: 18, fontWeight: 600 }}>/ {inteiro(meta)}</span></span>
        <div style={{ flex: 1, minWidth: 40 }}><Barra pct={pct} tom={tom} /></div>
        <Selo tom={tom} pequeno>{seloFalta(v, meta, ritmoPct)}</Selo>
      </div>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compacto ? 3 : 6 }}>
      {titulo}
      <div className="row nw" style={{ alignItems: "baseline", gap: 8 }}><span className="vl" style={{ fontSize: compacto ? 32 : 40 }}>{inteiro(v)}</span><span className="mu" style={{ fontSize: compacto ? 19 : 22, fontWeight: 600 }}>/ {inteiro(meta)}</span><div style={{ flex: 1 }} /><Selo tom={tom}>{seloFalta(v, meta, ritmoPct)}</Selo></div>
      <Barra pct={pct} tom={tom} />
    </div>
  );
}
// Taxa de inscricao do SDR 1 (11/12/2026, no lugar das conversas trocadas): inscricoes / pessoas diferentes atendidas no periodo.
// Meta em % (nao tem ritmo: e uma taxa). Selo em quantidade: quantas inscricoes faltam para a taxa chegar na meta com as mesmas pessoas
// linha: cartao mais cheio (SDR com o grafico dos follow-ups): numero, barra e selo na mesma linha, como no MetaBarra
function TaxaBarra({ t, compacto, largo, linha = false }: { t: NonNullable<Pessoa["taxa"]>; compacto: boolean; largo: boolean; linha?: boolean }) {
  const taxa = t.pessoas > 0 ? (t.inscricoes / t.pessoas) * 100 : 0;
  const fmt = (x: number) => `${x < 10 && Math.round(x) !== x ? (Math.round(x * 10) / 10).toString().replace(".", ",") : Math.round(x)}%`;
  // a conta aparece no titulo (pedido da gestao 11/12/2026): "31 inscrições ÷ 151 conversas" (conversas = pessoas diferentes,
  // cada uma conta uma vez no periodo); cartao estreito: corta com "..."
  const titulo = <span className="mu nw" title={`${inteiro(t.inscricoes)} inscrições no workshop ÷ ${inteiro(t.pessoas)} conversas (pessoas diferentes atendidas no período, cada uma conta uma vez) = ${fmt(taxa)}`}
    style={{ fontWeight: 600, color: C.texto, fontSize: compacto ? 17 : 19, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>Taxa de inscrição<span style={{ fontWeight: 500, color: C.mute, fontSize: compacto ? 15 : 16 }}> · {inteiro(t.inscricoes)}{largo && t.meta != null ? ` inscriç${t.inscricoes === 1 ? "ão" : "ões"}` : ""} ÷ {inteiro(t.pessoas)} conversa{t.pessoas === 1 ? "" : "s"}</span></span>;
  if (t.meta == null) return (
    <div className="row nw" style={{ alignItems: "baseline", gap: 8 }}>{titulo}<div style={{ flex: 1 }} /><span className="vl" style={{ fontSize: compacto ? 32 : 40 }}>{fmt(taxa)}</span></div>
  );
  // cor pela distancia da meta em pontos da taxa: na meta verde, ate 10 pts abaixo amarelo, mais que isso vermelho
  const pctMeta = (taxa / t.meta) * 100, tom = tomPorDiferenca(taxa - t.meta);
  const faltam = Math.max(1, Math.ceil((t.meta / 100) * t.pessoas - t.inscricoes - 1e-6));
  if (linha) return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      {titulo}
      <div className="row nw" style={{ alignItems: "center", gap: 10 }}>
        <span className="row nw" style={{ alignItems: "baseline", gap: 6, flexShrink: 0 }}><span className="vl" style={{ fontSize: 30 }}>{fmt(taxa)}</span><span className="mu" style={{ fontSize: 18, fontWeight: 600 }}>/ {fmt(t.meta)}</span></span>
        <div style={{ flex: 1, minWidth: 40 }}><Barra pct={pctMeta} tom={tom} /></div>
        <Selo tom={tom} pequeno>{taxa >= t.meta - 1e-9 ? "meta batida" : `faltam ${inteiro(faltam)} inscriç${faltam === 1 ? "ão" : "ões"}`}</Selo>
      </div>
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compacto ? 3 : 6 }}>
      {titulo}
      <div className="row nw" style={{ alignItems: "baseline", gap: 8 }}><span className="vl" style={{ fontSize: compacto ? 32 : 40 }}>{fmt(taxa)}</span><span className="mu" style={{ fontSize: compacto ? 19 : 22, fontWeight: 600 }}>/ {fmt(t.meta)}</span><div style={{ flex: 1 }} />
        <Selo tom={tom}>{taxa >= t.meta - 1e-9 ? "meta batida" : `faltam ${inteiro(faltam)} inscriç${faltam === 1 ? "ão" : "ões"}`}</Selo></div>
      <Barra pct={pctMeta} tom={tom} />
    </div>
  );
}
// conversao sempre em porcentagem (sem ninguem que veio ao workshop ainda: 0%)
const pct = (a: number, b: number) => `${b > 0 ? Math.round((a / b) * 100) : 0}%`;
// Conversao do workshop (time): vendas fechadas contra quem veio ao workshop, no periodo do filtro (desde 24/11: etapas "Venda fechada" e "Veio ao workshop" do CRM)
// Detalhe da conversao por produto (abre ao clicar no card; mesmo padrao da lista de vendas do produto):
// os MESMOS numeros do card (c.total e c.produtos), na ordem de produtos do calculo, contra o mesmo denominador
const GRADE_CONV = "minmax(0,1fr) 160px 180px";
function DetalheConversao({ c, fechar }: { c: NonNullable<VisaoGeralDados["conversao"]>; fechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [fechar]);
  const linha = (rotulo: string, n: number, forte = false) => (
    <div key={rotulo} style={{ display: "grid", gridTemplateColumns: GRADE_CONV, gap: "0 18px", alignItems: "center", background: forte ? "var(--vg-destaque)" : "var(--vg-dentro)", borderRadius: 12, padding: "14px 16px" }}>
      <span className="nw" style={{ fontSize: 22, fontWeight: forte ? 800 : 700 }}>{rotulo}</span>
      <span className="nw" style={{ fontSize: 24, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{inteiro(n)}</span>
      <span className="nw" style={{ fontSize: 24, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{pct(n, c.presentes)}</span>
    </div>
  );
  return (
    // position fixed dentro da tela escalada: cobre a tela 1920x1080 inteira e escala junto
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label="Conversão do workshop por produto" onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 900, maxHeight: 860, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">Conversão do workshop por produto</span>
            <span className="vl nw" style={{ fontSize: 52 }}>{pct(c.total, c.presentes)}</span>
            <span className="mu">{c.total} venda{c.total === 1 ? "" : "s"} fechada{c.total === 1 ? "" : "s"} / {c.presentes} que vieram ao workshop, no período (conta a partir de 24/11)</span>
          </div>
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: GRADE_CONV, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Produto</span><span style={{ textAlign: "right" }}>Vendas</span><span style={{ textAlign: "right" }}>Conversão</span>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {c.produtos.map((x) => linha(NOME_PRODUTO[x.produto] ?? x.produto, x.vendas))}
          {linha("Total", c.total, true)}
        </div>
        <span className="mu" style={{ fontSize: 16 }}>Cada produto vendido conta como uma venda: quem comprou 2 produtos soma 2 vendas.</span>
      </div>
    </div>
  );
}
function Conversao({ c, selo = false }: { c: VisaoGeralDados["conversao"]; selo?: boolean }) {
  const [aberto, setAberto] = useState(false);
  // selo: versao discreta no canto superior direito do cartao do closer (ao lado do nome)
  if (selo) return (
    <>
      <SeloCanto rotulo="Conversão workshop" valor={c ? pct(c.total, c.presentes) : "—"} clica={!!c} abrir={() => setAberto(true)} dica="Ver a conversão por produto" />
      {aberto && c && <DetalheConversao c={c} fechar={() => setAberto(false)} />}
    </>
  );
  return (
    <>
    {/* clicar no card abre o detalhe por produto (mesmo botao "pr" da faixa de produtos do faturamento) */}
    <button type="button" className="pr" onClick={() => c && setAberto(true)} disabled={!c} aria-haspopup="dialog" title={c ? "Ver a conversão por produto" : undefined}
      style={{ background: "var(--vg-dentro)", borderRadius: 12, padding: "8px 14px", display: "flex", flexDirection: "column", gap: 2, minWidth: 0, width: "100%", height: "100%", textAlign: "left", color: "inherit", cursor: c ? "pointer" : "default" }} aria-label="Conversão do workshop">
      <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
        <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: 17 }}>Conversão do workshop</span><div style={{ flex: 1 }} />
        <span className="vl nw" style={{ fontSize: 34 }}>{c ? pct(c.total, c.presentes) : "—"}</span>
      </div>
      {/* o detalhe (vendas / quem veio, por produto) fica so no modal */}
    </button>
    {aberto && c && <DetalheConversao c={c} fechar={() => setAberto(false)} />}
    </>
  );
}
// Follow-ups atrasados: o quadro do cartao; clicar abre quem sao e a data da ultima mensagem (mesmo padrao das outras listas)
type Fups = NonNullable<Pessoa["followups"]>;
const GRADE_FUP = "minmax(0,1fr) 200px 120px";
function ListaFollowups({ f, nome, fechar }: { f: Fups; nome: string; fechar: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [fechar]);
  const [ordem, setOrdem] = useState<Ordem>("ant");
  const lista = ordenar(f.lista ?? [], ordem);
  return (
    // position fixed dentro da tela escalada: cobre a tela 1920x1080 inteira e escala junto
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={`Follow-ups atrasados de ${nome}`} onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 1000, maxHeight: 860, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">Follow-ups atrasados · {nome}</span>
            <span className="vl nw" style={{ fontSize: 52, color: f.qtd > 0 ? TOM.bad.c : TOM.ok.c }}>{inteiro(f.qtd)}</span>
            <span className="mu">clientes há {f.dias} dias ou mais sem mensagem do time</span>
          </div>
          <SeletorOrdem o={ordem} trocar={setOrdem} />
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: GRADE_FUP, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Cliente</span><span>Última mensagem</span><span style={{ textAlign: "right" }}>Parado</span>
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
          {lista.map((l, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: GRADE_FUP, gap: "0 18px", alignItems: "center", background: "var(--vg-dentro)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
                <span className="nw" style={{ fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{l.nome}</span>
                {l.semResposta && <span className="nw" style={{ fontSize: 15, fontWeight: 700, color: TOM.bad.c }}>cliente escreveu e nunca teve resposta</span>}
              </div>
              <span className="nw" style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{l.quando}</span>
              <span className="nw" style={{ fontSize: 24, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{l.dias} dias</span>
            </div>
          ))}
          {f.qtd > lista.length && <span className="mu">{lista.length ? `...e mais ${f.qtd - lista.length} no sistema.` : "A lista aparece no próximo cálculo dos follow-ups (a cada 10 min ou ao clicar em Atualizar)."}</span>}
        </div>
      </div>
    </div>
  );
}
// quadro pequeno (follow-ups, leads sem retorno). estreito (lado a lado): titulo em cima e numero embaixo, para o titulo
// nunca passar por cima do numero; largo: titulo e explicacao a esquerda, numero a direita
function QuadroNumero({ titulo, sub, subCurto, qtd, tom, clica, abrir, compacto, estreito }: { titulo: string; sub: string; subCurto: string; qtd: number; tom: { c: string }; clica: boolean; abrir: () => void; compacto: boolean; estreito: boolean }) {
  const base = { background: "var(--vg-dentro)", borderRadius: 12, minWidth: 0, width: "100%", height: "100%", textAlign: "left" as const, color: "inherit", cursor: clica ? "pointer" : "default" };
  if (estreito) return (
    <button type="button" className="pr" onClick={() => clica && abrir()} disabled={!clica} aria-haspopup="dialog" title={clica ? "Ver quem são" : undefined} aria-label={titulo}
      style={{ ...base, padding: compacto ? "6px 12px" : "8px 12px", display: "flex", flexDirection: "column", gap: 0 }}>
      <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: 16, overflow: "hidden", textOverflow: "ellipsis" }}>{titulo}</span>
      <div className="row nw" style={{ alignItems: "baseline", gap: 8, minWidth: 0 }}>
        <span className="vl" style={{ fontSize: compacto ? 30 : 34, color: tom.c }}>{inteiro(qtd)}</span>
        <span className="mu nw" style={{ fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{subCurto}</span>
      </div>
    </button>
  );
  return (
    <button type="button" className="pr row" onClick={() => clica && abrir()} disabled={!clica} aria-haspopup="dialog" title={clica ? "Ver quem são" : undefined} aria-label={titulo}
      style={{ ...base, padding: compacto ? "7px 16px" : "10px 16px", gap: 12 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: compacto ? 0 : 2, minWidth: 0, flex: 1 }}>
        <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: 17 }}>{titulo}</span>
        <span className="mu nw" style={{ fontSize: compacto ? 14 : 15, overflow: "hidden", textOverflow: "ellipsis" }}>{sub}</span>
      </div>
      <span className="vl nw" style={{ fontSize: compacto ? 34 : 40, color: tom.c }}>{inteiro(qtd)}</span>
    </button>
  );
}
// com meta (maximo por pessoa, Configuracoes): verde ate a meta, vermelho acima. Sem meta: qualquer atrasado e vermelho
const acimaDaMeta = (qtd: number, meta: number | null | undefined) => (meta != null ? qtd > meta : qtd > 0);
function QuadroFollowups({ f, nome, compacto = false, estreito = false }: { f: Fups; nome: string; compacto?: boolean; estreito?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const tom = acimaDaMeta(f.qtd, f.meta) ? TOM.bad : TOM.ok, clica = f.qtd > 0;
  const meta = f.meta != null ? `meta: até ${inteiro(f.meta)}` : "";
  return (
    <>
      <QuadroNumero titulo="Follow-ups atrasados" qtd={f.qtd} tom={tom} clica={clica} abrir={() => setAberto(true)} compacto={compacto} estreito={estreito}
        sub={[meta, f.qtd > 0 ? `${f.dias}+ dias sem mensagem${f.maisAntigo != null ? ` · mais antigo ${f.maisAntigo} dias` : ""}` : "nenhum cliente esperando"].filter(Boolean).join(" · ")}
        subCurto={meta || (f.qtd > 0 ? `${f.dias}+ dias sem msg` : "ninguém esperando")} />
      {aberto && <ListaFollowups f={f} nome={nome} fechar={() => setAberto(false)} />}
    </>
  );
}
// Follow-ups atrasados com o grafico dos ultimos 14 dias (pedido da gestao, 11/12/2026: o foco do time), num quadro so da
// largura do cartao: titulo em cima; numero e meta a esquerda, grafico a direita (cartao estreito, 4+ pessoas: grafico embaixo).
// Clicar abre a lista, como antes.
// alto: altura do grafico (o cartao do SDR e mais cheio; no do closer sobra espaco)
function QuadroFollowupsGrafico({ f, nome, largo, alto }: { f: Fups; nome: string; largo: boolean; alto: number }) {
  const [aberto, setAberto] = useState(false);
  const ruim = acimaDaMeta(f.qtd, f.meta), clica = f.qtd > 0;
  const primeiro = (f.serie ?? []).findIndex((s) => s.qtd != null), n = (f.serie ?? []).length;
  return (
    <>
      <button type="button" className="pr" onClick={() => clica && setAberto(true)} disabled={!clica} aria-haspopup="dialog" title={clica ? "Ver quem são" : undefined} aria-label="Follow-ups atrasados"
        style={{ background: "var(--vg-dentro)", borderRadius: 12, width: "100%", textAlign: "left", color: "inherit", cursor: clica ? "pointer" : "default", padding: "6px 14px", display: "flex", flexDirection: "column", gap: 2 }}>
        <div className="row nw" style={{ gap: 8, alignItems: "baseline" }}>
          <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: 17 }}>Follow-ups atrasados</span>
          <div style={{ flex: 1 }} />
          {/* texto curto e que encolhe: o "meta 10" ao lado passava da borda direita do quadro */}
          <span className="mu nw" style={{ fontSize: 13, overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{primeiro === n - 1 ? "desde hoje" : primeiro > 0 ? `desde ${f.serie![primeiro].data}` : "últimos 14 dias"}</span>
          {f.meta != null && <span className="nw" style={{ fontSize: 13, fontWeight: 700, color: TOM.ok.c, flexShrink: 0 }}>- - meta {inteiro(f.meta)}</span>}
        </div>
        <div style={{ display: "flex", flexDirection: largo ? "row" : "column", gap: largo ? 14 : 4, alignItems: largo ? "center" : "stretch", minWidth: 0 }}>
          <div className="row nw" style={{ alignItems: "baseline", gap: 8, flexShrink: 0 }}>
            <span className="vl" style={{ fontSize: 36, color: ruim ? TOM.bad.c : TOM.ok.c }}>{inteiro(f.qtd)}</span>
            <span className="mu nw" style={{ fontSize: 14, lineHeight: 1.15 }}>{f.meta != null ? <>meta<br />até {inteiro(f.meta)}</> : `${f.dias}+ dias`}</span>
          </div>
          <div style={{ flex: 1, minWidth: 0, height: alto }}><GraficoFollowups f={f} /></div>
        </div>
      </button>
      {aberto && <ListaFollowups f={f} nome={nome} fechar={() => setAberto(false)} />}
    </>
  );
}
// So o grafico: um ponto por dia dos ultimos 14 dias (o ultimo calculo do dia; hoje = o numero de agora) e a linha tracejada da
// meta. Ponto verde dentro da meta, vermelho acima. O historico comeca a ser gravado em 11/12/2026: dia sem calculo fica sem ponto
// (a linha so liga dias seguidos)
function GraficoFollowups({ f }: { f: Fups }) {
  const serie = f.serie ?? [];
  const vals = serie.map((s) => s.qtd).filter((x): x is number => x != null);
  const topo = Math.max(1, f.meta ?? 0, ...vals) * 1.15;
  const W = 100, H = 100, n = serie.length;
  const x = (i: number) => (n > 1 ? (i / (n - 1)) * W : W / 2), y = (v: number) => H - (v / topo) * H;
  // trechos de dias seguidos com dado
  const trechos: string[] = [];
  let atual = "";
  serie.forEach((s, i) => {
    if (s.qtd == null) { if (atual) trechos.push(atual); atual = ""; return; }
    atual += `${atual ? "L" : "M"}${x(i).toFixed(2)} ${y(s.qtd).toFixed(2)}`;
  });
  if (atual) trechos.push(atual);
  const traco = { vectorEffect: "non-scaling-stroke" as const, fill: "none" };
  return (
    // margem por dentro (11/12/2026): o ponto do ultimo dia ficava colado na borda direita e encostando na legenda de cima
    <div style={{ position: "relative", width: "100%", height: "100%", padding: "7px 8px 3px", boxSizing: "border-box" }}>
        <svg viewBox={`0 -6 ${W} ${H + 12}`} preserveAspectRatio="none" width="100%" height="100%" role="img"
          aria-label={`Follow-ups atrasados nos últimos 14 dias: ${serie.map((s) => `${s.data} ${s.qtd ?? "sem dado"}`).join(", ")}`} style={{ display: "block", overflow: "visible" }}>
          <line x1={0} x2={W} y1={H} y2={H} stroke="var(--vg-grade)" strokeWidth={1} {...traco} />
          {f.meta != null && <line x1={0} x2={W} y1={y(f.meta)} y2={y(f.meta)} stroke={TOM.ok.barra} strokeWidth={2} strokeDasharray="6 5" {...traco} />}
          {trechos.map((d, i) => <path key={i} d={d} stroke={C.real} strokeWidth={3} strokeLinejoin="round" {...traco} />)}
          {/* pontos: caminho de tamanho zero com ponta redonda (fica redondo mesmo com o SVG esticado) */}
          {serie.map((s, i) => s.qtd == null ? null : <path key={`p${i}`} d={`M${x(i)} ${y(s.qtd)}l0 0`} stroke={acimaDaMeta(s.qtd, f.meta) ? TOM.bad.barra : TOM.ok.barra} strokeWidth={i === n - 1 ? 11 : 8} strokeLinecap="round" {...traco} />)}
        </svg>
    </div>
  );
}
// Quadro de meta do cartao (inscricoes do SDR, reunioes do closer) que abre a lista de quem entrou na conta (mesmo padrao dos outros modais)
type LinhaLista = { cliente: string; data: string; detalhe?: string; em?: string };
type ModalMeta = { titulo: string; sub: string; colDetalhe?: string; linhas: LinhaLista[] };
function ListaMeta({ v, meta, modal, fechar }: { v: number; meta: number | null; modal: ModalMeta; fechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [fechar]);
  const [ordem, setOrdem] = useState<Ordem>("rec");
  const linhas = ordenar(modal.linhas, ordem);
  const grade = modal.colDetalhe ? "minmax(0,1fr) 150px 400px" : "minmax(0,1fr) 200px";
  return (
    // position fixed dentro da tela escalada: cobre a tela 1920x1080 inteira e escala junto
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={modal.titulo} onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 1000, maxHeight: 900, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">{modal.titulo}</span>
            <div className="row nw" style={{ alignItems: "baseline", gap: 10 }}><span className="vl" style={{ fontSize: 52 }}>{inteiro(v)}</span>{meta != null && <span className="mu" style={{ fontSize: 24, fontWeight: 600 }}>/ {inteiro(meta)} da meta</span>}</div>
            <span className="mu">{modal.sub}</span>
          </div>
          <SeletorOrdem o={ordem} trocar={setOrdem} />
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: grade, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Cliente</span><span>Dia</span>{modal.colDetalhe && <span>{modal.colDetalhe}</span>}
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
          {linhas.map((l, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: grade, gap: "0 18px", alignItems: "center", background: "var(--vg-dentro)", borderRadius: 12, padding: "12px 16px" }}>
              <span className="nw" style={{ fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{l.cliente}</span>
              <span className="nw" style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{l.data}</span>
              {modal.colDetalhe && <span className="mu nw" title={l.detalhe} style={{ fontSize: 18, overflow: "hidden", textOverflow: "ellipsis" }}>{l.detalhe ?? ""}</span>}
            </div>
          ))}
          {!modal.linhas.length && <span className="mu">Nenhum no período.</span>}
        </div>
      </div>
    </div>
  );
}
function QuadroMeta({ rotulo, v, meta, ritmoPct, compacto, modal, bloco = false, linha = false }: { rotulo: string; v: number; meta: number | null; ritmoPct: number; compacto: boolean; modal: ModalMeta | null; bloco?: boolean; linha?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const barra = <MetaBarra rotulo={rotulo} v={v} meta={meta} ritmoPct={ritmoPct} compacto={compacto} bloco={bloco} linha={linha} />;
  if (!modal) return barra; // sem a lista (erro ao ler): so o numero
  return (
    <>
      <button type="button" className="pr" onClick={() => setAberto(true)} aria-haspopup="dialog" title="Ver quem são"
        style={{ background: "none", border: 0, padding: 0, margin: 0, width: "100%", textAlign: "left", color: "inherit", cursor: "pointer", font: "inherit" }}>{barra}</button>
      {aberto && <ListaMeta v={v} meta={meta} modal={modal} fechar={() => setAberto(false)} />}
    </>
  );
}
// dois quadros na mesma linha (cartao largo) ou um embaixo do outro; so um: ocupa a linha toda
function LadoALado({ largo, a, b }: { largo: boolean; a: ReactNode; b: ReactNode }) {
  if (a && b && largo) return <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 10, alignItems: "stretch" }}>{a}{b}</div>;
  return <>{a}{b}</>;
}
// Leads sem retorno do SDR (mesma conta do quadro do time): clicar abre a lista, igual ao modal do quadro do time
// cabecalho: versao pequena no canto do cartao do SDR, ao lado do nome (11/12/2026: o espaco embaixo ficou para o grafico dos follow-ups)
function QuadroSemRetorno({ s, nome, compacto = false, estreito = false, cabecalho = false }: { s: NonNullable<Pessoa["semRetorno"]>; nome: string; compacto?: boolean; estreito?: boolean; cabecalho?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const tom = s.qtd > 0 ? TOM.bad : TOM.ok, clica = s.qtd > 0;
  const k: Kpi = { valor: String(s.qtd), sub: "", tom: s.qtd > 0 ? "bad" : "ok", lista: s.lista };
  return (
    <>
      {cabecalho
        ? <SeloCanto rotulo="Leads sem retorno" valor={inteiro(s.qtd)} cor={tom.c} clica={clica} abrir={() => setAberto(true)} dica="Ver quem são" />
        : <QuadroNumero titulo="Leads sem retorno" qtd={s.qtd} tom={tom} clica={clica} abrir={() => setAberto(true)} compacto={compacto} estreito={estreito}
            sub={s.qtd > 0 ? "mais de 15 min sem resposta" : "ninguém esperando"} subCurto={s.qtd > 0 ? "esperando 15+ min" : "ninguém esperando"} />}
      {aberto && <ListaSemRetorno titulo={`Leads sem retorno · ${nome}`} k={k} fechar={() => setAberto(false)} />}
    </>
  );
}
function Cartao({ p, ritmoPct, q, conv, largo }: { p: Pessoa; ritmoPct: number; q: QuadroCfg; conv: VisaoGeralDados["conversao"]; largo: boolean }) {
  const fup = !!p.followups && temItem(q, "followup");
  const reun = p.tipo === "closer" && !!p.reunioes && temItem(q, "reunioes");
  // 4 blocos (SDR: conversas, inscricoes, follow-ups e vendas; closer: reunioes, conversao, follow-ups e vendas): tudo um pouco mais junto
  // SDR 2: presenca, agendadas e realizadas no lugar de conversas e inscricoes (e sem vendas pagas)
  const compacto = (p.tipo === "sdr" && fup && (!!p.sdr2 || (temItem(q, "conversas") && temItem(q, "marcacoes")))) || (reun && fup && temItem(q, "funil"));
  const sem = !!p.semRetorno && temItem(q, "semretorno_sdr");
  // grafico dos follow-ups (11/12/2026); sem historico no banco ainda (tabela nao criada): o quadro antigo, so com o numero
  const graf = fup && !!p.followups!.serie && temItem(q, "followup_grafico");
  // SDR com o grafico: leads sem retorno sobe para o cabecalho e os blocos ficam mais juntos (cabe na TV 1920x1080)
  const apertado = p.tipo === "sdr" && graf && sem;
  // vendas pagas so no cartao do closer: o do SDR (Daniel) nao mostra mais (pedido da gestao, 11/12/2026)
  // quantidade de vendas na linha do titulo so quando o quadro de vendas e largo; lado a lado com "Leads sem retorno" ele fica
  // estreito e a quantidade desce para baixo do valor (antes passava da borda)
  const nEmCima = compacto && !(graf && largo && sem);
  // selo no canto do cabecalho (leads sem retorno do SDR ou conversao do closer): nome um pouco menor para nao cortar
  const comSelo = apertado || (p.tipo === "closer" && temItem(q, "funil"));
  const longo = comSelo && p.nome.length > 13; // nome que nao cabe numa linha ao lado do selo (ex.: "Wyllyanne ...")
  const vendas = temItem(q, "vendas") && p.tipo === "closer" ? (
    <div style={{ background: "var(--vg-destaque)", borderRadius: 12, padding: compacto ? "8px 16px" : "10px 16px", display: "flex", flexDirection: "column", gap: compacto ? 2 : 4, height: "100%", minWidth: 0 }}>
      {/* compacto: a quantidade sobe para a linha do titulo (uma linha a menos) */}
      <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
        <span className="mu nw" style={{ fontWeight: 600, color: C.texto, fontSize: compacto ? 17 : 19 }}>Vendas pagas</span>
        {nEmCima && <><div style={{ flex: 1 }} /><span className="mu nw" style={{ fontSize: 15 }}>{p.vendasN} venda{p.vendasN === 1 ? "" : "s"}</span></>}
      </div>
      <span className="vl nw" title={moeda(p.vendasValor)} style={{ fontSize: !nEmCima && compacto ? 26 : compacto ? 30 : 32, fontVariantNumeric: "tabular-nums", overflow: "hidden", textOverflow: "ellipsis" }}>{moeda(p.vendasValor)}</span>
      {!nEmCima && <span className="mu nw" style={{ fontSize: compacto ? 15 : 17 }}>{p.vendasN} venda{p.vendasN === 1 ? "" : "s"}</span>}
    </div>
  ) : null;
  return (
    <div style={{ background: "var(--vg-caixa)", border: `1px solid ${C.linha}`, borderRadius: 16, padding: compacto ? "12px 20px" : "14px 20px", display: "flex", flexDirection: "column", justifyContent: "flex-start", gap: compacto ? (apertado ? 6 : 9) : 12, minWidth: 0, minHeight: 0 }}>
      <div className="row" style={{ gap: 12 }}>
        {p.foto ? <img src={p.foto} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} /> : <span style={{ width: 48, height: 48, borderRadius: "50%", background: "var(--vg-avatar)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 18, color: C.texto }}>{p.sigla}</span>}
        <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>{longo
          // nome comprido ao lado do selo: quebra em ate 2 linhas (nome em cima, sobrenome embaixo) em vez de cortar com "..."
          ? <span className="vl" title={p.nome} style={{ fontSize: 22, lineHeight: 1.05, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>{p.nome}</span>
          : <span className="vl nw" title={p.nome} style={{ fontSize: comSelo ? 24 : 28, overflow: "hidden", textOverflow: "ellipsis" }}>{p.nome}</span>}<span className="lb nw" style={{ fontSize: 13, color: C.mute }}>{p.tipo === "sdr" ? "SDR" : "Closer"}</span></div>
        {p.tipo === "closer" && temItem(q, "funil") && <><div style={{ flex: 1 }} /><Conversao c={conv} selo /></>}
        {p.tipo === "sdr" && graf && sem && <><div style={{ flex: 1 }} /><QuadroSemRetorno s={p.semRetorno!} nome={p.nome} cabecalho /></>}
      </div>
      {/* taxa de inscricao no lugar das conversas trocadas (pedido da gestao, 11/12/2026); sem a conta das pessoas (erro): as conversas */}
      {p.taxa && !p.sdr2 && temItem(q, "conversas") && <TaxaBarra t={p.taxa} compacto={compacto} largo={largo} linha={apertado} />}
      {!p.taxa && p.conversas && !p.sdr2 && temItem(q, "conversas") && <MetaBarra rotulo="Conversas trocadas" v={p.conversas.v} meta={p.conversas.meta} ritmoPct={ritmoPct} compacto={compacto} linha={apertado} />}
      {p.marcacoes && !p.sdr2 && temItem(q, "marcacoes") && <QuadroMeta rotulo="Inscrições no workshop" v={p.marcacoes.v} meta={p.marcacoes.meta} ritmoPct={ritmoPct} compacto={compacto} linha={apertado}
        modal={p.marcacoes.lista ? { titulo: `Inscrições no workshop · ${p.nome}`, sub: "no período · até 24/11 pela conversa (IA) · desde 25/11 pela etapa “Inscrito no workshop” do CRM", colDetalhe: "De onde veio",
          linhas: p.marcacoes.lista.map((l) => ({ cliente: l.cliente, data: l.data, detalhe: l.origem === "crm" ? `CRM${l.cortesia ? " · cortesia" : ""}${l.movidoPor ? ` · por ${l.movidoPor}` : ""}` : "Conversa", em: l.em })) } : null} />}
      {/* ligacoes atendidas do SDR 1 (pedido da gestao, 11/12/2026); o closer (Walter) nao mostra mais as reunioes agendadas */}
      {p.ligacoes && !p.sdr2 && temItem(q, "ligacoes_sdr") && <MetaBarra rotulo="Ligações atendidas" extra={`de ${inteiro(p.ligacoes.total)} feitas`} v={p.ligacoes.v} meta={p.ligacoes.meta} ritmoPct={ritmoPct} compacto={compacto} linha={apertado} />}
      {reun && <QuadroMeta rotulo="Reuniões realizadas" v={p.reunioes!.v} meta={p.reunioes!.meta} ritmoPct={ritmoPct} compacto={compacto} linha={graf}
        modal={p.reunioes!.lista ? { titulo: `Reuniões realizadas · ${p.nome}`, sub: "reuniões do período pela “Data do diagnóstico” do CRM (sem ela, o dia em que o cartão foi movido): “Diagnóstico realizado” no Vendas 2 ou no Workshop, ou cartão que pulou para “Proposta enviada”, “Em negociação” ou “Ganho”, cada pessoa uma vez", linhas: p.reunioes!.lista } : null} />}
      {/* SDR 2: presenca no workshop e reunioes (etapas do funil Workshop), so o numero; clicar abre os cartoes */}
      {p.sdr2 && ([["Presença no workshop", "Veio ao workshop", p.sdr2.presenca], ["Reuniões agendadas", "Diagnóstico agendado", p.sdr2.agendadas], ["Reuniões realizadas", "Diagnóstico realizado", p.sdr2.realizadas]] as const).map(([rotulo, etapa, x]) =>
        <QuadroMeta key={rotulo} rotulo={rotulo} v={x.v} meta={x.meta} ritmoPct={ritmoPct} compacto={compacto} bloco={!graf} linha={graf}
          modal={{ titulo: `${rotulo} · ${p.nome}`, sub: rotulo === "Reuniões realizadas"
            ? "cartões em “Diagnóstico realizado” do funil Workshop, no dia da “Data do diagnóstico” do CRM (sem ela, o dia em que o cartão foi movido)"
            : `cartões que entraram na etapa “${etapa}” do CRM no período`, linhas: x.lista }} />)}
      {graf ? <>
        {/* com o grafico (11/12/2026): follow-ups com o grafico na largura toda; leads sem retorno no cabecalho (SDR) ou ao
            lado das vendas pagas, no fundo (closer) */}
        {/* encaixe (11/12/2026): o quadro dos follow-ups fica no pe de todos os cartoes, com a mesma altura, formando uma linha
            de um cartao ao outro; no closer, leads sem retorno e vendas pagas ficam logo acima dele */}
        <div style={{ marginTop: "auto", display: "flex", flexDirection: "column", gap: compacto ? 9 : 12 }}>
          {p.tipo === "closer" && <LadoALado largo={largo} a={sem ? <QuadroSemRetorno s={p.semRetorno!} nome={p.nome} compacto={compacto} estreito={largo && !!vendas} /> : null} b={vendas} />}
          <QuadroFollowupsGrafico f={p.followups!} nome={p.nome} largo={largo} alto={42} />
        </div>
      </> : <>
        {/* lado a lado so com cartao largo (ate 3 pessoas); com 4+ nao cabe e fica um embaixo do outro
            SDR e closer: follow-ups | leads sem retorno (a conversao do workshop do closer fica no canto, ao lado do nome) */}
        <LadoALado largo={largo}
          a={fup ? <QuadroFollowups f={p.followups!} nome={p.nome} compacto={compacto} estreito={largo && sem} /> : null}
          b={sem ? <QuadroSemRetorno s={p.semRetorno!} nome={p.nome} compacto={compacto} estreito={largo && fup} /> : null} />
        {vendas && <div style={{ marginTop: "auto" }}>{vendas}</div>}
      </>}
    </div>
  );
}
// texto ao lado do periodo: "01 a 31/12 · dia util 9 de 22" (Mes atual) ou "11/12 · 1 dia util"
function detalheDe(pe: VisaoGeralDados["periodo"]): string {
  return pe.mensal ? `${pe.intervalo} · dia útil ${pe.diaUtil} de ${pe.diasUteisMes}` : `${pe.intervalo} · ${pe.diaUtil} dia${pe.diaUtil === 1 ? "" : "s"} útil${pe.diaUtil === 1 ? "" : "eis"}`;
}
function PorPessoa({ d, q }: { d: VisaoGeralDados; q: QuadroCfg }) {
  const per = d.pessoasPeriodo ?? d.periodo; // periodo proprio do bloco, ou o de cima
  const ritmoPct = (Math.max(per.diaUtil, 1) / per.diasUteisMes) * 100;
  return (
    <div className="cd" style={{ padding: "16px 24px 20px", display: "flex", flexDirection: "column", gap: 8 }}>
      <div className="row" style={{ gap: 16, minHeight: 30 }}><span className="lb nw" style={{ fontSize: 18 }}>{tituloDe(q)}</span><span className="mu nw">{!per.mensal && per.de === per.ate ? "real / meta do dia (compensa o que faltou ou sobrou no mês)" : "real / meta do período"}</span>
        <div style={{ flex: 1 }} />
        {!d.demo && <PeriodoSeletor chave="p" compacto seguir={!d.pessoasPeriodo} p={per.p} de={per.de} ate={per.ate} detalhe={detalheDe(per)} />}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(${Math.max(d.pessoas.length, 1)},minmax(0,1fr))`, gridTemplateRows: "minmax(0,1fr)", columnGap: 14, flex: 1, minHeight: 0 }}>
        {d.pessoas.map((p) => <Cartao key={p.id} p={p} ritmoPct={ritmoPct} q={q} conv={d.conversao ?? null} largo={d.pessoas.length <= 3} />)}
        {!d.pessoas.length && <span className="mu" style={{ gridColumn: "1 / -1" }}>Nenhum vendedor com WhatsApp cadastrado em Usuários.</span>}
      </div>
    </div>
  );
}

// ---------------- quadros pequenos ----------------
// Leads sem retorno: clicar no quadro abre quem sao (mesmo padrao do detalhe da conversao do workshop)
const GRADE_SEM = "minmax(0,1fr) 220px 170px 150px";
function ListaSemRetorno({ titulo, k, fechar }: { titulo: string; k: Kpi; fechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [fechar]);
  const [ordem, setOrdem] = useState<Ordem>("ant");
  const lista: LeadSemRetorno[] = ordenar(k.lista ?? [], ordem);
  return (
    // position fixed dentro da tela escalada: cobre a tela 1920x1080 inteira e escala junto
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 1300, maxHeight: 900, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">{titulo}</span>
            <span className="vl nw" style={{ fontSize: 52, color: lista.length ? TOM.bad.c : TOM.ok.c }}>{k.valor ?? "—"}</span>
            <span className="mu">o lead escreveu e ficou mais de 15 min sem resposta, no período</span>
          </div>
          <SeletorOrdem o={ordem} trocar={setOrdem} />
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: GRADE_SEM, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Cliente e última mensagem</span><span>Vendedor</span><span>Escreveu em</span><span style={{ textAlign: "right" }}>Esperando</span>
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
          {lista.map((l, i) => (
            <div key={i} style={{ display: "grid", gridTemplateColumns: GRADE_SEM, gap: "0 18px", alignItems: "center", background: "var(--vg-dentro)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span className="nw" style={{ fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{l.cliente}</span>
                {l.texto && <span className="mu nw" style={{ fontSize: 16, overflow: "hidden", textOverflow: "ellipsis" }}>“{l.texto}”</span>}
              </div>
              <span className="nw" style={{ fontSize: 20, overflow: "hidden", textOverflow: "ellipsis" }}>{l.vendedor ?? "—"}</span>
              <span className="nw" style={{ fontSize: 20, fontVariantNumeric: "tabular-nums" }}>{l.quando}</span>
              <span className="nw" style={{ fontSize: 22, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums", color: TOM.bad.c }}>{l.espera}</span>
            </div>
          ))}
          {lista.length > 0 && (Number(k.valor) > lista.length || k.valor === "500+") && <span className="mu">Mostrando as {lista.length} esperas mais longas.</span>}
        </div>
      </div>
    </div>
  );
}
// Funil da Conversao total: cada etapa com barra proporcional ao topo, quanto passou da etapa anterior e quanto e do topo
const GRADE_FUNIL = "minmax(0,1fr) 110px 150px 150px";
function DetalheFunil({ titulo, k, fechar }: { titulo: string; k: Kpi; fechar: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [fechar]);
  const etapas = k.funil ?? [];
  const taxa = (a: number | null, b: number | null) => (a == null || !b ? "—" : `${Math.round((a / b) * 100)}%`);
  return (
    <div onClick={fechar} style={{ position: "fixed", inset: 0, zIndex: 50, background: "var(--vg-veu)", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <div role="dialog" aria-modal="true" aria-label={titulo} onClick={(e) => e.stopPropagation()} className="cd"
        style={{ width: 1000, maxHeight: 900, display: "flex", flexDirection: "column", padding: "26px 32px", gap: 18, borderColor: "var(--vg-borda-fat)" }}>
        <div className="row" style={{ gap: 16, alignItems: "flex-start" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0, flex: 1 }}>
            <span className="lb">{titulo}</span>
            <span className="vl nw" style={{ fontSize: 52 }}>{k.valor ?? "—"}</span>
            <span className="mu">{k.sub}</span>
          </div>
          <button type="button" className="bt nw" onClick={fechar} aria-label="Fechar" autoFocus style={{ flexShrink: 0 }}>✕ Fechar</button>
        </div>
        {/* mesmo padrao das outras listas: cabecalho em uma linha, linhas com o nome em cima e a explicacao embaixo, numeros a direita */}
        <div style={{ display: "grid", gridTemplateColumns: GRADE_FUNIL, gap: "0 18px", padding: "0 16px", fontSize: 15, fontWeight: 700, letterSpacing: ".12em", textTransform: "uppercase", color: C.mute }}>
          <span>Etapa</span><span className="nw" style={{ textAlign: "right" }}>Qtd.</span><span className="nw" style={{ textAlign: "right" }}>Da anterior</span><span className="nw" style={{ textAlign: "right" }}>Do workshop</span>
        </div>
        <div style={{ overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, minHeight: 0 }}>
          {etapas.map((e, i) => (
            <div key={e.etapa} style={{ display: "grid", gridTemplateColumns: GRADE_FUNIL, gap: "0 18px", alignItems: "center", background: "var(--vg-dentro)", borderRadius: 12, padding: "12px 16px" }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span className="nw" style={{ fontSize: 22, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>{e.etapa}</span>
                <span className="mu" style={{ fontSize: 15 }}>{e.obs}</span>
              </div>
              <span className="nw" style={{ fontSize: 24, fontWeight: 800, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{e.n == null ? "—" : inteiro(e.n)}</span>
              <span className="nw" style={{ fontSize: 20, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{i === 0 ? "" : taxa(e.n, etapas[i - 1].n)}</span>
              <span className="nw" style={{ fontSize: 20, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{i === 0 ? "" : taxa(e.n, etapas[0].n)}</span>
            </div>
          ))}
        </div>
        <span className="mu">Cada etapa conta quem entrou nela no período (não são as mesmas pessoas do workshop até a venda). “—” = ainda sem dado.</span>
      </div>
    </div>
  );
}
function KpiCard({ q, k, tam }: { q: QuadroCfg; k: Kpi; tam: number }) {
  const ruim = k.tom === "bad";
  const [aberto, setAberto] = useState(false);
  const clica = !!k.lista?.length || !!k.funil || !!k.inscricoes;
  const caixa: CSSProperties = { flex: 1, padding: "20px 26px", display: "flex", flexDirection: "column", justifyContent: "center", gap: 8, background: ruim ? "var(--vg-kpi-ruim-bg)" : "var(--vg-quadro)", borderColor: ruim ? "var(--vg-kpi-ruim-borda)" : C.linha };
  if (clica) return (
    <>
      <button type="button" className="cd pr" onClick={() => setAberto(true)} aria-haspopup="dialog" title="Ver quem são"
        style={{ ...caixa, borderStyle: "solid", borderWidth: 1, textAlign: "left", color: "inherit", cursor: "pointer", alignItems: "stretch" }}>
        <ConteudoKpi q={q} k={k} tam={tam} />
      </button>
      {aberto && (k.funil ? <DetalheFunil titulo={tituloDe(q)} k={k} fechar={() => setAberto(false)} />
        // inscricoes do time: o mesmo modal das inscricoes do SDR (mais recente / mais antigo), com quem inscreveu
        : k.inscricoes ? <ListaMeta v={k.inscricoes.length} meta={null} fechar={() => setAberto(false)}
            modal={{ titulo: tituloDe(q), sub: "no período · até 24/11 pela conversa (IA) · desde 25/11 pela etapa “Inscrito no workshop” do CRM", colDetalhe: "SDR · de onde veio", linhas: k.inscricoes }} />
        : <ListaSemRetorno titulo={tituloDe(q)} k={k} fechar={() => setAberto(false)} />)}
    </>
  );
  return <div className="cd" style={caixa}><ConteudoKpi q={q} k={k} tam={tam} /></div>;
}
function ConteudoKpi({ q, k, tam }: { q: QuadroCfg; k: Kpi; tam: number }) {
  const ruim = k.tom === "bad";
  return (
    <>
      <span className="lb" style={{ fontSize: 16, color: ruim ? TOM.bad.c : C.label, whiteSpace: "normal", lineHeight: 1.25 }}>{tituloDe(q)}</span>
      <span className="vl nw" style={{ fontSize: tam, color: k.valor === null ? C.mute : k.tom === "neutro" ? C.texto : TOM[k.tom].c }}>{k.valor ?? "—"}</span>
      {k.pct != null && <Barra pct={k.pct} tom={k.tom} />}
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>{k.selo && <Selo tom={k.tom}>{k.selo}</Selo>}<span className="mu" style={{ fontSize: 17 }}>{k.sub}</span></div>
    </>
  );
}
function Pequenos({ d, lista, ao_lado }: { d: VisaoGeralDados; lista: QuadroCfg[]; ao_lado: boolean }) {
  const itens = lista.filter((q) => d.kpis[q.id]);
  const n = itens.length;
  const tam = n <= 2 ? 96 : n === 3 ? 60 : 72;
  const colunas = ao_lado ? (n > 3 ? 2 : 1) : Math.min(Math.max(n, 1), 4);
  return (
    <div style={{ display: "grid", gridTemplateColumns: `repeat(${colunas},minmax(0,1fr))`, gridAutoRows: "minmax(0,1fr)", gap: 14, minHeight: 0 }}>
      {itens.map((q) => <KpiCard key={q.id} q={q} k={d.kpis[q.id]!} tam={tam} />)}
    </div>
  );
}

export default function VisaoGeral({ dados }: { dados: VisaoGeralDados }) {
  const [esc, setEsc] = useState<number | null>(null);
  useEffect(() => {
    const f = () => setEsc(Math.min(window.innerWidth / 1920, window.innerHeight / 1080));
    f(); window.addEventListener("resize", f);
    return () => window.removeEventListener("resize", f);
  }, []);
  // modo claro/escuro: lembrado neste navegador (cada TV guarda o seu)
  const [tema, setTema] = useState<Tema>("claro");
  useEffect(() => { try { if (localStorage.getItem("cabueta-tv-tema") === "escuro") setTema("escuro"); } catch { /* sem armazenamento */ } }, []);
  const trocarTema = () => setTema((t) => { const n: Tema = t === "escuro" ? "claro" : "escuro"; try { localStorage.setItem("cabueta-tv-tema", n); } catch { /* sem armazenamento */ } return n; });
  const fat = dados.quadros.find((q) => q.id === "faturamento"), pes = dados.quadros.find((q) => q.id === "pessoas");
  const pequenos = dados.quadros.filter((q) => !CATALOGO[q.id].grande);
  return (
    <div className="vg" data-tema={tema} style={{ position: "fixed", inset: 0, zIndex: 30, background: "radial-gradient(1400px 700px at 0 0, var(--vg-brilho), transparent 60%), var(--vg-fundo)", overflow: "hidden" }}>
      <style>{CSS}</style>
      <div style={{ position: "absolute", left: "50%", top: "50%", width: 1920, height: 1080, transform: `translate(-50%,-50%) scale(${esc ?? 1})`, visibility: esc ? "visible" : "hidden", padding: "22px 30px", background: "transparent", display: "flex", flexDirection: "column", gap: 16 }}>
        <Cabecalho d={dados} tema={tema} trocarTema={trocarTema} />
        {fat && <div style={{ display: "grid", gridTemplateRows: "minmax(0,1fr)", flex: pes || pequenos.length ? 0.95 : 1, minHeight: 0 }}><Faturamento d={dados} q={fat} /></div>}
        {(pes || pequenos.length > 0) && (
          <div style={{ display: "grid", gridTemplateColumns: pes && pequenos.length ? (pequenos.length > 3 ? "minmax(0,1fr) 640px" : "minmax(0,1fr) 420px") : "minmax(0,1fr)", gap: 16, flex: fat ? 1.05 : 1, minHeight: 0 }}>
            {pes && <PorPessoa d={dados} q={pes} />}
            {pequenos.length > 0 && <Pequenos d={dados} lista={pequenos} ao_lado={!!pes} />}
          </div>
        )}
      </div>
    </div>
  );
}
