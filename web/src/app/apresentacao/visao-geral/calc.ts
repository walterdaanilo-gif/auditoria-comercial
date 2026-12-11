import type { QuadroCfg, QuadroId } from "@/lib/quadrosTv";
// Tipos e calculos da tela fixa da TV (Visao geral). Sem acesso a banco e sem tela: so conta.
// Regra de ouro: dado que nao existe vem como null, nunca como zero. A tela mostra "aguardando fonte".

export type Tom = "ok" | "warn" | "bad" | "neutro";

export type Pessoa = {
  id: string; nome: string; sigla: string; foto: string | null; tipo: "sdr" | "closer";
  conversas: { v: number; meta: number } | null;  // so SDR (meta do Walter por dia util x dias uteis do mes)
  // so SDR: inscricoes no workshop. lista = quem se inscreveu (clicar no quadro na TV abre), do mais recente para o mais antigo
  marcacoes: { v: number; meta: number; lista?: Inscricao[] } | null;
  vendasValor: number; vendasN: number;            // vendas pagas (Workshop pago e Imersao)
  // so closer: cartoes que entraram em "Diagnostico realizado" (funil Vendas 2 do CRM) no periodo, contra
  // meta_closer_reunioes x dias uteis. null = sem fonte ou sem meta
  // so closer: cartoes que entraram em "Reuniao de diagnostico" (diagnostico agendado) no periodo; meta = a das reunioes realizadas
  agendadas?: { v: number; meta: number | null; lista?: { cliente: string; data: string; em?: string }[] } | null;
  reunioes?: { v: number; meta: number; lista?: { cliente: string; data: string; em?: string }[] } | null; // lista: os cartoes (DD/MM HH:MM da entrada)
  // so closer: clientes potenciais sem mensagem do time ha "dias" dias ou mais (retrato do worker, agora; nao segue o periodo)
  // lista: quem sao (clicar no quadro na TV abre), do mais parado para o menos; quando = ultima mensagem (DD/MM HH:MM)
  // SDR e closer: leads dele sem retorno (o lead escreveu e ficou mais de 15 min sem resposta); lista = as 100 esperas mais longas
  semRetorno?: { qtd: number; lista: LeadSemRetorno[] } | null;
  // so SDR 2: cartoes que entraram em "Veio ao workshop", "Diagnostico agendado" e "Diagnostico realizado" no periodo (sem meta).
  // Com isto o cartao nao mostra as vendas pagas
  sdr2?: { presenca: QtdLista; agendadas: QtdLista; realizadas: QtdLista } | null;
  // meta = maximo de atrasados por pessoa (Configuracoes; null = sem meta). serie = um ponto por dia dos ultimos 14 dias
  // (historico followups_historico; qtd null = dia sem calculo), para o grafico do cartao. Sem historico no banco: sem serie
  followups?: { qtd: number; maisAntigo: number | null; dias: number; meta?: number | null; serie?: { data: string; qtd: number | null }[];
    lista?: { nome: string; quando: string; dias: number; semResposta: boolean; em?: string }[] } | null;
  // so SDR 1 (Daniel): ligacoes atendidas no periodo (v), do total feito (total), contra meta_sdr_ligacoes x dias uteis (null = sem meta)
  ligacoes?: { v: number; total: number; meta: number | null } | null;
  // so SDR 1 (Daniel), no lugar das conversas trocadas (pedido da gestao 11/12/2026): inscricoes no workshop / pessoas diferentes
  // com quem ele trocou mensagens no periodo (pessoas_atendidas_sdr). meta = % de Configuracoes (null = so a taxa)
  taxa?: { inscricoes: number; pessoas: number; meta: number | null } | null;
};

export type QtdLista = { v: number; meta: number | null; lista: { cliente: string; data: string; em?: string }[] };

// Uma inscricao no workshop: cliente, dia (DD/MM) e de onde veio (conversa = IA ate 24/11; crm = etapa "Inscrito no workshop" desde 25/11)
export type Inscricao = { cliente: string; data: string; origem: "conversa" | "crm"; cortesia?: boolean; em?: string; movidoPor?: string };

