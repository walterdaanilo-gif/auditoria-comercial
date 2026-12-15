import { createAdminClient } from "@/lib/supabase/admin";
import { duracao, nota, somaDias } from "@/lib/format";
import { diasUteis, ehUtil } from "@/lib/metas";
import { diasEntre, type Periodo } from "@/lib/periodo";
import { resolverQuadros } from "@/lib/quadrosTv";
import { contaNaQuantidade, contaNoFaturamento, listarResultados, REGRA_ETAPAS_DESDE } from "@/lib/resultados";
import { inteiro, seloFalta, tomPorDiferenca, type Inscricao, type Kpi, type Pessoa, type VisaoGeralDados } from "./calc";

// Tela fixa da TV com dados REAIS do mes atual. So leitura. Dado que o Cabueta nao mede nao entra na tela.
type Perfil = { id: string; nome: string; funcao: string | null; ativo: boolean; foto_url: string | null };
type Linha = { dia: string; vendedor_id: string; respostas: number; marcacoes: number; workshop: number; ligacoes: number; ligacoes_atendidas: number; auditadas: number; nota_soma: number };
type Tempos = { vendedor_id: string; primeira_resposta_seg: number | null; tempo_medio_resposta_seg: number | null; respostas_sdr: number | null };

const n = (x: unknown) => Number(x) || 0;
// inscricoes no workshop (card do SDR e quadro do time) vem da etapa "Inscrito no workshop" do CRM a partir deste dia (pedido da gestao, 25/11/2026)
const INSCRICOES_CRM_DESDE = "2026-11-25";
const ORDEM_PRODUTOS = ["plataforma", "imersao", "incompany", "workshop", "outro"]; // desempate (a TV ordena pelo valor vendido)
// SDR 2 = Wyllyanne (o mesmo da rotina do SDR); os quadros dela vem destas etapas do CRM (codigo da etapa)
const ehSdr2 = (p: { nome: string }) => /^wyllyanne\b/i.test(p.nome.trim());
// a etapa "Veio ao workshop" tem o codigo custom_veio_ao_workshop_diagnostico_realizado (nome de quando foi criada):
// conta so na presenca. Agendado e realizado: so as etapas do funil Workshop (sem prefixo de funil no codigo; o Vendas 2 fica de
// fora, pedido da gestao 07/12/2026). "Diagnostico realizado" do funil Workshop e a coluna de Ganho dele, que a API do CRM manda como
// "resolved" (coluna padrao renomeada, como o Inscrito no workshop = "waiting"); conta toda entrada nela (gestao, 09/12/2026)
const ETAPA_PRESENCA = /veio_ao_workshop/, ETAPA_AGENDADO = /^custom_diagnostico_agendado$/, ETAPA_REALIZADO = /^resolved$/;
// "resolved" e a coluna final de VARIOS funis: so conta como Diagnostico realizado do Workshop o cartao que veio de uma etapa do
// proprio funil Workshop (Veio ao workshop, Diagnostico agendado ou reagendado, Inscrito), para um cartao de outro funil que
// termine em "resolved" nao virar reuniao (15/12/2026; em dezembro nenhum cartao da Weevo mudou com isso)
const DO_FUNIL_WORKSHOP = /^(custom_veio_ao_workshop_|custom_diagnostico_(agendado|reagendado)$|waiting$)/;
const realizadoWorkshop = (e: { etapa: string; anterior?: string | null }) => ETAPA_REALIZADO.test(e.etapa) && DO_FUNIL_WORKSHOP.test(e.anterior ?? "");
// reuniao feita pelo closer = "Diagnostico realizado" do funil Vendas 2. So o codigo exato: "Veio ao workshop" do funil Workshop tambem
// termina em diagnostico_realizado (custom_veio_ao_workshop_diagnostico_realizado) e entrava por engano (gestao, 09/12/2026)
// O cartao que o closer levou direto para "Ganho" (sem passar por Diagnostico realizado) tambem conta: se fechou, a reuniao
// aconteceu (igual ao SSB; gestao, 11/12/2026, ex.: Eduardo Cariello na semana de 04 a 10/12)
const ETAPA_REALIZADO_CLOSER = /^custom_vendas_2_(diagnostico_realizado|ganho)$/;
// Tambem conta o cartao que PULOU direto para "Proposta enviada" ou "Em negociacao" vindo de antes da reuniao (ex.: de "Reuniao de
// diagnostico"); quem ja tinha passado por Diagnostico realizado e so andou no funil nao conta de novo. Cada pessoa (telefone) uma
// vez. Igual ao SSB (gestao, 14/12/2026: ex. Eduardo Felipe e Julia Beatriz em 26/11 contam; Felipe Lopes em 10/12 nao)
const ETAPA_PULOU_CLOSER = /^custom_vendas_2_(proposta_enviada|em_negociacao)$/;
const DEPOIS_DA_REUNIAO = /^custom_vendas_2_(diagnostico_realizado|proposta_enviada|em_negociacao|ganho|perdido)$/;
// O closer faz TODAS as reunioes (as que a Wyllyanne agenda e as outras): o cartao marcado como "Diagnostico realizado" no funil
// Workshop tambem e reuniao dele, mesmo sem cartao no Vendas 2 (Bruno, 15/12/2026: ex. Afrisio, Anne, Tatiana e Helena em 15/12).
// Assim o closer nunca fica com menos reunioes realizadas que a Wyllyanne. Cada pessoa (telefone) conta uma vez.
const reuniaoCloser = (e: { etapa: string; anterior?: string | null }) =>
  ETAPA_REALIZADO_CLOSER.test(e.etapa) || (ETAPA_PULOU_CLOSER.test(e.etapa) && !DEPOIS_DA_REUNIAO.test(e.anterior ?? "")) || realizadoWorkshop(e);
type Filtro = string | RegExp | typeof reuniaoCloser;
const ddmm = (d: string) => d.slice(8, 10) + "/" + d.slice(5, 7);
const util = ehUtil; // seg a sex, sem feriado nacional
const sigla = (nome: string) => nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join("").toUpperCase() || "?";
const horaBR = () => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

