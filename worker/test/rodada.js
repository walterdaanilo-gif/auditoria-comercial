// Dois turnos: 13h (resumo da manha + follow-up atrasado) e 19h (resumo da tarde e do dia). Cada rodada audita tudo o que mudou.
import assert from "node:assert/strict";
delete process.env.ANTHROPIC_API_KEY; process.env.TRANSCRIBE_API_KEY = "sk-teste";
const { fakeSupa } = await import("./fakeSupa.js");
const { cicloDeAuditoria } = await import("../src/ciclo.js");
const { today, addDays } = await import("../src/config.js");

const db = fakeSupa();
const SDR = "sdr-1", INST = "inst-1", ORG = "11111111-2222-3333-4444-555555555555", hoje = today(), ontem = addDays(hoje, -1);
db.tables.profiles = [{ id: SDR, nome: "Ruan", funcao: "sdr", papel: "vendedor", ativo: true }];
db.tables.audit_settings = [{ id: 1, org_id: ORG, auditoria_automatica: true, auditoria_parada_min: 120, rodada_final_hora: "19:00", rodada_final_ultima: null, resumo_manha_hora: "13:00", resumo_manha_ultima: null, alerta_followup: true, followup_alerta_d: 6, followup_limite_d: 30, historico_dias: 7, min_mensagens: 2,
  resumo_ativo: true, resumo_dias: [0, 1, 2, 3, 4, 5, 6], instancia_envio_id: "inst-walter", meta_sdr_contatos: 30, meta_sdr_marcacoes: 6 }];
db.tables.telefones_alerta = [{ telefone: "5584999990000", org_id: ORG }];
db.tables.worker_token = [{ id: 1, token: "chave-interna" }];
db.tables.criterios_rubrica = [{ rubrica: "sdr", chave: "conducao", nome: "Condução", descricao: "", peso: 100, ativo: true, posicao: 1 }];
for (const t of ["conversas", "mensagens", "auditorias", "notificacoes", "numeros_ignorados", "resumos_turno", "followups_avisados"]) db.tables[t] = [];
const conv = (id, data, ultima, textos) => {
  db.tables.conversas.push({ id, org_id: ORG, vendedor_id: SDR, instancia_id: INST, contato: "5584988887777", canal: "whatsapp", data, ultima_msg_em: ultima, auditar_agora: false });
  textos.forEach(([rem, texto], i) => db.tables.mensagens.push({ id: `${id}-${i}`, conversa_id: id, vendedor_id: SDR, remetente: rem, texto, tipo: "texto", enviada_em: new Date(Date.parse(ultima) - (textos.length - i) * 60_000).toISOString() }));
};
conv("ontem", ontem, `${ontem}T15:00:00-03:00`, [["vendedor", "Oi Ana, workshop quinta?"], ["cliente", "vou ver com meu sócio"]]);
const agora = new Date(Date.now() - 30 * 60_000).toISOString(); // parada so ha 30 min
conv("hoje", hoje, agora, [["vendedor", "Falou com o sócio?"], ["cliente", "Falei, pode inscrever, uso o cupom"]]);

const prompts = [];
const ia = async (_u, o) => { const b = JSON.parse(o.body); prompts.push(b.messages[1].content);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ notas: [{ criterio: "conducao", nota: 5 }], venda: { detectada: true, tipo: "workshop", cupom: true }, agendou: true, tipo_agendamento: "workshop" }) } }] }) }; };
// o painel (rota /api/resumo do site, os numeros da TV); null = fora do ar. O resumo so usa estes numeros, nunca as conversas.
let painel = null;
const pedidosPainel = [];
globalThis.fetch = async (u, o) => {
  if (!String(u).includes("/api/resumo")) return ia(u, o);
  pedidosPainel.push({ url: String(u), chave: o?.headers?.["x-worker-token"] });
  return painel ? { ok: true, status: 200, json: async () => ({ ok: true, ...painel }) } : { ok: false, status: 503, json: async () => ({ ok: false }) };
};
const pessoaSdr = (marcacoes, followups) => ({ id: SDR, nome: "Ruan", tipo: "sdr", marcacoes, metaMarcacoes: 6, reunioes: null, sdr2: null, followups, vendasValor: 0, vendasN: 0 });
const sdr2 = agendadas => ({ id: "sdr-2", nome: "Wyllyanne", tipo: "sdr", marcacoes: null, metaMarcacoes: null, reunioes: null, followups: null, vendasValor: 497, vendasN: 1,
  sdr2: { presenca: { v: 3, meta: null }, agendadas: { v: agendadas, meta: 2 }, realizadas: { v: 0, meta: null } } });

