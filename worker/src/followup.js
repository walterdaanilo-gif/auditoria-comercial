import { ativo, textoDe } from "./modelos.js";
import { addDays, today } from "./config.js";
import { enviarWhatsApp } from "./envio.js";
import { carregarRegras, chaveTelefone } from "./auditor.js";
import { destinoResumo, mandar } from "./relatorio.js";

const SITE = (process.env.SITE_URL || "https://auditoria-comercial-omega.vercel.app").replace(/\/$/, "");
const ASSUNTO = { interesse_workshop: "interesse no workshop", interesse_imersao: "interesse na imersão", reuniao_imersao: "reunião de imersão", reuniao_implementacao: "reunião de implementação" };
const fone = t => { const m = String(t || "").match(/^55(\d{2})(\d{4,5})(\d{4})$/); return m ? `(${m[1]}) ${m[2]}-${m[3]}` : null; };
const digitos = t => String(t || "").replace(/\D/g, "");
const MAX_LISTA = 25;
// notas internas do CRM contam como contato do time nos follow-ups a partir deste dia (pedido da gestao, 24/11/2026)
export const NOTAS_DESDE = "2026-11-24T00:00:00-03:00";
// notas internas escritas pelo usuario do CRM do Marcio (gestao: revisao de carteira, troca de responsavel, testes) NAO contam
// como contato com o cliente (pedido da gestao, 30/11/2026). Id do usuario no CRM Q5 (autor_crm_id das notas).
export const NOTAS_AUTORES_FORA = new Set(["961cc3ad-046f-4fab-8a16-0d09c0959b75"]);
export const encerradoNoCrm = status => /_(perdido|ganho)$/.test(String(status || ""));
// Follow-up atrasado so conta para cartao DENTRO de um funil de venda do CRM, em etapa ainda aberta (pedido da gestao, 03/12/2026):
//   SDR    -> funil Workshop (interessado no workshop, inscrito = "waiting", no-show, veio ao workshop, reagendado...)
//   Closer -> funil Vendas (custom_vendas_2_*: entrada, diagnostico, proposta, negociacao...)
// Cartao solto (open, pending, resolved, closed), de outro funil (Interno, Pos-vendas, Plataforma...) ou em Perdido/Ganho fica de fora.
export const etapaDoFunilDeFollowUp = (status, funcao) => {
  const s = String(status || "");
  if (!s || encerradoNoCrm(s)) return false;
  return funcao === "closer" ? /^custom_vendas_2_/.test(s) : (s === "waiting" || /^custom_.*workshop/.test(s));
};

