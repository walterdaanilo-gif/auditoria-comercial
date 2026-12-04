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
export function tarefasDoDia(dia: string, workshops: Workshop[], resp: Responsaveis): Tarefa[] {
  const out: Tarefa[] = [];
  for (const ws of workshops) {
    const cedo = comecaAntesDoMeioDia(ws.hora);
    for (const pop of C.pops) for (const passo of pop.steps) {
      let cai = false;
      if (passo.o === null || passo.o === undefined) {
        const [a, b] = passo.range ?? [-7, 0];
        for (let k = a; k <= b && !cai; k++) cai = somarDias(ws.data, k) === dia;
      } else cai = somarDias(ws.data, passo.o + (passo.early && cedo ? -1 : 0)) === dia;
      if (cai) out.push({ chave: `${pop.id}:${passo.id}:${ws.data}`, pop, passo, ws, dono: donoDoPasso(pop, passo, resp) });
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
};
export const blocoDoPasso = (t: Tarefa): string | null => BLOCO_DO_PASSO[`${t.pop.id}:${t.passo.id}`] ?? BLOCO_DO_PASSO[`${t.pop.id}:*`] ?? null;
