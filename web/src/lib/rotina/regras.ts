// Aba "Rotina vendedor" (SDR): conteudo fixo (pessoas, POPs, rotinas, regras) e as contas das tarefas do dia.
// O conteudo vem de conteudo.json (copia do data.json do handoff de 04/12/2026). Para mudar texto, responsavel padrao
// ou rotina, edite o JSON. O que muda no dia a dia (workshops, responsavel escolhido na tela, caixas marcadas) fica no banco.
import conteudo from "./conteudo.json";

export type Pessoa = { id: string; nome: string; papel: string };
export type Passo = {
  id: number; t: string; role: string; mata: boolean; proof: string; when: string; owner: string; early: boolean; why: string;
  o: number | null;          // dias a partir do workshop (-21, -3, 0); null = vale em todos os dias de "range"
  range?: [number, number];  // so quando o = null; padrao [-7, 0]
};
export type Pop = { id: string; code: string; nome: string; resp: string; quando: string; steps: Passo[]; erra: string[] };
export type Conteudo = {
  people: Pessoa[]; pops: Pop[]; routines: Record<string, [string, string, string][]>;
  rules: string[][]; quente: string[]; followups: string[]; indic: string[][]; gaps: string[];
};

export const C = conteudo as unknown as Conteudo;
export const SEM_DONO = "definir";

export type Workshop = { data: string; hora: string }; // data YYYY-MM-DD, hora HH:MM
export type Responsaveis = Record<string, string>;     // "EVE001:3" -> id da pessoa (sobrescreve o owner do JSON)
export type Tarefa = { chave: string; pop: Pop; passo: Passo; ws: Workshop; dono: string };

export const pessoa = (id: string) => C.people.find((p) => p.id === id) ?? C.people.find((p) => p.id === SEM_DONO)!;
// responsavel salvo que nao existe mais no conteudo (pessoa retirada) volta para "A definir"
export const donoDoPasso = (pop: Pop, passo: Passo, resp: Responsaveis) => {
  const id = resp[`${pop.id}:${passo.id}`] ?? passo.owner;
  return C.people.some((p) => p.id === id) ? id : SEM_DONO;
};

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function somarDias(dia: string, n: number) { const [y, m, d] = dia.split("-").map(Number); return iso(new Date(y, m - 1, d + n)); }
export const br = (dia: string) => dia.split("-").reverse().join("/");
export const comecaAntesDoMeioDia = (hora: string) => parseInt((hora || "16:00").split(":")[0], 10) < 12;

// Tarefas de POP de um dia: cada workshop gera tarefas em (data do workshop + o). Evento antes das 12h: passos com
// early = true andam 1 dia antes. Passos com o = null valem em cada dia do range (padrao: 7 dias antes ate o D0).
// Dias do passo em relacao ao workshop (D-21 = -21, D+7 = 7). Mesma regra da rotina e do Gantt (Resultados).
export function diasDoPasso(passo: Passo, ws: Workshop): number[] {
  if (passo.o === null || passo.o === undefined) {
    const [a, b] = passo.range ?? [-7, 0];
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  }
  return [passo.o + (passo.early && comecaAntesDoMeioDia(ws.hora) ? -1 : 0)];
}
export const chaveDoPasso = (pop: Pop, passo: Passo, ws: Workshop) => `${pop.id}:${passo.id}:${ws.data}`;

export function tarefasDoDia(dia: string, workshops: Workshop[], resp: Responsaveis): Tarefa[] {
  const out: Tarefa[] = [];
  for (const ws of workshops) {
    for (const pop of C.pops) for (const passo of pop.steps) {
      if (diasDoPasso(passo, ws).some((k) => somarDias(ws.data, k) === dia))
        out.push({ chave: chaveDoPasso(pop, passo, ws), pop, passo, ws, dono: donoDoPasso(pop, passo, resp) });
    }
  }
  return out;
}

// Pessoa do conteudo que corresponde a quem esta logado: primeiro nome do perfil igual ao nome da pessoa
// (sem acento e sem diferenca de maiuscula). Sem correspondencia, a tela abre no seletor manual.
const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
export function pessoaDoPerfil(nomePerfil: string | null | undefined): string | null {
  const primeiro = norm(nomePerfil ?? "").split(/\s+/)[0];
  if (!primeiro) return null;
  return C.people.find((p) => p.id !== SEM_DONO && norm(p.nome) === primeiro)?.id ?? null;
}