// Uma venda na lista do produto: cliente (e empresa), quem vendeu, dia (DD/MM) e valor
export type VendaProduto = { cliente: string; empresa: string; vendedor: string | null; data: string; valor: number; cortesia?: boolean; em?: string };

// Tela fixa da TV (Visao geral). O que o Cabueta nao mede nao entra aqui.
export type PeriodoTela = { p: string; de: string; ate: string; mensal: boolean; rotulo: string; intervalo: string; diaUtil: number; diasUteisMes: number };
export type VisaoGeralDados = {
  demo: boolean;
  atualizadoEm: string;
  // mensal = periodo "Mes atual": so nele valem a meta de faturamento do mes, o ritmo e a projecao.
  // Nos outros periodos diasUteisMes = diaUtil (periodo todo ja decorrido) e as metas diarias valem x dias uteis do periodo.
  periodo: PeriodoTela;
  pessoasPeriodo?: PeriodoTela | null; // periodo proprio do bloco "Por pessoa" (sem ele, o bloco segue o periodo de cima)
  // porProduto: o faturamento dividido pelos produtos (Plataforma primeiro), so os que venderam
  // vendas: as vendas daquele produto (clicar no produto na TV abre a lista), da maior para a menor
  // metaDia: so no periodo de um dia; meta = valor (o que falta do mes / dias uteis que faltam, contando o dia)
  // metaHoje: a mesma conta no Mes atual = "Precisa vender por dia util" (vendidoHoje = o que ja vendeu hoje)
  fat: { real: number; meta: number | null; metaDia?: MetaDoDia | null; metaHoje?: MetaDoDia | null; serie: { du: number; real: number; data: string }[]; datasUteis: string[]; porProduto?: { produto: string; valor: number; n: number; vendas?: VendaProduto[] }[] };
  // conversao do workshop: vendas fechadas / quem veio ao workshop no periodo (desde 24/11: etapas "Venda fechada" e "Veio ao workshop"; antes, "Participou da experiencia")
  // contra as vendas do periodo por produto (Imersao, In-Company, Plataforma). null = sem etapa lida
  conversao?: { presentes: number; total: number; produtos: { produto: string; vendas: number }[] } | null;
  pessoas: Pessoa[];
  quadros: QuadroCfg[];                       // quadros na tela, na ordem escolhida em Configuracoes
  kpis: Partial<Record<QuadroId, Kpi>>;       // quadros pequenos (semretorno, primeira, nota, ...)
  // os numeros crus dos quadros do time (os mesmos da tela), para o resumo de WhatsApp nao refazer a conta
  totais?: { inscricoes: number; metaInscricoes: number; ligacoes: number; ligacoesAtendidas: number };
};
// Quadro pequeno: um numero grande com legenda. valor null = sem dado (a tela escreve "sem dado ainda")
// inscricoes: so o quadro Inscricoes do time (clicar abre todas, com quem inscreveu e de onde veio)
export type MetaDoDia = { valor: number; metaMes: number; antes: number; restam: number; vendidoHoje: number };
export type Kpi = { valor: string | null; sub: string; tom: Tom; selo?: string; pct?: number | null; lista?: LeadSemRetorno[]; funil?: EtapaFunil[];
  inscricoes?: { cliente: string; data: string; detalhe: string; em: string }[] };
// Uma etapa do funil da Conversao total: n = cartoes/pessoas no periodo (null = sem dado ainda); obs = de onde vem
export type EtapaFunil = { etapa: string; n: number | null; obs: string };
// Leads sem retorno: quem e (clicar no quadro abre a lista)
export type LeadSemRetorno = { cliente: string; vendedor: string | null; quando: string; espera: string; texto: string; em?: string };