// lead em negociacao parado ha 8 dias (interesse na imersao, sem venda): entra no alerta de follow-up
const velho = addDays(hoje, -8);
db.tables.conversas.push({ id: "parado", org_id: ORG, vendedor_id: SDR, instancia_id: INST, contato: "5584911112222", telefone: "5584911112222", contato_nome: "Carla Dias", canal: "whatsapp", data: velho, ultima_msg_em: `${velho}T00:01:00-03:00`, auditar_agora: false });
db.tables.auditorias.push({ id: "a-parado", conversa_id: "parado", vendedor_id: SDR, oportunidade: true, oportunidade_tipo: "interesse_imersao", venda: false });
db.tables.mensagens.push({ id: "p1", conversa_id: "parado", vendedor_id: SDR, remetente: "cliente", texto: "quero saber da imersão", tipo: "texto", enviada_em: `${velho}T00:00:00-03:00` },
  { id: "p2", conversa_id: "parado", vendedor_id: SDR, remetente: "vendedor", texto: "te mando os detalhes", tipo: "texto", enviada_em: `${velho}T00:01:00-03:00` });
db.tables.instancias_whatsapp = [{ id: INST, vendedor_id: SDR, numero: "5584986483304" }, { id: "inst-walter", vendedor_id: "walter", numero: "5584936180882" }];
// o lead so conta se o cartao do CRM esta numa etapa aberta do funil Workshop (SDR); sem cartao no funil, nao e follow-up
db.tables.crm_conversas = [{ id: "crm-carla", org_id: ORG, vendedor_id: SDR, telefone: "+5584911112222", contato_nome: "Carla Dias", status: "custom_interessado_no_workshop", ultima_msg_em: `${velho}T00:01:00-03:00` }];

// 12h: a de ontem (parada ha horas) e auditada; a de hoje, parada so 30 min (regra de 2h), espera. Sem resumo.
const enviados = [];
const envio = async (_db, inst, tel, texto) => enviados.push({ inst, tel, texto });
assert.equal(await cicloDeAuditoria(db, { hora: "12:00", envio }), 1);
assert.equal(db.tables.auditorias.find(a => a.conversa_id === "hoje"), undefined);
assert.equal(enviados.length, 0);

// 13h: audita sem esperar as 2h, manda o resumo da manha e o alerta de follow-up
db.rpcs.resumo_sdr2 = () => [{ dia: hoje, vendedor_id: SDR, contatadas: 1, enviadas: 1, respostas: 1, ligacoes: 3, ligacoes_atendidas: 2, ligacoes_seg: 300, marcacoes: 1, auditadas: 1, nota_soma: 10 }];
assert.equal(await cicloDeAuditoria(db, { hora: "13:02", envio }), 1, "a de hoje, sem esperar as 2h");
assert.equal(enviados.length, 0, "painel fora do ar: nao manda numero de outra conta");
assert.equal(db.tables.audit_settings[0].resumo_manha_ultima, null, "o turno nao fica como feito: tenta na proxima volta");
assert.ok(pedidosPainel.length >= 1 && pedidosPainel[0].chave === "chave-interna" && pedidosPainel[0].url.includes(ORG), "pede ao painel com a chave do worker");
painel = { dia: { total: 497, produtos: [{ produto: "workshop", n: 2, valor: 497 }], inscricoes: 2, metaInscricoes: 12, ligacoes: 3, ligacoesAtendidas: 2, pessoas: [pessoaSdr(1, 1), sdr2(0)] },
  mes: { real: 10000, meta: 100000, pct: 10, precisaPorDia: 5000, projecao: 30000 } };
await cicloDeAuditoria(db, { hora: "13:07", envio });
const aHoje = db.tables.auditorias.find(a => a.conversa_id === "hoje");
assert.equal(aHoje.venda, true); assert.equal(aHoje.venda_cupom, true);
const pHoje = prompts.find(p => p.includes("Falou com o sócio"));
assert.ok(pHoje.includes("HISTÓRICO DOS DIAS ANTERIORES") && pHoje.includes("vou ver com meu sócio") && pHoje.includes("CONVERSA DO DIA"), "leva o historico de ontem como contexto");
assert.equal(db.tables.audit_settings[0].resumo_manha_ultima, hoje);
assert.equal(enviados.length, 3, "resumo da manha + follow-up para o vendedor + erro de follow-up para a gestao");
assert.equal(enviados[0].tel, "5584999990000"); assert.equal(enviados[0].inst, "inst-walter");
const manha = enviados[0].texto.replace(/\u00a0/g, " "); // o R$ da moeda vem com espaco que nao quebra
assert.ok(manha.startsWith("🚀 *Resumo 13h · ") && manha.includes("💰 Vendas hoje: R$ 497,00 (2 Workshops R$ 497,00)") && manha.includes("📈 Mês: R$ 10.000,00 de R$ 100.000,00 (10%)")
  && manha.includes("📅 Marcações: 2/12") && manha.includes("📞 Ligações: 2 atendidas de 3")
  && manha.includes("⚠️ Ruan 1/6 marcações · 1 follow-up atrasado") && manha.includes("⚠️ Wyllyanne 0/2 reuniões agendadas") && !manha.includes("Wyllyanne 0/6")
  && manha.includes("👑 Wyllyanne: R$ 497,00 em 1 venda"), manha);