// Em qual bloco da rotina diaria cada passo de POP entra como subtarefa. Chave "POP:passo" ou "POP:*" (todos os passos).
// O valor e o nome do bloco na rotina (routines no conteudo.json). Se a pessoa responsavel nao tem esse bloco,
// ou o passo nao esta aqui, ele aparece em "Outras tarefas de POP do dia".
export const BLOCO_DO_PASSO: Record<string, string> = {
  "COM010:*": "Confirmação de presença", // POP 10: confirmacao na inscricao, D-3, D-2, D-1, ligacao, lista, D0, remarcacao
  "EVE001:6": "Confirmação de presença", // POP 01 passo 6: rodar a regua anti-falta (e o POP 10)
  "COM014:*": "Indicações / lead tráfego", // POP 14: link aos convidados dos participantes (SDR 1), do D+1 ao D+7
  "CS015:1": "Agendamento e confirmação do diagnóstico", "CS015:2": "Agendamento e confirmação do diagnóstico",
  "CS015:5": "Agendamento e confirmação do diagnóstico", "CS015:6": "Acompanhar diagnósticos do dia",
  "CS015:7": "No-show do workshop e do diagnóstico", "CS015:8": "No-show do workshop e do diagnóstico",
};
// Subtarefas fixas de um bloco da rotina padrao, pelo nome do bloco (vale para toda pessoa que tem esse bloco).
// Cada uma tem caixa propria; a chave salva e "r<n>:s<m>" (bloco n da rotina, subtarefa m). (gestao, 08/12/2026)
export const SUBTAREFAS_DO_BLOCO: Record<string, string[]> = {
  "Abertura": ["Fazer o check-in no SSB", "Atualizar o CRM"],
  "Atualizar o CRM e o site da Weevo": ["Atualizar o CRM", "Atualizar o site da Weevo"],
};

export const blocoDoPasso = (t: Tarefa): string | null => BLOCO_DO_PASSO[`${t.pop.id}:${t.passo.id}`] ?? BLOCO_DO_PASSO[`${t.pop.id}:*`] ?? null;

// ---------------------------------------------------------------------------------------------------------------
// Dia montado a partir dos POPs (pedido da gestao, 04/12/2026): as atividades de POP do dia viram macroetapas com
// horario proprio (calculado pelo inicio do workshop) e tem prioridade; o bloco da rotina padrao que bate de horario
// com uma macroetapa sai naquele dia. Sem atividade de POP, vale a rotina padrao inteira.

// Macroetapas dos POPs. janela(A) = [inicio, fim] em minutos do dia, a partir da ancora A: o horario de inicio do
// workshop quando a tarefa cai no proprio dia (D0), ou 18:00 quando o evento e antes das 12h e a tarefa anda para a vespera.
type Macro = { nome: string; oque: string | ((ws: Workshop) => string); janela: (A: number) => [number, number] };
const MACROS: Record<string, Macro> = {
  // pedido do coffee: no D0 de manha (evento a partir das 12h) ou na vespera (evento antes das 12h); chega 1h antes do inicio
  pedidoCoffee: { nome: "Pedido do coffee", oque: (ws) => `Pedir ao fornecedor o coffee para chegar às ${paraHora(paraMin(ws.hora) - 60)} do dia ${br(ws.data)}, 1h antes do workshop das ${ws.hora}.`, janela: (A) => [A - 330, A - 315] },
  montagem: { nome: "Montagem da sala do workshop", oque: "Sala pronta até 3h antes do início (POP 02).", janela: (A) => [A - 330, A - 180] },
  plaquinhas: { nome: "Plaquinhas e go/no-go", oque: "Nomes nas mesas e conferência dos itens que matam até 2h antes.", janela: (A) => [A - 180, A - 120] },
  coffee: { nome: "Coffee servido", oque: "Coffee na copa até 1h antes, quando a recepção abre.", janela: (A) => [A - 60, A] },
};
// passo de POP -> macroetapa
const MACRO_DO_PASSO: Record<string, string> = {
  "EVE002:1": "montagem", "EVE002:2": "montagem", "EVE002:3": "montagem", "EVE002:4": "montagem", "EVE002:5": "montagem",
  "EVE002:6": "montagem", "EVE002:7": "montagem", "EVE002:8": "montagem", "EVE001:8": "montagem", "EVE001:9": "pedidoCoffee",
  "EVE002:9": "plaquinhas", "EVE002:10": "plaquinhas",
  "EVE002:11": "coffee",
};