// Clientes potenciais sem follow-up: a ultima mensagem DO VENDEDOR (WhatsApp ou historico do CRM) tem N dias ou mais
// (ou o lead escreveu ha N dias e nunca teve resposta). Desde 03/12/2026 so conta o lead cujo cartao esta numa etapa ABERTA
// do funil certo: SDR no funil Workshop, Closer no funil Vendas (etapaDoFunilDeFollowUp). Cartao solto, de outro funil, em
// Perdido ou Ganho (ex.: custom_vendas_2_perdido), venda fechada e numeros ignorados ficam de fora.
// Um lead = vendedor + telefone (DDD + 8 digitos), juntando WhatsApp e CRM.
export async function leadsParados(db, R, { agora = Date.now() } = {}) {
  const s = R.bruto, dias = s.followup_alerta_d ?? 6;
  const desde = addDays(today(), -(s.followup_limite_d ?? 30));
  const convs = (await db.selectAll("conversas", { select: "id,vendedor_id,contato,telefone,contato_nome,ultima_msg_em,data,canal,nao_auditar", filters: { data: `gte.${desde}`, canal: "neq.importada", ...(s.org_id ? { org_id: `eq.${s.org_id}` } : {}) } }))
    .filter(c => !c.nao_auditar && !R.ignorados.has(chaveTelefone(c.telefone || c.contato)));
  const ids = convs.map(c => c.id);
  const auds = new Map(), ultVend = new Map(), primCli = new Map();
  for (let i = 0; i < ids.length; i += 150) {
    const lote = `in.(${ids.slice(i, i + 150).join(",")})`;
    for (const a of await db.select("auditorias", { select: "conversa_id,oportunidade,oportunidade_tipo,agendou,tipo_agendamento,venda", filters: { conversa_id: lote } })) auds.set(a.conversa_id, a);
    for (const m of await db.selectAll("mensagens", { select: "conversa_id,remetente,enviada_em", filters: { conversa_id: lote } })) {
      if (m.remetente === "vendedor") { if (!ultVend.has(m.conversa_id) || m.enviada_em > ultVend.get(m.conversa_id)) ultVend.set(m.conversa_id, m.enviada_em); }
      else if (!primCli.has(m.conversa_id) || m.enviada_em < primCli.get(m.conversa_id)) primCli.set(m.conversa_id, m.enviada_em);
    }
  }
  // status do CRM Q5 por lead (mesmos numeros do WhatsApp)
  // ultima mensagem de QUALQUER pessoa da equipe para cada cliente (outro vendedor, outro numero ou conversa do CRM):
  // se alguem do time ja falou com o cliente, ele nao esta sem follow-up
  const equipe = new Map();
  const viu = (fone, quando) => { if (fone && quando && (!equipe.has(fone) || quando > equipe.get(fone))) equipe.set(fone, quando); };
  const cardCrm = new Map(); // conversa do CRM -> telefone
  // dono ATUAL do lead = vendedor do cartao do CRM mais recente daquele telefone (null = cartao sem vendedor). Com os SDRs no
  // mesmo numero o cartao e do responsavel (01/12/2026): o lead que passou do Daniel para a Wyllyanne sai do Daniel mesmo com
  // as conversas antigas dele, e cartao sem responsavel do time nao conta para ninguem.
  // etapa ATUAL do lead = etapa do mesmo cartao mais recente (o que decide o dono): so ela diz em que funil o lead esta hoje
  const donoAtual = new Map(), cartaoMaisNovo = new Map(), etapaAtual = new Map();
  for (const c of await db.selectAll("crm_conversas", { select: "id,org_id,vendedor_id,telefone,status,ultima_msg_sdr_em,ultima_msg_em" })) {
    if (c.telefone && (!s.org_id || c.org_id === s.org_id)) {
      const f = chaveTelefone(digitos(c.telefone));
      if (!cartaoMaisNovo.has(f) || (c.ultima_msg_em || "") > cartaoMaisNovo.get(f)) { cartaoMaisNovo.set(f, c.ultima_msg_em || ""); donoAtual.set(f, c.vendedor_id || null); etapaAtual.set(f, c.status); }
    }
    if (c.telefone) { cardCrm.set(c.id, { fone: chaveTelefone(digitos(c.telefone)) }); viu(cardCrm.get(c.id).fone, c.ultima_msg_sdr_em); }
  }
  // nota interna no CRM conta como contato do time SO para os follow-ups atrasados (pedido da gestao, 24/11/2026):
  // o vendedor registrou que tratou o cliente (ex.: falou por ligacao). Nas outras contas a nota continua fora.
  // Vale qualquer nota interna (de qualquer pessoa), mas so as de 24/11 em diante: as notas automaticas da limpeza do funil
  // de 23/11 ficam de fora.
  for (const m of (await db.selectAll("crm_mensagens", { select: "conversa_id,enviada_em,autor_crm_id", filters: { nota_interna: "is.true", apagada_em: "is.null", enviada_em: `gte.${NOTAS_DESDE}` } })).filter(m => !NOTAS_AUTORES_FORA.has(m.autor_crm_id)))
    viu(cardCrm.get(m.conversa_id)?.fone, m.enviada_em);
  // ligacao ATENDIDA (feita ou recebida pelo time, registrada no Cabueta) tambem conta como contato (pedido da gestao, 25/11/2026).
  // Ligacao nao atendida nao conta: foi so tentativa.
  for (const l of await db.selectAll("ligacoes", { select: "contato,iniciada_em", filters: { atendida: "is.true", iniciada_em: `gte.${desde}T00:00:00-03:00`, ...(s.org_id ? { org_id: `eq.${s.org_id}` } : {}) } }))
    if (l.contato) viu(chaveTelefone(digitos(l.contato)), l.iniciada_em);
  for (const c of convs) viu(c.telefone ? chaveTelefone(c.telefone) : c.contato, ultVend.get(c.id));

  const leads = new Map();
  for (const c of convs) {
    const chave = c.telefone ? chaveTelefone(c.telefone) : c.contato;
    const atual = donoAtual.get(chave); // undefined = sem cartao no CRM (fica com o vendedor da conversa)
    if (atual === null) continue; // cartao do CRM sem vendedor do time: nao conta para ninguem
    const vend = atual ?? c.vendedor_id;
    const k = `${vend}|${chave}`;
    const l = leads.get(k) || { vendedor_id: vend, lead: chave, telefone: c.telefone, nome: null, ultimaVendedor: null, primeiraCliente: null, ultimaConversa: null, conversaId: null, negociacao: false, fechado: false, assunto: null };
    const a = auds.get(c.id);
    if (a?.venda) l.fechado = true;
    if (a && !a.venda && (a.oportunidade || a.agendou)) { l.negociacao = true; l.assunto = ASSUNTO[a.oportunidade_tipo] || (a.tipo_agendamento === "workshop" ? "vaga no workshop" : l.assunto); }
    const uv = ultVend.get(c.id), pc = primCli.get(c.id);
    if (uv && (!l.ultimaVendedor || uv > l.ultimaVendedor)) l.ultimaVendedor = uv;
    if (pc && (!l.primeiraCliente || pc < l.primeiraCliente)) l.primeiraCliente = pc;
    if (!l.ultimaConversa || c.ultima_msg_em > l.ultimaConversa) { l.ultimaConversa = c.ultima_msg_em; l.conversaId = c.id; }
    l.nome = c.contato_nome || l.nome;
    l.telefone = c.telefone || l.telefone;
    leads.set(k, l);
  }
  const limite = agora - dias * 86400_000;
  return [...leads.values()].map(l => {
    const status = etapaAtual.get(l.lead);
    const potencial = !l.fechado && etapaDoFunilDeFollowUp(status, R.funcao.get(l.vendedor_id));
    // conta desde a ultima mensagem de alguem da equipe para o cliente; ninguem falou: desde que o lead escreveu
    const daEquipe = equipe.get(l.lead) || null;
    const ultimaDoTime = [l.ultimaVendedor, daEquipe].filter(Boolean).sort().pop() || null;
    const desdeQuando = ultimaDoTime || l.primeiraCliente;
    return { ...l, potencial, desdeQuando, semResposta: !ultimaDoTime, assunto: l.assunto || (status === "custom_presente_no_workshop" ? "presente no workshop" : status === "custom_interessado_na_imersao" ? "interessado na imersão" : null) };
  }).filter(l => l.potencial && l.desdeQuando && Date.parse(l.desdeQuando) <= limite)
    .map(l => ({ ...l, dias: Math.floor((agora - Date.parse(l.desdeQuando)) / 86400_000) }))
    .sort((a, b) => b.dias - a.dias);
}