// Periodo escolhido na tela (mes atual, semana atual, hoje ou datas livres). So no mes atual valem meta do mes, ritmo e projecao.
export async function montarVisaoGeral(org: string, periodo: Periodo): Promise<VisaoGeralDados> {
  const ini = periodo.de, hoje = periodo.ate; // hoje = ultimo dia do periodo (nunca depois de hoje)
  const hojeReal = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date()); // o dia de hoje, em Brasilia
  const mensal = periodo.p === "mes";
  const ano = Number(hoje.slice(0, 4)), mes = Number(hoje.slice(5, 7));
  const fim = mensal ? `${hoje.slice(0, 8)}${String(new Date(Date.UTC(ano, mes, 0)).getUTCDate()).padStart(2, "0")}` : hoje;
  const diaUtil = diasUteis(ini, hoje), diasUteisMes = mensal ? diasUteis(ini, fim) : diaUtil;
  const ritmoPct = (Math.max(diaUtil, 1) / diasUteisMes) * 100;
  // periodo de um dia so (Hoje ou uma data livre): mostra a META DO DIA de faturamento (11/12/2026, pedido da gestao)
  // = (meta do mes - vendido no mes antes desse dia) / dias uteis que faltam no mes, contando o proprio dia
  const umDia = !mensal && ini === hoje;
  const fimDoMes = `${hoje.slice(0, 8)}${String(new Date(Date.UTC(ano, mes, 0)).getUTCDate()).padStart(2, "0")}`;
  // META DO DIA QUE COMPENSA (14/12/2026, pedido do Bruno): no periodo de um dia, toda meta por dia util (inscricoes, ligacoes,
  // conversas, reunioes, metas do SDR 2) vira (meta do mes - o que ja foi feito no mes antes do dia) / dias uteis que faltam,
  // contando o dia. Quem ficou abaixo ontem tem meta maior hoje; quem passou, menor. Mesma conta da meta do dia de faturamento.
  // "antes" = do dia 01 ate ontem; no dia 01 nao ha antes (meta = a do dia)
  const mes01 = `${hoje.slice(0, 8)}01`;
  const compensa = umDia && hoje > mes01;
  const db = createAdminClient();
  // consulta pesada que as vezes estoura o tempo do banco (ex.: durante a sincronizacao do CRM): tenta ate 3 vezes antes de
  // desistir. Sem isso a TV mostrava 0 conversas e sumia com os leads sem retorno (30/11/2026)
  const comRetentativa = async <T extends { error: unknown }>(f: () => PromiseLike<T>): Promise<T> => {
    let r = await f();
    for (let i = 0; i < 2 && r.error; i++) { await new Promise((ok) => setTimeout(ok, 800)); r = await f(); }
    return r;
  };

  // closer: cartoes que ENTRARAM em "Diagnostico realizado" (reuniao feita) no funil do CRM (tabela crm_etapas)
  // + "Veio ao workshop" e "Diagnostico agendado" do funil Workshop: os quadros do SDR 2 (07/12/2026)
  const etapasEntre = (de: string, ate: string) => db.from("crm_etapas").select("conversa_id,vendedor_id,etapa,anterior,em,crm_conversas(contato_nome,telefone)").eq("org_id", org).or("etapa.like.%diagnostico_realizado,etapa.like.%reuniao_de_diagnostico,etapa.like.%diagnostico_agendado,etapa.like.%veio_ao_workshop%,etapa.eq.resolved,etapa.eq.custom_vendas_2_ganho,etapa.eq.custom_vendas_2_proposta_enviada,etapa.eq.custom_vendas_2_em_negociacao")
    .gte("em", `${de}T00:00:00-03:00`).lte("em", `${ate}T23:59:59.999-03:00`).limit(5000);
  const ontem = somaDias(hoje, -1);
  // historico das reunioes ate 60 dias antes do que a TV olha (regra do cartao antigo arrumado, abaixo)
  const inicioOlhado = compensa ? mes01 : ini;
  const [rRes, rPerf, rInst, rCfg, resultados, rTem, rSem, rEtapas, rFup, rPres, rIns, rInterno, rHist, rMes, rPessoas, rResAntes, rEtapasAntes, rReunHist, rReunDepois, rDiag] = await Promise.all([
    comRetentativa(() => db.rpc("resumo_sdr2", { p_from: ini, p_to: hoje })),
    db.from("profiles").select("id,nome,funcao,ativo,foto_url").order("nome"),
    db.from("instancias_whatsapp").select("vendedor_id").eq("org_id", org),
    db.from("audit_settings").select("*").eq("org_id", org).maybeSingle(),
    // vendas em dinheiro = a mesma lista da aba Resultados (CRM + vendas da IA com ajustes + manuais, sem duplicar)
    listarResultados(db, org, ini, hoje),
    // mesma conta do painel de atendimento: tempos de resposta das conversas auditadas
    db.from("auditorias").select("vendedor_id,primeira_resposta_seg,tempo_medio_resposta_seg,respostas_sdr,conversas!inner(data,canal)").eq("org_id", org).neq("conversas.canal", "importada").gte("conversas.data", ini).lte("conversas.data", hoje).limit(5000),
    // so desta empresa (conversas_sem_retorno_org, supabase/sem_retorno_org.sql): a conta antiga cortava em 100 de todas as empresas
    // 02/12/2026 (pedido da gestao): e o retrato de AGORA, nao do periodo: quem esta esperando resposta, de conversas dos
    // ultimos 30 dias (na virada do mes, o lead de 30/11 ainda sem resposta sumia do "mes atual")
    comRetentativa(() => db.rpc("conversas_sem_retorno_org", { p_org: org, p_from: somaDias(hojeReal, -30), p_to: hojeReal, p_min: 15 })),
    etapasEntre(ini, hoje),
    // follow-ups atrasados agora, por vendedor (retrato que o worker grava a cada 10 min e o Atualizar refaz na hora, mesma regra do aviso)
    // "*": a coluna "leads" (lista dos clientes) pode ainda nao existir no banco; sem ela a TV mostra so o numero
    db.from("followups_atrasados").select("*").limit(1000),
    // conversao do workshop: quem veio ao workshop (etapa "Veio ao workshop" do funil Workshop), so de 24/11 em diante
    // o codigo da etapa no CRM e "custom_veio_ao_workshop_diagnostico_realizado": "%veio_ao_workshop" (sem o % do fim) nao achava nenhum
    db.from("crm_etapas").select("conversa_id,em").eq("org_id", org).like("etapa", "%veio_ao_workshop%")
      .gte("em", `${ini > REGRA_ETAPAS_DESDE ? ini : REGRA_ETAPAS_DESDE}T00:00:00-03:00`).lte("em", `${hoje}T23:59:59.999-03:00`).limit(5000),
    // lista das inscricoes no workshop que a IA viu nas conversas (ate 24/11): as mesmas que o resumo_sdr2 conta na coluna workshop
    ini < INSCRICOES_CRM_DESDE
      ? db.from("auditorias").select("vendedor_id,conversas(data,canal,contato,contato_nome,telefone),ligacoes(iniciada_em,contato)").eq("org_id", org).eq("agendou", true)
          .or("tipo_agendamento.is.null,tipo_agendamento.eq.workshop").gte("criado_em", `${somaDias(ini, -15)}T00:00:00-03:00`).limit(5000)
      : Promise.resolve({ data: [], error: null }),
    // cartoes no funil Interno do CRM (conversa do time, nao e cliente): saem dos Leads sem retorno (pedido da gestao 27/11/2026)
    db.from("crm_conversas").select("telefone").eq("org_id", org).like("status", "custom_interno_%").limit(5000),
    // grafico dos follow-ups atrasados no cartao (11/12/2026): um ponto por dia, ultimos 14 dias ate hoje (nao segue o periodo,
    // como o numero do quadro). Tabela ainda nao criada (supabase/followups_historico.sql): sem grafico
    db.from("followups_historico").select("vendedor_id,dia,qtd").gte("dia", somaDias(hojeReal, -13)).lte("dia", hojeReal).limit(5000),
    // meta do dia: vendas do mes ate o dia (a mesma lista da aba Resultados), so no periodo de um dia
    // (tambem da as inscricoes do CRM do mes antes do dia, para a meta do dia das inscricoes)
    compensa ? listarResultados(db, org, mes01, hoje) : Promise.resolve(null),
    // taxa de inscricao do SDR 1 (11/12/2026): pessoas diferentes com quem cada vendedor trocou mensagens no periodo
    // (supabase/taxa_inscricao.sql). Erro: o cartao volta a mostrar as conversas trocadas
    comRetentativa(() => db.rpc("pessoas_atendidas_sdr", { p_from: ini, p_to: hoje })),
    // meta do dia que compensa: o que cada um ja fez no mes antes do dia (conversas, ligacoes e etapas do CRM)
    compensa ? comRetentativa(() => db.rpc("resumo_sdr2", { p_from: mes01, p_to: ontem })) : Promise.resolve(null),
    compensa ? etapasEntre(mes01, ontem) : Promise.resolve(null),
    etapasEntre(somaDias(inicioOlhado, -60), somaDias(inicioOlhado, -1)),
    // periodo no passado: cartao movido depois do fim do periodo pode ter a reuniao (Data do diagnostico) dentro dele
    hoje < hojeReal ? etapasEntre(somaDias(hoje, 1), hojeReal) : Promise.resolve(null),
    // "Data do diagnostico" (e a do reagendamento) dos negocios do CRM: o dia em que a reuniao aconteceu
    // o banco entrega no maximo 1000 linhas por consulta (a Weevo ja passa de 1.400 negocios): le em paginas
    (async () => {
      const data: { chat_id: string; campos: Record<string, unknown> | null }[] = [];
      for (let de = 0; de < 20000; de += 1000) {
        const r = await db.from("crm_vendas").select("chat_id,campos").eq("org_id", org).not("chat_id", "is", null).order("deal_id").range(de, de + 999);
        if (r.error) return { data: null, error: r.error };
        data.push(...((r.data ?? []) as typeof data));
        if ((r.data ?? []).length < 1000) break;
      }
      // + negocio dos cartoes de reuniao sem venda (crm_negocio_campos, lido pela crm-vendas desde 15/12/2026). Se a tabela
      // ainda nao existir ou falhar, segue so com a crm_vendas
      for (let de = 0; de < 20000; de += 1000) {
        const r = await db.from("crm_negocio_campos").select("chat_id,campos").eq("org_id", org).order("chat_id").range(de, de + 999);
        if (r.error) break;
        data.push(...((r.data ?? []) as typeof data));
        if ((r.data ?? []).length < 1000) break;
      }
      return { data, error: null };
    })(),
  ]);

  const nomeDe = new Map(((rPerf.data ?? []) as Perfil[]).map((p) => [p.id, p.nome])); // quem vendeu, na lista de vendas do produto
  const equipe = new Set(((rInst.data ?? []) as { vendedor_id: string }[]).map((i) => i.vendedor_id));
  const time = ((rPerf.data ?? []) as Perfil[]).filter((p) => p.ativo && equipe.has(p.id));
  const sdrs = time.filter((p) => p.funcao !== "closer" && p.funcao !== "gestao");
  const closers = time.filter((p) => p.funcao === "closer");
  const ids = new Set(time.map((p) => p.id)), sdrIds = new Set(sdrs.map((p) => p.id));
  const linhas = ((rRes.data ?? []) as Linha[]).filter((l) => ids.has(l.vendedor_id));
  // vendas da IA: so de quem e do time; vendas do CRM e manuais entram todas (mesmo sem vendedor). Ja vem sem duplicar.
  const doTime = (r: { origem: string; vendedorId: string | null }) => r.origem !== "ia" || (r.vendedorId != null && ids.has(r.vendedorId));
  const vendas = resultados.linhas.filter((r) => contaNoFaturamento(r) && doTime(r));
  const noTime = resultados.linhas.filter((r) => contaNaQuantidade(r) && doTime(r)); // vendas + cortesias do workshop (quantidade)
  const tempos = ((rTem.data ?? []) as unknown as Tempos[]).filter((t) => ids.has(t.vendedor_id));
  const cfg = (rCfg.data ?? {}) as Record<string, unknown>;

  // ---- faturamento: soma da aba Resultados (vendas da IA com ajustes + manuais) ----
  const porDia = new Map<string, number>();
  for (const v of vendas) porDia.set(v.data, (porDia.get(v.data) ?? 0) + (v.valor ?? 0));
  const serie: { du: number; real: number; data: string }[] = [];
  let acc = 0, du = 0;
  for (const d of diasEntre(ini, hoje)) {
    acc += porDia.get(d) ?? 0;
    if (!util(d)) continue;
    du++; serie.push({ du, real: acc, data: ddmm(d) });
  }
  if (serie.length) serie[serie.length - 1].real = acc; // venda de fim de semana entra no ultimo ponto
  const metaMes = cfg.meta_fat_mes != null && Number(cfg.meta_fat_mes) > 0 ? Number(cfg.meta_fat_mes) : null;
  // meta do dia (periodo de um dia) e "Precisa vender por dia util" (Mes atual): A MESMA CONTA, contando o dia de hoje
  // (11/12/2026: antes o do mes dividia so pelos dias depois de hoje e dava outro valor). Fica fixa durante o dia.
  let metaDia: VisaoGeralDados["fat"]["metaDia"] = null, metaHoje: VisaoGeralDados["fat"]["metaHoje"] = null;
  if ((umDia || mensal) && metaMes) {
    const doMes = mensal ? vendas : (rMes?.linhas ?? []).filter((r) => contaNoFaturamento(r) && doTime(r));
    const antes = doMes.filter((r) => r.data < hoje).reduce((t, v) => t + (v.valor ?? 0), 0);
    const restam = diasUteis(hoje, fimDoMes);
    const info = { valor: Math.max(metaMes - antes, 0) / restam, metaMes, antes, restam, vendidoHoje: acc - antes };
    if (umDia) metaDia = info; else metaHoje = info;
  }

  // ---- pessoas ----
  // "marcacoes" na TV = so inscricoes no workshop (reuniao de imersao marcada nao entra; pedido da gestao 25/11).
  // Ate 24/11: inscricoes que a IA viu nas conversas (coluna workshop do resumo_sdr2).
  // De 25/11 em diante: o mesmo modelo do faturamento do workshop = cartao que entrou em "Inscrito no workshop" no CRM
  // (pagas e cortesias, sem duplicar), do vendedor da linha de Resultados.
  const ehInscricaoCrm = (r: (typeof noTime)[number]) => r.etapa === "inscrito_no_workshop" && r.produto === "workshop" && r.data >= INSCRICOES_CRM_DESDE;
  const inscritosCrm = noTime.filter(ehInscricaoCrm);
  const contarInscricoes = (lin: Linha[], crm: typeof inscritosCrm, id: string) =>
    lin.filter((l) => l.vendedor_id === id && l.dia < INSCRICOES_CRM_DESDE).reduce((s, l) => s + n(l.workshop), 0)
    + crm.filter((r) => r.vendedorId === id).length;
  const inscricoesDe = (id: string) => contarInscricoes(linhas, inscritosCrm, id);
  // ---- meta do dia que compensa: o feito no mes antes do dia (null = nao deu para ler: fica a meta fixa do dia) ----
  // no dia 01 (ou fora do periodo de um dia) nao ha "antes": listas vazias
  const linhasAntes = !compensa ? [] : rResAntes?.error ? null : ((rResAntes?.data ?? []) as Linha[]).filter((l) => ids.has(l.vendedor_id));
  const inscritosAntes = !compensa ? [] : !rMes || rMes.erro ? null
    : rMes.linhas.filter((r) => r.data < hoje && contaNaQuantidade(r) && doTime(r) && ehInscricaoCrm(r));
  const duMesTodo = diasUteis(mes01, fimDoMes), restamMes = diasUteis(hoje, fimDoMes);
  // porDia = meta de 1 dia util (Configuracoes); antes = o feito no mes antes do dia. Periodo de um dia: o que falta para a meta do
  // mes dividido pelos dias uteis que faltam, contando o dia (arredonda para cima: sem isso o mes fecha abaixo). Ja passou da meta
  // do mes: 0. Outros periodos: meta do dia x dias uteis do periodo, como antes
  const metaPeriodo = (porDia: number, antes: number | null) =>
    umDia && antes != null ? Math.ceil(Math.max(porDia * duMesTodo - antes, 0) / restamMes - 1e-9) : porDia * diasUteisMes;
  // lista das inscricoes (clicar no quadro do SDR na TV): conversa ate 24/11 + CRM desde 25/11, mais recente primeiro
  type AudIns = { vendedor_id: string; conversas: { data: string; canal: string | null; contato: string | null; contato_nome: string | null; telefone: string | null } | null; ligacoes: { iniciada_em: string; contato: string | null } | null };
  const diaSP = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const insConversa = rIns.error ? null : ((rIns.data ?? []) as unknown as AudIns[]).map((a) => {
    const dia = a.conversas?.data ?? (a.ligacoes ? diaSP(a.ligacoes.iniciada_em) : "");
    const fone = a.conversas?.telefone || a.conversas?.contato || a.ligacoes?.contato || "";
    return { vendedor_id: a.vendedor_id, dia, importada: a.conversas?.canal === "importada", cliente: a.conversas?.contato_nome?.trim() || fone };
  }).filter((a) => !a.importada && a.dia >= ini && a.dia <= hoje && a.dia < INSCRICOES_CRM_DESDE);
  const listaInscricoes = (id: string): Inscricao[] | undefined => insConversa ? [
    ...inscritosCrm.filter((r) => r.vendedorId === id).map((r) => ({ cliente: r.cliente || "—", dia: r.data, origem: "crm" as const, cortesia: !!r.cortesia, movidoPor: r.movidoPor })),
    ...insConversa.filter((a) => a.vendedor_id === id).map((a) => ({ cliente: a.cliente || "—", dia: a.dia, origem: "conversa" as const })),
  ].sort((x, y) => y.dia.localeCompare(x.dia)).map(({ dia, ...r }) => ({ ...r, data: ddmm(dia), em: dia })) : undefined;
  const somaLin = (lin: Linha[], id: string, campo: "respostas" | "ligacoes" | "ligacoes_atendidas") => lin.filter((l) => l.vendedor_id === id).reduce((s, l) => s + n(l[campo]), 0);
  const somaDe = (id: string) => ({ respostas: somaLin(linhas, id, "respostas"), marcacoes: inscricoesDe(id),
    ligacoes: somaLin(linhas, id, "ligacoes"), atendidas: somaLin(linhas, id, "ligacoes_atendidas") });
  // ligacoes atendidas do SDR 1 (pedido da gestao, 11/12/2026): meta por dia util x dias uteis, igual as conversas
  const metaLigDia = cfg.meta_sdr_ligacoes != null && n(cfg.meta_sdr_ligacoes) > 0 ? n(cfg.meta_sdr_ligacoes) : null;
  const metaConvDia = n(cfg.meta_sdr_conversas ?? 25), metaMarcDia = n(cfg.meta_sdr_marcacoes ?? 6);
  const metaLig = (id: string) => metaLigDia == null ? null : metaPeriodo(metaLigDia, linhasAntes && somaLin(linhasAntes, id, "ligacoes_atendidas"));
  const metaConv = (id: string) => metaPeriodo(metaConvDia, linhasAntes && somaLin(linhasAntes, id, "respostas"));
  const metaMarc = (id: string) => metaPeriodo(metaMarcDia, linhasAntes && inscritosAntes && contarInscricoes(linhasAntes, inscritosAntes, id));
  // taxa de inscricao: meta em % (nao depende do periodo); pessoas atendidas por vendedor (null = consulta falhou)
  const metaTaxa = cfg.meta_sdr_taxa_inscricao != null && n(cfg.meta_sdr_taxa_inscricao) > 0 ? n(cfg.meta_sdr_taxa_inscricao) : null;
  const pessoasDe = rPessoas.error ? null : new Map(((rPessoas.data ?? []) as { vendedor_id: string; pessoas: number }[]).map((x) => [x.vendedor_id, n(x.pessoas)]));
  // metas do SDR 2 (Configuracoes): por dia util x dias uteis, igual as do SDR 1. Sem meta: null (a TV mostra so o numero)
  // funil do closer: cada cartao conta uma vez por etapa no periodo (vai e volta de coluna nao repete)
  // diaReuniao: o dia em que a reuniao aconteceu (so nas entradas de reuniao realizada; ver abaixo)
  type Etapa = { conversa_id: string; vendedor_id: string | null; etapa: string; anterior?: string | null; em: string; crm_conversas: { contato_nome: string | null; telefone: string | null } | null; diaReuniao?: string };
  const lerEtapas = (r: { error: unknown; data: unknown } | null) => (!r || r.error ? [] : ((r.data ?? []) as unknown as Etapa[]));
  const etapasBrutas = rEtapas.error ? null : lerEtapas(rEtapas);
  const etapasAntesBrutas = !compensa ? [] : !rEtapasAntes || rEtapasAntes.error ? null : lerEtapas(rEtapasAntes);
  // DIA DA REUNIAO = "Data do diagnostico" do negocio no CRM (ou a "Data do diagnostico reagendado", se preenchida), nao o dia em
  // que o cartao foi movido (Bruno, 15/12/2026: o cartao e movido depois, as vezes dias depois). Se a conversa tem varios negocios,
  // vale a data mais recente ate o dia do movimento. Sem a data, ou com data DEPOIS do movimento (reuniao remarcada sem atualizar o
  // campo), vale o dia em que o cartao foi movido. Ex.: Helena Azevedo, cartao movido em 15/12 com Data do diagnostico 25/11:
  // a reuniao e de 25/11, nao de hoje.
  const diaDe = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const lerData = (x: unknown) => {
    const t = String(x ?? "").trim(), iso = t.match(/^(\d{4}-\d{2}-\d{2})/)?.[1];
    if (iso) return iso;
    const br = t.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    return br ? `${br[3]}-${br[2]}-${br[1]}` : "";
  };
  const datasDiag = new Map<string, string[]>(); // conversa -> datas de reuniao dos negocios dela
  for (const v of (rDiag.error ? [] : rDiag.data ?? []) as { chat_id: string; campos: Record<string, unknown> | null }[]) {
    const d = lerData(v.campos?.["data-do-diagnostico-reagendado"]) || lerData(v.campos?.["data-do-diagnostico"]);
    if (d) datasDiag.set(v.chat_id, [...(datasDiag.get(v.chat_id) ?? []), d]);
  }
  const diaDaReuniao = (e: Etapa): { dia: string; doCampo: boolean } => {
    const movido = diaDe(e.em), doCampo = (datasDiag.get(e.conversa_id) ?? []).filter((d) => d <= movido).sort().at(-1);
    return doCampo ? { dia: doCampo, doCampo: true } : { dia: movido, doCampo: false };
  };
  // CARTAO ANTIGO ARRUMADO (Bruno, 15/12/2026), so quando o negocio NAO tem Data do diagnostico: "Diagnostico realizado" do funil
  // Workshop de quem ja teve reuniao realizada de 3 a 60 dias antes nao e reuniao nova, e o cartao velho sendo levado para o fim do
  // funil. Marcado no Workshop ate 2 dias depois da reuniao no Vendas 2 continua contando: e a mesma reuniao anotada com atraso.
  const fone8 = (e: Etapa) => (e.crm_conversas?.telefone ?? "").replace(/\D/g, "").slice(-8);
  const histReun = lerEtapas(rReunHist), depois = lerEtapas(rReunDepois);
  const reunioesPorFone = new Map<string, string[]>(); // telefone -> dias com reuniao realizada (qualquer funil)
  for (const e of [...histReun, ...(etapasAntesBrutas ?? []), ...(etapasBrutas ?? []), ...depois]) {
    const f = fone8(e);
    if (f.length === 8 && reuniaoCloser(e)) reunioesPorFone.set(f, [...(reunioesPorFone.get(f) ?? []), diaDaReuniao(e).dia]);
  }
  const cartaoAntigo = (e: Etapa) => {
    if (!realizadoWorkshop(e) || diaDaReuniao(e).doCampo) return false;
    const f = fone8(e), d = diaDe(e.em), de = somaDias(d, -60), ate = somaDias(d, -3);
    return f.length === 8 && (reunioesPorFone.get(f) ?? []).some((x) => x >= de && x <= ate);
  };
  // reunioes realizadas (de qualquer dia de movimento buscado), cada uma no dia da reuniao; as outras etapas ficam no dia do movimento
  const reunioes = [...histReun, ...(etapasAntesBrutas ?? []), ...(etapasBrutas ?? []), ...depois]
    .filter((e) => reuniaoCloser(e) && !cartaoAntigo(e)).map((e) => ({ ...e, diaReuniao: diaDaReuniao(e).dia }));
  const reunioesEntre = (de: string, ate: string) => reunioes.filter((e) => e.diaReuniao >= de && e.diaReuniao <= ate);
  const etapas = etapasBrutas && [...etapasBrutas.filter((e) => !reuniaoCloser(e)), ...reunioesEntre(ini, hoje)];
  const etapasAntes = etapasAntesBrutas && [...etapasAntesBrutas.filter((e) => !reuniaoCloser(e)), ...(compensa ? reunioesEntre(mes01, ontem) : [])];
  // Reunioes realizadas (closer) = cartao que ENTROU em "Diagnostico realizado" no funil do CRM, no periodo (historico de etapas,
  // desde 12/11/2026), do vendedor dono da conversa. So a etapa conta (pedido da gestao, 25/11). A mesma conversa conta uma vez.
  // card que chega em "Diagnostico agendado" vindo do funil Vendas 2 (card do closer arrastado para o Workshop) nao conta para o
  // SDR 2 (gestao, 08/12/2026: caso Angela Carla, card do Walter levado ao Workshop e devolvido)
  const daEtapa = (e: Etapa, fim: Filtro) => (typeof fim === "string" ? e.etapa.endsWith(fim) : fim instanceof RegExp ? fim.test(e.etapa) : fim(e));
  const vemDeVendas2 = (e: { anterior?: string | null }) => /^custom_vendas_2_/.test(e.anterior ?? "");
  // reuniao do closer conta por pessoa (telefone), como o SSB; o resto, por cartao
  const chaveDe = (e: Etapa, fim: Filtro) => (fim === reuniaoCloser && (e.crm_conversas?.telefone ?? "").replace(/\D/g, "").slice(-8)) || e.conversa_id;
  // de quem e a entrada: o responsavel do cartao; o Diagnostico realizado do funil Workshop (cartao do SDR) e do closer, se ha um so
  const umCloser = closers.length === 1 ? closers[0].id : null;
  const doDono = (e: Etapa, id: string | null, fim: Filtro) => id === null || e.vendedor_id === id || (fim === reuniaoCloser && id === umCloser && realizadoWorkshop(e));
  const noFunilEm = (lista: Etapa[], id: string | null, fim: Filtro, semVendas2 = false) => new Set(lista.filter((e) => doDono(e, id, fim) && daEtapa(e, fim) && !(semVendas2 && vemDeVendas2(e))).map((e) => chaveDe(e, fim))).size;
  const noFunil = (id: string | null, fim: Filtro, semVendas2 = false) => noFunilEm(etapas ?? [], id, fim, semVendas2);
  // metas do SDR 2 (Configuracoes): por dia util, igual as do SDR 1. Sem meta: null (a TV mostra so o numero)
  const metaSdr2 = (k: "presenca" | "agendadas" | "realizadas", fim: Filtro, semVendas2 = false): number | null =>
    cfg[`meta_sdr2_${k}`] != null ? metaPeriodo(n(cfg[`meta_sdr2_${k}`]), etapasAntes && noFunilEm(etapasAntes, null, fim, semVendas2)) : null;
  const metaReunDia = n(cfg.meta_closer_reunioes); // Configuracoes: reunioes de implementacao por dia util
  const metaReun = (id: string, fim: Filtro) => metaPeriodo(metaReunDia, etapasAntes && noFunilEm(etapasAntes, id, fim));
  // lista das reunioes (clicar no quadro do closer na TV): cada cartao uma vez, no dia da primeira entrada no periodo, mais recente primeiro
  // reunioes agendadas = entrou em "Reuniao de diagnostico" (o diagnostico agendado do funil Vendas 2; codigo custom_vendas_2_reuniao_de_diagnostico)
  const listaReunioes = (id: string | null, fim: Filtro = reuniaoCloser, semVendas2 = false) => {
    const porConversa = new Map<string, Etapa>();
    for (const e of etapas ?? []) {
      const k = chaveDe(e, fim);
      if (doDono(e, id, fim) && daEtapa(e, fim) && !(semVendas2 && vemDeVendas2(e)) && (!porConversa.has(k) || e.em < porConversa.get(k)!.em)) porConversa.set(k, e);
    }
    // reuniao com Data do diagnostico diferente do dia do movimento: mostra o dia da reuniao e quando foi anotada
    const quando = (e: Etapa) => !e.diaReuniao || e.diaReuniao === diaDe(e.em) ? { data: quandoBR(e.em), em: e.em }
      : { data: `${ddmm(e.diaReuniao)} (anotada ${ddmm(diaDe(e.em))})`, em: `${e.diaReuniao}T12:00:00-03:00` };
    return [...porConversa.values()].map((e) => ({ cliente: e.crm_conversas?.contato_nome?.trim() || e.crm_conversas?.telefone || "—", ...quando(e) }))
      .sort((x, y) => y.em.localeCompare(x.em));
  };
  // retrato com mais de 1 h = worker parado: melhor nao mostrar numero velho
  type Fup = { vendedor_id: string; qtd: number; mais_antigo_dias: number | null; dias_regra: number | null; calculado_em: string; leads?: { nome: string; desde: string | null; dias: number; sem_resposta: boolean }[] | null };
  const quandoBR = (iso: string | null) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)).replace(",", "") : "—");
  const fups = new Map(((rFup.error ? [] : rFup.data ?? []) as Fup[]).filter((f) => Date.now() - Date.parse(f.calculado_em) < 3600_000).map((f) => [f.vendedor_id, f]));
  // meta de follow-ups = MAXIMO de atrasados por pessoa (Configuracoes; pedido da gestao 11/12/2026, o foco do time)
  const metaFup = cfg.meta_followups_max != null ? n(cfg.meta_followups_max) : null;
  const hist = new Map(((rHist.error ? [] : rHist.data ?? []) as { vendedor_id: string; dia: string; qtd: number }[]).map((h) => [`${h.vendedor_id}|${h.dia}`, n(h.qtd)]));
  const dias14 = Array.from({ length: 14 }, (_, i) => somaDias(hojeReal, i - 13));
  // hoje vale o retrato de agora (o mesmo numero do quadro); os outros dias, o ultimo calculo do dia
  const serieFup = (id: string, f: Fup) => rHist.error ? undefined
    : dias14.map((d) => ({ data: ddmm(d), qtd: d === hojeReal ? n(f.qtd) : hist.get(`${id}|${d}`) ?? null }));
  const followupsDe = (id: string) => { const f = fups.get(id); return f ? { qtd: n(f.qtd), maisAntigo: f.mais_antigo_dias, dias: n(f.dias_regra ?? cfg.followup_alerta_d ?? 6), meta: metaFup, serie: serieFup(id, f),
    ...(Array.isArray(f.leads) ? { lista: f.leads.map((l) => ({ nome: l.nome, quando: quandoBR(l.desde), dias: n(l.dias), semResposta: !!l.sem_resposta, em: l.desde ?? "" })) } : {}) } : null; };
  const pessoa = (p: Perfil, tipo: "sdr" | "closer"): Pessoa => {
    const vs = vendas.filter((v) => v.vendedorId === p.id), t = somaDe(p.id);
    return {
      id: p.id, nome: p.nome, sigla: sigla(p.nome), foto: p.foto_url, tipo,
      conversas: tipo === "sdr" ? { v: t.respostas, meta: metaConv(p.id) } : null,
      marcacoes: tipo === "sdr" ? { v: t.marcacoes, meta: metaMarc(p.id), lista: listaInscricoes(p.id) } : null,
      vendasValor: vs.reduce((s, v) => s + (v.valor ?? 0), 0), vendasN: vs.length,
      ligacoes: tipo === "sdr" && !ehSdr2(p) ? { v: t.atendidas, total: t.ligacoes, meta: metaLig(p.id) } : null,
      taxa: tipo === "sdr" && !ehSdr2(p) && pessoasDe ? { inscricoes: t.marcacoes, pessoas: pessoasDe.get(p.id) ?? 0, meta: metaTaxa } : null,
      // meta das agendadas = a mesma das realizadas (Configuracoes: reunioes por dia util), ate ter meta propria
      agendadas: tipo === "closer" && etapas ? { v: noFunil(p.id, "reuniao_de_diagnostico"), meta: metaReunDia ? metaReun(p.id, "reuniao_de_diagnostico") : null, lista: listaReunioes(p.id, "reuniao_de_diagnostico") } : null,
      reunioes: tipo === "closer" && etapas && metaReunDia ? { v: noFunil(p.id, reuniaoCloser), meta: metaReun(p.id, reuniaoCloser), lista: listaReunioes(p.id) } : null,
      // SDR 2 (Wyllyanne, pedido da gestao 07/12/2026): cartoes que entraram em cada etapa do funil Workshop (presenca, agendadas e
      // realizadas: de todos os responsaveis; entrou na etapa, conta para ela. Gestao, 08/12/2026: so a inscricao do SDR 1 vai pelo responsavel)
      // no periodo, cada cartao uma vez; no lugar das vendas pagas
      sdr2: tipo === "sdr" && ehSdr2(p) && etapas ? {
        presenca: { v: noFunil(null, ETAPA_PRESENCA), meta: metaSdr2("presenca", ETAPA_PRESENCA), lista: listaReunioes(null, ETAPA_PRESENCA) },
        agendadas: { v: noFunil(null, ETAPA_AGENDADO, true), meta: metaSdr2("agendadas", ETAPA_AGENDADO, true), lista: listaReunioes(null, ETAPA_AGENDADO, true) },
        realizadas: { v: noFunil(null, realizadoWorkshop), meta: metaSdr2("realizadas", realizadoWorkshop), lista: listaReunioes(null, realizadoWorkshop) },
      } : null,
      followups: followupsDe(p.id), // SDR e closer: mesma regra (retrato do worker)
      // SDR e closer: leads dele sem retorno ha mais de 15 min (mesma conta do quadro do time), da espera mais longa para a mais curta
      semRetorno: semLista ? { qtd: semLista.filter((c) => c.vendedor_id === p.id).length, lista: semLista.filter((c) => c.vendedor_id === p.id).slice(0, 100).map(itemSem) } : null,
    };
  };

  // ---- quadros pequenos (so os que tem dado) ----
  const sla = n(cfg.sla_primeira_resposta_min ?? 15);
  const pri = tempos.filter((t) => t.primeira_resposta_seg != null);
  const priMedia = pri.length ? pri.reduce((s, t) => s + n(t.primeira_resposta_seg), 0) / pri.length : null;
  const comMedio = tempos.filter((t) => t.tempo_medio_resposta_seg != null && n(t.respostas_sdr) > 0);
  const pesoMedio = comMedio.reduce((s, t) => s + n(t.respostas_sdr), 0);
  const medio = pesoMedio ? comMedio.reduce((s, t) => s + n(t.tempo_medio_resposta_seg) * n(t.respostas_sdr), 0) / pesoMedio : null;
  const tot = linhas.reduce((t, l) => ({ aud: t.aud + n(l.auditadas), nota: t.nota + n(l.nota_soma), lig: t.lig + n(l.ligacoes), atend: t.atend + n(l.ligacoes_atendidas) }), { aud: 0, nota: 0, lig: 0, atend: 0 });
  const sdrLinhas = linhas.filter((l) => sdrIds.has(l.vendedor_id));
  // inscricoes do time (03/12/2026): ate 24/11 a soma dos SDRs; desde 25/11 TODAS as inscricoes do CRM (cada uma e do responsavel
  // do cartao; a de quem nao e SDR, ou de cartao sem responsavel do time, nao vai para nenhum quadro mas entra no total)
  const conversasTime = sdrLinhas.reduce((s, l) => s + n(l.respostas), 0);
  const marcacoesTime = sdrs.reduce((s, p) => s + linhas.filter((l) => l.vendedor_id === p.id && l.dia < INSCRICOES_CRM_DESDE).reduce((t, l) => t + n(l.workshop), 0), 0)
    + inscritosCrm.length;
  type Sem = { vendedor_id: string; contato: string; contato_nome: string | null; ultima_msg_em: string; texto: string | null };
  const fim8 = (t: unknown) => String(t ?? "").replace(/\D/g, "").slice(-8);
  const interno = new Set(((rInterno.data ?? []) as { telefone: string | null }[]).map((c) => fim8(c.telefone)).filter((t) => t.length === 8));
  const semLista = rSem.error ? null : ((rSem.data ?? []) as Sem[]).filter((c) => ids.has(c.vendedor_id) && !interno.has(fim8(c.contato)));
  const semRetorno = semLista ? semLista.length : null;
  const espera = (iso: string) => {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (min < 60) return `${min} min`;
    if (min < 1440) return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
    const d = Math.floor(min / 1440);
    return `${d} dia${d === 1 ? "" : "s"}`;
  };
  // ja vem da mais antiga para a mais nova
  const itemSem = (c: Sem) => ({ cliente: c.contato_nome || c.contato || "Cliente sem nome", vendedor: nomeDe.get(c.vendedor_id) ?? null,
    quando: quandoBR(c.ultima_msg_em), espera: espera(c.ultima_msg_em), texto: String(c.texto ?? "").replace(/\s+/g, " ").trim().slice(0, 140), em: c.ultima_msg_em });
  // modal do quadro do time: as 100 esperas mais longas (o numero do quadro e o total)
  const listaSem = (semLista ?? []).slice(0, 100).map(itemSem);
  // quadros do time: meta = soma das metas dos SDRs; no periodo de um dia, a meta do dia que compensa (antes = feito do time no mes)
  const contraMeta = (v: number, metaDia: number, antes: number | null): Kpi => {
    if (!metaDia || !sdrs.length) return { valor: inteiro(v), sub: "sem SDR cadastrado", tom: "neutro" };
    const meta = metaPeriodo(metaDia * sdrs.length, antes);
    const pct = meta > 0 ? (v / meta) * 100 : 100, dif = pct - ritmoPct;
    return { valor: inteiro(v), sub: `de ${inteiro(meta)}${umDia && antes != null ? " (meta do dia)" : ""} · ${meta > 0 ? `${Math.round(pct)}% da meta` : "meta do mês já batida"}`, tom: tomPorDiferenca(dif), selo: seloFalta(v, meta, ritmoPct), pct: Math.min(pct, 999) };
  };
  const conversasAntes = linhasAntes && linhasAntes.filter((l) => sdrIds.has(l.vendedor_id)).reduce((s, l) => s + n(l.respostas), 0);
  const marcacoesAntes = linhasAntes && inscritosAntes && sdrs.reduce((s, p) => s + linhasAntes.filter((l) => l.vendedor_id === p.id && l.dia < INSCRICOES_CRM_DESDE).reduce((t, l) => t + n(l.workshop), 0), 0) + inscritosAntes.length;
  const metaInscricoesTime = metaMarcDia && sdrs.length ? metaPeriodo(metaMarcDia * sdrs.length, marcacoesAntes) : 0;
  const kpis: VisaoGeralDados["kpis"] = {
    semretorno: semRetorno === null ? { valor: null, sub: "não foi possível ler agora", tom: "neutro" }
      : { valor: semRetorno >= 500 ? "500+" : String(semRetorno), sub: "esperando resposta agora (mais de 15 min) · conversas dos últimos 30 dias", tom: semRetorno > 0 ? "bad" : "ok", lista: listaSem },
    primeira: priMedia === null ? { valor: null, sub: "sem conversas auditadas no período", tom: "neutro" }
      : { valor: duracao(priMedia), sub: "média do período", tom: priMedia / 60 <= sla ? "ok" : "bad", selo: priMedia / 60 <= sla ? `dentro de ${sla} min` : `acima de ${sla} min` },
    nota: tot.aud ? { valor: nota(tot.nota / tot.aud), sub: `${inteiro(tot.aud)} auditadas no período`, tom: tot.nota / tot.aud >= 7 ? "ok" : tot.nota / tot.aud >= 4 ? "warn" : "bad" } : { valor: null, sub: "sem auditorias no período", tom: "neutro" },
    tempo_medio: medio === null ? { valor: null, sub: "sem conversas auditadas no período", tom: "neutro" }
      : { valor: duracao(medio), sub: "a cada vez que o lead escreve · média do período", tom: medio <= 300 ? "ok" : medio <= 1800 ? "warn" : "bad" },
    ligacoes: { valor: inteiro(tot.atend), sub: `de ${inteiro(tot.lig)} ligações no período`, tom: "neutro" },
    conversas_time: contraMeta(conversasTime, metaConvDia, conversasAntes),
    // clicar abre todas as inscricoes do time: CRM desde 25/11 (de qualquer responsavel) + conversa dos SDRs ate 24/11
    marcacoes_time: { ...contraMeta(marcacoesTime, metaMarcDia, marcacoesAntes), inscricoes: [
      ...inscritosCrm.map((r) => ({ cliente: r.cliente || "—", dia: r.data,
        detalhe: `${(r.vendedorId && nomeDe.get(r.vendedorId)) || "sem SDR"} · CRM${r.cortesia ? " · cortesia" : ""}${r.movidoPor ? ` · por ${r.movidoPor}` : ""}` })),
      ...(insConversa ?? []).filter((a) => sdrIds.has(a.vendedor_id)).map((a) => ({ cliente: a.cliente || "—", dia: a.dia, detalhe: `${nomeDe.get(a.vendedor_id) ?? "—"} · Conversa` })),
    ].sort((x, y) => y.dia.localeCompare(x.dia)).map(({ dia, ...r }) => ({ ...r, data: ddmm(dia), em: dia })) },
    convites: { valor: inteiro(resultados.convites.filter((id) => ids.has(id)).length), sub: "cupom 100%, Carbone ou cortesia · R$ 0", tom: "neutro" },
  };

  // conversao do workshop = vendas fechadas / quem veio ao workshop, no periodo do filtro. Workshop nao entra: e a entrada.
  // So conta de 24/11 em diante (antes disso o CRM da Weevo nao tem a presenca no workshop): cartoes que entraram em
  // "Venda fechada" (Ganho do funil Vendas) / cartoes que entraram em "Veio ao workshop" (funil Workshop).
  // Periodo todo antes de 24/11: null (o card avisa que a conversao comeca em 24/11).
  const ALTOS = ["imersao", "incompany", "plataforma"];
  // venda de numero que o Cabueta nao acompanha (ex.: o do Rai, CEO) so entra na conversao se o Closer/SDR do negocio for do time
  const fechadas = vendas.filter((v) => v.data >= REGRA_ETAPAS_DESDE && v.etapa === "venda_fechada" && (!v.naoAcompanhada || (v.vendedorId != null && ids.has(v.vendedorId))));
  // cada produto vendido e uma venda (pedido da gestao, 09/12/2026): negocio com Imersao + Plataforma conta 2 vendas fechadas.
  // Cada produto do negocio ja e uma linha propria de Resultados (chave "c:<negocio>#<n>"). Workshop nao entra: e a entrada.
  const vendidas = fechadas.filter((v) => v.produto !== "workshop");
  const conversao = rPres.error || hoje < REGRA_ETAPAS_DESDE ? null : {
    presentes: new Set(((rPres.data ?? []) as { conversa_id: string }[]).map((e) => e.conversa_id)).size,
    total: vendidas.length,
    produtos: ALTOS.map((produto) => ({ produto, vendas: vendidas.filter((v) => v.produto === produto).length })),
  };

  // ---- Workshop -> fechamento (quadro "conversao_total"; ate 11/12/2026 era vendas fechadas / leads novos) ----
  // Documento de indicadores da gestao (11/12/2026): a conversao que importa e workshop -> fechamento, meta acima de 35%. Clicar abre
  // as duas passagens: workshop -> reuniao (meta acima de 70%) e reuniao -> fechamento (acima de 50%). Cada etapa conta quem ENTROU
  // nela no periodo (nao acompanha as mesmas pessoas do workshop ate a venda). Mesmos numeros da conversao do workshop do closer.
  const META_WS_FECHAMENTO = 35;
  const realizadasFunil = etapas ? noFunil(null, reuniaoCloser) : null;
  const funil = [
    { etapa: "Vieram ao workshop", n: conversao?.presentes ?? null, obs: "etapa Veio ao workshop" },
    { etapa: "Reunião realizada", n: realizadasFunil, obs: "etapa Diagnóstico realizado (ou pulou direto para Proposta, Negociação ou Ganho) · meta: mais de 70% de quem veio" },
    { etapa: "Vendas fechadas", n: conversao?.total ?? null, obs: "etapa Venda fechada, só do time, cada produto conta 1 · meta: mais de 50% das reuniões" },
  ];
  const pctWs = conversao && conversao.presentes > 0 ? Math.round((conversao.total / conversao.presentes) * 100) : null;
  kpis.conversao_total = !conversao ? { valor: null, sub: hoje < REGRA_ETAPAS_DESDE ? "a conversão do workshop começa a contar em 24/11" : "não foi possível ler agora", tom: "neutro", funil }
    : pctWs == null ? { valor: null, sub: `ninguém veio ao workshop no período ainda · meta ${META_WS_FECHAMENTO}%`, tom: "neutro", funil }
    : { valor: `${pctWs}%`, sub: `${inteiro(conversao.total)} venda${conversao.total === 1 ? "" : "s"} de ${inteiro(conversao.presentes)} que vieram ao workshop · meta ${META_WS_FECHAMENTO}%`,
        tom: pctWs >= META_WS_FECHAMENTO ? "ok" : "warn", funil };

  return {
    demo: false,
    atualizadoEm: horaBR(),
    periodo: { p: periodo.p, de: ini, ate: hoje, mensal, rotulo: periodo.rotulo, intervalo: mensal ? `01 a ${fim.slice(8)}/${fim.slice(5, 7)}` : ini === hoje ? ddmm(ini) : `${ddmm(ini)} a ${ddmm(hoje)}`, diaUtil, diasUteisMes },
    fat: { real: acc, meta: mensal ? metaMes : metaDia && metaDia.valor > 0 ? metaDia.valor : null, metaDia, metaHoje, serie, datasUteis: diasEntre(ini, fim).filter(util).map(ddmm),
      porProduto: ORDEM_PRODUTOS.map((produto) => {
        // quantidade: vendas + cortesias do workshop (R$ 0, desde 24/11); valor: so o que soma no faturamento
        const l = noTime.filter((v) => (v.produto ?? "outro") === produto);
        const lista = l.map((v) => ({ cliente: v.cliente || "Cliente sem nome", empresa: v.empresa, vendedor: v.vendedorId ? nomeDe.get(v.vendedorId) ?? null : null, data: ddmm(v.data), em: String(v.data ?? ""), valor: v.valor ?? 0, ...(v.cortesia ? { cortesia: true } : {}) }))
          .sort((a, b) => b.valor - a.valor);
        return { produto, valor: l.reduce((t, v) => t + (v.valor ?? 0), 0), n: l.length, vendas: lista };
      }).filter((x) => x.n > 0).sort((a, b) => b.valor - a.valor) }, // do produto que mais vendeu para o que menos vendeu
    conversao,
    pessoas: [...sdrs.map((p) => pessoa(p, "sdr")), ...closers.map((p) => pessoa(p, "closer"))],
    quadros: resolverQuadros(cfg.tv_quadros),
    kpis,
    totais: { inscricoes: marcacoesTime, metaInscricoes: metaInscricoesTime, ligacoes: tot.lig, ligacoesAtendidas: tot.atend },
  };
}