// ---------- formatos ----------
// Valor completo, com centavos: R$ 34.817,80
export function moeda(n: number): string {
  return `R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export const inteiro = (n: number) => Math.round(n).toLocaleString("pt-BR");
export const pctTxt = (a: number, b: number): string | null => (b > 0 ? `${Math.round((a / b) * 100)}%` : null);

// ---------- ritmo, projecao e necessidade ----------
export type Ritmo = {
  ritmoPct: number;             // dias uteis passados / dias uteis do mes
  pctMeta: number | null;       // realizado / meta
  difPts: number | null;        // pctMeta - ritmo, em pontos
  selo: { texto: string; tom: Tom } | null;
  projecao: number | null;      // (realizado / dias uteis passados) x dias uteis do mes
  projecaoPct: number | null;
  faltam: number | null;        // meta - realizado
  precisaPorDia: number | null; // (meta - realizado) / dias uteis restantes
  mediaAteHoje: number;
};

// verde no ritmo, ambar ate 10 pontos abaixo, vermelho mais de 10
export function tomPorDiferenca(difPts: number | null): Tom {
  if (difPts === null) return "neutro";
  return difPts >= 0 ? "ok" : difPts >= -10 ? "warn" : "bad";
}

// Selo do ritmo em quantidade (antes era "X pts abaixo", que ninguem entendia): compara o feito com o esperado ate hoje,
// esperado = meta x dias uteis passados / dias uteis do mes. Ex.: meta 550, dia util 9 de 22 -> esperado 225; feito 198 -> "faltam 27 p/ o ritmo"
export function seloFalta(v: number, meta: number, ritmoPct: number, dinheiro = false): string {
  const d = v - (meta * ritmoPct) / 100;
  const f = (n: number) => (dinheiro ? `R$ ${inteiro(n)}` : inteiro(n));
  const fim = ritmoPct >= 99.999; // periodo todo decorrido (Hoje, semana, ultimo dia do mes): o esperado ja e a meta inteira
  if (d < -1e-6) return `faltam ${f(Math.max(1, Math.ceil(-d - 1e-6)))} p/ ${fim ? "a meta" : "o ritmo"}`;
  const a = Math.floor(d + 1e-6);
  return fim ? (a >= 1 ? `meta batida · +${f(a)}` : "meta batida") : a >= 1 ? `+${f(a)} à frente` : "no ritmo";
}

export function calcularRitmo(real: number, meta: number | null, diaUtil: number, diasUteisMes: number): Ritmo {
  const passados = Math.max(diaUtil, 1);
  const ritmoPct = (passados / diasUteisMes) * 100;
  const pctMeta = meta && meta > 0 ? (real / meta) * 100 : null;
  const difPts = pctMeta === null ? null : pctMeta - ritmoPct;
  const restantes = diasUteisMes - passados;
  const projecao = (real / passados) * diasUteisMes;
  let selo: Ritmo["selo"] = null;
  if (difPts !== null && meta) selo = { texto: seloFalta(real, meta, ritmoPct, true), tom: tomPorDiferenca(difPts) };
  return {
    ritmoPct, pctMeta, difPts, selo, projecao,
    projecaoPct: meta && meta > 0 ? (projecao / meta) * 100 : null,
    faltam: meta && meta > 0 ? Math.max(meta - real, 0) : null,
    precisaPorDia: meta && meta > 0 && restantes > 0 ? Math.max(meta - real, 0) / restantes : null,
    mediaAteHoje: real / passados,
  };
}

// Eixo "bonito" do grafico: 0 ate o topo, em 3 divisoes (mesma unidade: R$ mil)
export function eixoY(maximo: number): { topo: number; marcas: number[] } {
  // 3 faixas com passo "redondo"; o topo fica logo acima do maior valor (sem sobrar meio grafico vazio)
  const bruto = Math.max(maximo, 1000) * 1.04 / 1000 / 3;
  const pot = Math.pow(10, Math.floor(Math.log10(bruto)));
  const passo = ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].map((m) => m * pot).find((p) => p >= bruto) ?? bruto) * 1000;
  return { topo: passo * 3, marcas: [0, 1, 2, 3].map((i) => i * passo) };
}