const nomeLead = l => l.nome || (fone(l.telefone) ? `+55 ${fone(l.telefone)}` : "Lead sem nome");
const itemLead = l => `• ${nomeLead(l)}${l.nome && fone(l.telefone) ? ` · ${fone(l.telefone)}` : ""} · ${l.semResposta ? `lead sem resposta há ${l.dias} dias` : `${l.dias} dias sem follow-up`}${l.assunto ? ` · ${l.assunto}` : ""}\n  ${SITE}/conversas/${l.conversaId}`;

// Para o proprio vendedor (WhatsApp e notificacao no sistema)
export function textoVendedor(nome, lista, dias, modelos) {
  const mostra = lista.slice(0, MAX_LISTA);
  const vars = { nome: String(nome).split(" ")[0], quantidade: lista.length, dias, lista: [...mostra.map(itemLead), ...(lista.length > mostra.length ? [`...e mais ${lista.length - mostra.length} no sistema.`] : [])].join("\n") };
  return textoDe(modelos, "followup_vendedor", vars, () => [
    `⏰ *FOLLOW-UP ATRASADO*`, ``,
    `Oi, ${String(nome).split(" ")[0]}! ${lista.length === 1 ? "Esse cliente potencial está" : `Esses ${lista.length} clientes potenciais estão`} há ${dias} dias ou mais sem uma mensagem sua:`, ``,
    ...mostra.map(itemLead),
    ...(lista.length > mostra.length ? [``, `...e mais ${lista.length - mostra.length} no sistema.`] : []), ``,
    `Bora retomar hoje, antes que esfriem! 💪 A gestão também foi avisada.`,
  ].join("\n"));
}