const fuV = enviados[1];
assert.equal(fuV.tel, "5584986483304", "vai para o WhatsApp do proprio vendedor");
assert.ok(fuV.texto.startsWith("⏰ *FOLLOW-UP ATRASADO*") && fuV.texto.includes("Oi, Ruan!") && fuV.texto.includes("Carla Dias") && fuV.texto.includes("8 dias sem follow-up") && fuV.texto.includes("interesse na imersão") && fuV.texto.includes("/conversas/parado"), fuV.texto);
const fu = enviados[2].texto;
assert.equal(enviados[2].tel, "5584999990000");
assert.ok(fu.startsWith("⚠️ *ERRO DE FOLLOW-UP*") && fu.includes("*Ruan (SDR)*: 1 lead") && fu.includes("Carla Dias"), fu);
assert.ok(!fu.includes("5584988887777") && !fuV.texto.includes("(84) 98888-7777"), "lead que comprou nao entra no follow-up");
assert.ok(db.tables.notificacoes.some(n => n.para === SDR && n.titulo.startsWith("Follow-up atrasado")), "notificacao no sistema para o vendedor");
assert.equal(db.tables.resumos_turno.length, 1);
assert.equal(db.tables.resumos_turno[0].dados.fonte, "painel");

// 13h30: ja mandou a manha, nao repete
await cicloDeAuditoria(db, { hora: "13:30", envio });
assert.equal(enviados.length, 3);

// 19h: painel fora do ar espera; volta com os numeros do dia (as conversas dizem outra coisa e nao contam)
painel = null;
await cicloDeAuditoria(db, { hora: "19:01", envio });
assert.equal(enviados.length, 3, "19h com o painel fora: espera");
assert.notEqual(db.tables.audit_settings[0].rodada_final_ultima, hoje);
db.rpcs.resumo_sdr2 = () => [{ dia: hoje, vendedor_id: SDR, contatadas: 3, enviadas: 3, respostas: 3, ligacoes: 40, ligacoes_atendidas: 30, ligacoes_seg: 300, marcacoes: 9, auditadas: 1, nota_soma: 10 }];
painel = { dia: { total: 0, produtos: [], inscricoes: 4, metaInscricoes: 12, ligacoes: 5, ligacoesAtendidas: 3, pessoas: [pessoaSdr(4, 0), sdr2(2)] }, mes: { real: 10000, meta: null } };
await cicloDeAuditoria(db, { hora: "19:06", envio });
assert.equal(enviados.length, 4);
const txt = enviados[3].texto.replace(/\u00a0/g, " ");
assert.ok(txt.startsWith("🚀 *Resumo 19h · ") && txt.includes("💰 Vendas hoje: nenhuma ainda") && txt.includes("📅 Marcações: 4/12") && txt.includes("📞 Ligações: 3 atendidas de 5")
  && txt.includes("⚠️ Ruan 4/6 marcações") && !txt.includes("⚠️ Wyllyanne") && !txt.includes("30 atendidas") && !txt.includes(": 9/"), txt);
assert.equal(db.tables.audit_settings[0].rodada_final_ultima, hoje);

// 19h10: ja rodou hoje, nao repete; follow-up do mesmo lead parado nao repete
await cicloDeAuditoria(db, { hora: "19:10", envio });
assert.equal(enviados.length, 4);
const { avisarFollowups } = await import("../src/followup.js");
assert.equal(await avisarFollowups(db, { envio }), "nenhum lead parado novo");
// painel fora do ar por mais de 1h depois do horario: manda so o aviso, sem numero
db.tables.audit_settings[0].rodada_final_ultima = null;
painel = null;
await cicloDeAuditoria(db, { hora: "20:01", envio });
assert.equal(enviados.length, 5);
assert.ok(enviados[4].texto.includes("Os números do painel não carregaram") && !/\d+\/\d+ marca/.test(enviados[4].texto), enviados[4].texto);
await cicloDeAuditoria(db, { hora: "20:06", envio });
assert.equal(enviados.length, 5, "nao repete o aviso");
console.log("OK: resumo da manha (13h) + follow-up, resumo da tarde e do dia (19h), so com os numeros do painel, sem repetir");
console.log("\n--- resumo da manha ---\n" + manha + "\n\n--- resumo das 19h ---\n" + txt);