const paraMin = (hhmm: string) => { const [h, m] = hhmm.trim().split(":").map(Number); return h * 60 + (m || 0); };
export const paraHora = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
// "08:30 – 09:00" -> [510, 540]; "10:00" (horario solto) -> [600, 615]
function janelaDoBloco(hora: string): [number, number] {
  const [a, b] = hora.split(/[–-]/);
  const ini = paraMin(a);
  return [ini, b ? paraMin(b) : ini + 15];
}

export type BlocoDoDia = {
  chave: string | null;       // "r<n>" para bloco da rotina padrao (tem caixa propria); null para macroetapa de POP
  hora: string; nome: string; oque: string; ini: number; fim: number; pop: boolean; subs: Tarefa[];
  fixas: { chave: string; t: string }[]; // subtarefas fixas do bloco (SUBTAREFAS_DO_BLOCO)
};
export type DiaMontado = { blocos: BlocoDoDia[]; fora: Tarefa[]; substituidos: { hora: string; nome: string; por: string }[] };

export function montarDia(pessoaId: string, dia: string, tarefas: Tarefa[]): DiaMontado {
  // 1) macroetapas dos POPs que caem hoje
  const macros = new Map<string, BlocoDoDia>();
  const semMacro: Tarefa[] = [];
  for (const t of tarefas) {
    const k = MACRO_DO_PASSO[`${t.pop.id}:${t.passo.id}`];
    if (!k) { semMacro.push(t); continue; }
    if (!macros.has(k)) {
      const A = dia === t.ws.data ? paraMin(t.ws.hora) : 18 * 60;
      const [ini, fim] = MACROS[k].janela(A);
      macros.set(k, { chave: null, hora: `${paraHora(ini)} – ${paraHora(fim)}`, nome: MACROS[k].nome, oque: (() => { const o = MACROS[k].oque; return typeof o === "function" ? o(t.ws) : `${o} Workshop de ${br(t.ws.data)} às ${t.ws.hora}.`; })(), ini, fim, pop: true, subs: [], fixas: [] });
    }
    macros.get(k)!.subs.push(t);
  }
  const popBlocos = [...macros.values()];
  // 2) rotina padrao: sai o bloco que bate de horario com uma macroetapa
  const blocos: BlocoDoDia[] = [...popBlocos];
  const substituidos: DiaMontado["substituidos"] = [];
  (C.routines[pessoaId] ?? []).forEach(([hora, nome, oque], i) => {
    const [ini, fim] = janelaDoBloco(hora);
    const choque = popBlocos.find((p) => ini < p.fim && p.ini < fim);
    if (choque) substituidos.push({ hora, nome, por: choque.nome });
    else blocos.push({ chave: `r${i}`, hora, nome, oque, ini, fim, pop: false, subs: [],
      fixas: (SUBTAREFAS_DO_BLOCO[nome] ?? []).map((t, j) => ({ chave: `r${i}:s${j}`, t })) });
  });
  // 3) passos de POP sem horario proprio entram no bloco da rotina que os acolhe (BLOCO_DO_PASSO); o resto fica fora
  const fora: Tarefa[] = [];
  for (const t of semMacro) {
    const alvo = blocos.find((b) => !b.pop && b.nome === blocoDoPasso(t));
    if (alvo) alvo.subs.push(t); else fora.push(t);
  }
  blocos.sort((a, b) => a.ini - b.ini || a.fim - b.fim);
  return { blocos, fora, substituidos };
}

// Na rotina diaria so entram atividades de POP de workshop que esta a 7 dias ou menos (do D-7 ao D0). Workshop mais
// longe (10, 15, 21 dias) nao aparece na rotina; continua visivel no calendario das configuracoes e no Gantt de
// Resultados, onde tambem se marca. (gestao, 04/12/2026) Depois do workshop, as tarefas do D+1 ao D+7 (POPs 14, 15, 16)
// entram na rotina. (gestao, 08/12/2026)
export const DIAS_ANTES_NA_ROTINA = 7;
export const DIAS_DEPOIS_NA_ROTINA = 7;
export function naRotinaDoDia(t: Tarefa, dia: string) {
  const [a, b] = [dia, t.ws.data].map((s) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); });
  const faltam = Math.round((b - a) / 86400000);
  return faltam >= -DIAS_DEPOIS_NA_ROTINA && faltam <= DIAS_ANTES_NA_ROTINA;
}