// Para a gestao: o erro de cada vendedor, com a lista de leads (em Mensagens da para trocar pela versao curta, so a contagem)
export function textoGestao(porVendedor, nomes, funcao, dias, modelos) {
  const total = [...porVendedor.values()].reduce((n, l) => n + l.length, 0);
  const blocos = [...porVendedor].map(([v, ls]) => [
    `*${nomes.get(v) || "Vendedor"} (${funcao.get(v) === "closer" ? "Closer" : "SDR"})*: ${ls.length} ${ls.length === 1 ? "lead" : "leads"} sem follow-up`,
    ...ls.slice(0, 10).map(itemLead),
    ...(ls.length > 10 ? [`  ...e mais ${ls.length - 10} no sistema`] : []),
  ].join("\n"));
  const vars = {
    dias, quantidade: total, detalhes: blocos.join("\n\n"),
    por_vendedor: [...porVendedor].map(([v, ls]) => `${String(nomes.get(v) || "Vendedor").split(" ")[0]}: ${ls.length} ${ls.length === 1 ? "lead" : "leads"}`).join(" · "),
    link: `👉 ${SITE}/conversas?aba=todas&p=30`,
  };
  return textoDe(modelos, "followup_gestao", vars, () => [
    `⚠️ *ERRO DE FOLLOW-UP*`, ``,
    `${total === 1 ? "Um cliente potencial ficou" : `${total} clientes potenciais ficaram`} ${dias} dias ou mais sem follow-up do vendedor:`, ``,
    blocos.join("\n\n"), ``,
    `Os vendedores já foram avisados no WhatsApp e no sistema.`,
  ].join("\n"));
}

// Retrato dos follow-ups atrasados por vendedor (tabela followups_atrasados), para a TV so ler: a conta e pesada demais
// para rodar a cada recarga da tela. Mesma regra do aviso (leadsParados). No maximo a cada 10 min (ou na hora, pelo Atualizar da TV); troca o retrato inteiro.
export const RETRATO_MIN = 10; // retrato a cada 10 min (o ciclo do pg_cron roda a cada 5); o Atualizar da TV forca na hora
const RETRATO_LISTA = 100; // no maximo 100 clientes por vendedor na lista da TV
export async function fotografarFollowups(db, { agora = Date.now(), forcar = false } = {}) {
  const [ult] = await db.select("followups_atrasados", { select: "calculado_em", order: "calculado_em.desc", limit: 1 });
  if (!forcar && ult && agora - Date.parse(ult.calculado_em) < (RETRATO_MIN - 1) * 60_000) return "retrato recente"; // 1 min de folga para o relogio do laco
  const R = await carregarRegras(db);
  const porVendedor = new Map();
  for (const l of await leadsParados(db, R, { agora })) {
    const v = porVendedor.get(l.vendedor_id) || { qtd: 0, dias: 0, leads: [] };
    // lista para a TV (clicar no quadro): quem e e desde quando (ja vem do mais parado para o menos)
    if (v.leads.length < RETRATO_LISTA) v.leads.push({ nome: nomeLead(l), desde: l.desdeQuando, dias: l.dias, sem_resposta: !!l.semResposta });
    porVendedor.set(l.vendedor_id, { qtd: v.qtd + 1, dias: Math.max(v.dias, l.dias), leads: v.leads });
  }
  const em = new Date(agora).toISOString();
  // vendedor sem lead parado tambem ganha linha (qtd 0): a TV distingue "zero" de "ainda nao calculado"
  const vendedores = new Set([...R.nomes.keys(), ...porVendedor.keys()]);
  const linhas = [...vendedores].filter(Boolean).map(v => ({ vendedor_id: v, org_id: R.bruto.org_id ?? null, qtd: porVendedor.get(v)?.qtd ?? 0, mais_antigo_dias: porVendedor.get(v)?.dias ?? null, dias_regra: R.bruto.followup_alerta_d ?? 6, calculado_em: em }));
  if (linhas.length) {
    // com a lista (coluna "leads", supabase/followups_atrasados_leads.sql); banco sem a coluna: grava so a quantidade
    try { await db.insert("followups_atrasados", linhas.map(x => ({ ...x, leads: porVendedor.get(x.vendedor_id)?.leads ?? [] })), { onConflict: "vendedor_id", returning: false }); }
    catch (e) {
      if (!/leads/.test(String(e?.message))) throw e;
      await db.insert("followups_atrasados", linhas, { onConflict: "vendedor_id", returning: false });
    }
  }
  await db.delete("followups_atrasados", { calculado_em: `lt.${em}` }); // quem saiu do time
  return `${[...porVendedor.values()].reduce((t, v) => t + v.qtd, 0)} leads parados em ${porVendedor.size} vendedores`;
}

// Junto com o resumo da manha. Cada lead entra uma vez por periodo sem follow-up (a chave inclui a ultima mensagem do vendedor).
export async function avisarFollowups(db, { envio = enviarWhatsApp, agora = Date.now() } = {}) {
  const R = await carregarRegras(db);
  const s = R.bruto;
  if (s.alerta_followup === false) return "follow-up desligado";
  const dias = s.followup_alerta_d ?? 6;
  const ja = new Set((await db.selectAll("followups_avisados", { select: "vendedor_id,lead,ultima_msg_em" })).map(f => `${f.vendedor_id}|${f.lead}|${Date.parse(f.ultima_msg_em)}`));
  const novos = (await leadsParados(db, R, { agora })).filter(l => !ja.has(`${l.vendedor_id}|${l.lead}|${Date.parse(l.desdeQuando)}`));
  if (!novos.length) return "nenhum lead parado novo";
  const porVendedor = new Map();
  for (const l of novos) porVendedor.set(l.vendedor_id, [...(porVendedor.get(l.vendedor_id) || []), l]);

  const [insts, gestores] = await Promise.all([
    db.select("instancias_whatsapp", { select: "vendedor_id,numero" }),
    db.select("profiles", { select: "id", filters: { papel: "in.(admin,gestor)", ativo: "eq.true" } }),
  ]);
  const numeroDe = new Map(insts.filter(i => i.numero).map(i => [i.vendedor_id, i.numero]));
  const res = [];
  // 1) cada vendedor: notificacao no sistema + WhatsApp no proprio numero
  for (const [v, ls] of porVendedor) {
    const nome = R.nomes.get(v) || "vendedor";
    await db.insert("notificacoes", [{ para: v, tipo: "aviso", categoria: "followup", titulo: `Follow-up atrasado: ${ls.length} ${ls.length === 1 ? "cliente" : "clientes"} há ${dias}+ dias sem mensagem sua`, texto: ls.slice(0, MAX_LISTA).map(l => `${nomeLead(l)} · ${l.dias} dias`).join("\n"), link: `/conversas?v=${v}&aba=todas&p=30` }], { returning: false });
    if (s.instancia_envio_id && numeroDe.get(v) && ativo(R.modelos, "followup_vendedor")) {
      try { await envio(db, s.instancia_envio_id, numeroDe.get(v), textoVendedor(nome, ls, dias, R.modelos)); res.push(`${nome}: WhatsApp ok`); }
      catch (e) { console.error(`[followup] WhatsApp de ${nome}:`, e.message); res.push(`${nome}: WhatsApp falhou`); }
    }
  }
  // 2) gestao: WhatsApp de alerta + notificacao no sistema
  const textoG = textoGestao(porVendedor, R.nomes, R.funcao, dias, R.modelos);
  await db.insert("notificacoes", gestores.map(g => ({ para: g.id, tipo: "aviso", categoria: "followup", titulo: `Erro de follow-up: ${novos.length} clientes potenciais sem follow-up há ${dias}+ dias`, texto: [...porVendedor].map(([v, ls]) => `${R.nomes.get(v) || "Vendedor"}: ${ls.length}`).join(" · "), link: "/conversas?aba=todas&p=30" })), { returning: false });
  const dest = await destinoResumo(db, { ...s, resumo_ativo: true });
  const ok = dest.tels && ativo(R.modelos, "followup_gestao") ? await mandar(db, dest, textoG, envio, "followup") : 0;
  await db.insert("followups_avisados", novos.map(l => ({ vendedor_id: l.vendedor_id, lead: l.lead, ultima_msg_em: l.desdeQuando })), { onConflict: "vendedor_id,lead,ultima_msg_em", ignoreDuplicates: true, returning: false });
  return `${novos.length} leads sem follow-up · ${res.join(", ") || "sem WhatsApp do vendedor"} · gestao ${ok}/${dest.tels?.length ?? 0}`;
}
