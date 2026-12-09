import { ativo, carregarModelos, textoDe } from "./modelos.js";
import { cfg, today } from "./config.js";
import { enviarWhatsApp } from "./envio.js";
import { gestores, notificar } from "./notificar.js";

// Resumo de WhatsApp das 13h e das 19h. TODOS os numeros vem do painel (apresentacao da TV, rota /api/resumo do site):
// vendas do CRM e da aba Resultados, inscricoes pela etapa do CRM, reunioes pelas etapas do funil, follow-ups do retrato
// do worker e ligacoes do quadro do time. Nada e recontado aqui pelas conversas (gestao, 09/12/2026: a conta antiga pelas
// conversas mandava numeros diferentes do painel). Painel sem resposta: o resumo espera a proxima volta do ciclo.
const SITE = (process.env.SITE_URL || "https://auditoria-comercial-omega.vercel.app").replace(/\/$/, "");
const ddmm = d => d.split("-").reverse().slice(0, 2).join("/");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const hh = h => `${Number(String(h).slice(0, 2))}h`;
const brlc = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
// As 13h vale metade da meta do dia
const alvo = (meta, turno) => (meta == null ? null : turno === "manha" ? Math.ceil(meta / 2) : meta);
const horaDoTurno = (s, turno) => hh(turno === "manha" ? s.resumo_manha_hora || "13:00" : s.rodada_final_hora || "19:00");
// Quanto o resumo espera o painel voltar (a cada volta do ciclo, 5 min) antes de mandar so o aviso de que nao carregou
export const ESPERA_PAINEL_MIN = 60;

// Numeros do painel: o site calcula (mesma conta da tela) e o resumo so formata. null = site fora do ar.
// Uma segunda tentativa so quando a primeira falhou rapido (erro do site); se demorou, a proxima volta do ciclo tenta de novo.
export async function numerosDaApresentacao(db, orgId, { tentativas = 2 } = {}) {
  if (!orgId) return null;
  let tk;
  try { [tk] = await db.select("worker_token", { select: "token", filters: { id: "eq.1" } }); }
  catch (e) { console.error("[relatorio] chave do worker:", e.message); return null; }
  if (!tk?.token) return null;
  for (let i = 1; i <= tentativas; i++) {
    const t0 = Date.now();
    try {
      const r = await fetch(`${SITE}/api/resumo?org=${encodeURIComponent(orgId)}`, { headers: { "x-worker-token": tk.token }, signal: AbortSignal.timeout(50000) });
      const j = await r.json().catch(() => null);
      if (r.ok && j?.ok) return j;
      console.error(`[relatorio] painel respondeu ${r.status} (tentativa ${i})`);
    } catch (e) { console.error(`[relatorio] painel sem resposta (tentativa ${i}):`, e.message); }
    if (Date.now() - t0 > 20000) break;
    if (i < tentativas) await new Promise(ok => setTimeout(ok, 1500));
  }
  return null;
}

const NOME_PRODUTO = { plataforma: "Plataforma", imersao: "Imersão", incompany: "In-Company", workshop: "Workshop", outro: "Outro" };
const NOMES_PRODUTO = { plataforma: "Plataformas", imersao: "Imersões", incompany: "In-Company", workshop: "Workshops", outro: "Outros" };
const SDR2 = [["presenca", "presenças no workshop"], ["agendadas", "reuniões agendadas"], ["realizadas", "reuniões realizadas"]];

// Resumo com os numeros do painel: vendas do dia por produto (do que mais vendeu para o que menos), o mes contra a meta,
// inscricoes e reunioes contra a meta do turno, ligacoes, quem precisa de atencao e o destaque. s = Configuracoes.
export function textoResumoApresentacao(ap, s, dia, { turno = "dia", modelos } = {}) {
  const pessoas = ap.dia.pessoas || [];
  const metaSdr = s.meta_sdr_marcacoes ?? 6, metaCloser = s.meta_closer_reunioes ?? null;
  const sdrs = pessoas.filter(p => p.tipo === "sdr"), closers = pessoas.filter(p => p.tipo === "closer");
  // meta do dia de cada pessoa = a do quadro dela na TV (0 = dia nao util: sem meta); site antigo: a de Configuracoes
  const metaDe = p => (p.tipo === "closer" ? p.metaReunioes ?? metaCloser : p.metaMarcacoes ?? metaSdr) || null;
  // inscricoes do time = o quadro "Inscricoes no workshop" da TV (todas do CRM, contra a meta dos SDRs)
  const marc = ap.dia.inscricoes ?? sdrs.reduce((n, p) => n + (p.marcacoes || 0), 0);
  const metaTime = ap.dia.metaInscricoes ?? metaSdr * sdrs.length;
  const prods = [...(ap.dia.produtos || [])].sort((a, b) => b.valor - a.valor);
  const vendas = prods.length
    ? `${brlc(ap.dia.total)} (${prods.map(p => `${plural(p.n, NOME_PRODUTO[p.produto] ?? p.produto, NOMES_PRODUTO[p.produto] ?? p.produto)} ${brlc(p.valor)}`).join(" · ")})`
    : "nenhuma ainda";
  const atencao = pessoas.map(p => {
    const partes = [];
    if (p.sdr2) {
      // SDR 2: os quadros dela na TV (presenca, agendadas e realizadas), cada um contra a propria meta, quando tem
      for (const [k, nome] of SDR2) { const x = p.sdr2[k], meta = x?.meta || null; if (meta && x.v < alvo(meta, turno)) partes.push(`${x.v}/${meta} ${nome}`); }
    } else {
      const closer = p.tipo === "closer", meta = metaDe(p), feito = closer ? p.reunioes : p.marcacoes;
      if (meta != null && feito != null && feito < alvo(meta, turno)) partes.push(`${feito}/${meta} ${closer ? "reuniões" : "marcações"}`);
    }
    if (p.followups) partes.push(plural(p.followups, "follow-up atrasado", "follow-ups atrasados"));
    return partes.length ? `⚠️ ${p.nome} ${partes.join(" · ")}` : null;
  }).filter(Boolean);
  const top = [...pessoas].filter(p => p.vendasValor > 0).sort((a, b) => b.vendasValor - a.vendasValor)[0];
  const destaque = top ? `👑 ${top.nome}: ${brlc(top.vendasValor)} em ${plural(top.vendasN, "venda", "vendas")}` : "";
  const m = ap.mes || {};
  const mes = m.meta ? `${brlc(m.real)} de ${brlc(m.meta)} (${Math.round(m.pct ?? 0)}%)${m.precisaPorDia != null ? ` · precisa ${brlc(m.precisaPorDia)}/dia útil` : ""}${m.projecao != null ? ` · projeção ${brlc(m.projecao)}` : ""}`
    : `${brlc(m.real)} no mês`;
  // ligacoes = o quadro Ligacoes da TV (atendidas de quantas)
  const la = ap.dia.ligacoesAtendidas, lt = ap.dia.ligacoes;
  const ligacoes = la == null ? "sem dado no painel" : la ? `${plural(la, "atendida", "atendidas")} de ${lt}` : lt ? `nenhuma atendida de ${lt}` : "nenhuma ainda";
  const reunCom = closers.filter(p => metaDe(p) != null);
  const reunioes = reunCom.length ? `${reunCom.reduce((n, p) => n + (p.reunioes || 0), 0)}/${reunCom.reduce((n, p) => n + metaDe(p), 0)}` : null;
  const hora = horaDoTurno(s, turno);
  const vars = { hora, data: ddmm(dia), vendas, marcacoes: `${marc}${metaTime ? `/${metaTime}` : ""}`, ligacoes, atencao: atencao.join("\n"), destaque, mes, painel: SITE };
  return textoDe(modelos, turno === "manha" ? "resumo_manha" : "resumo_dia", vars, () => [
    `🚀 *Resumo ${hora} · ${ddmm(dia)}*`, ``,
    `💰 Vendas hoje: ${vendas}`,
    `📈 Mês: ${mes}`,
    `📅 Marcações: ${vars.marcacoes}`,
    ...(reunioes ? [`🤝 Reuniões: ${reunioes}`] : []),
    `📞 Ligações: ${ligacoes}`,
    ...(atencao.length || destaque ? [``, ...atencao, ...(destaque ? [destaque] : [])] : []),
    ``, `Detalhes 👉 ${SITE}`,
  ].join("\n"));
}

// Painel fora do ar por mais de ESPERA_PAINEL_MIN: so avisa, sem numero (numero de outra conta seria pior que nenhum)
const textoSemPainel = (s, dia, turno) =>
  `🚀 *Resumo ${horaDoTurno(s, turno)} · ${ddmm(dia)}*\n\nOs números do painel não carregaram agora. Veja direto na TV 👉 ${SITE}`;

// Para quem e por onde mandar (Configuracoes > Alertas ao gestor); null = nao manda hoje (com o motivo)
export async function destinoResumo(db, s) {
  if (!s?.resumo_ativo) return { motivo: "resumo desligado" };
  if (!(s.resumo_dias || []).includes(new Date(today() + "T12:00:00Z").getUTCDay())) return { motivo: "hoje nao e dia de resumo" };
  if (!s.instancia_envio_id) return { motivo: "sem WhatsApp de envio" };
  const tels = (await db.select("telefones_alerta", { select: "telefone", filters: s.org_id ? { org_id: `eq.${s.org_id}` } : {} })).map(t => t.telefone);
  if (!tels.length) return { motivo: "sem telefones de alerta" };
  return { instancia: s.instancia_envio_id, tels };
}
export async function mandar(db, dest, texto, envio, rotulo) {
  let ok = 0;
  for (const t of dest.tels) {
    try { await envio(db, dest.instancia, t, texto); ok++; }
    catch (e) { console.error(`[${rotulo}] envio para ${t}:`, e.message); }
  }
  return ok;
}

// Tudo o que o resumo precisa antes de enviar: Configuracoes, destino, textos e os numeros do painel (ap; null = sem resposta).
// So busca o painel quando o resumo vai mesmo sair (dest com telefones).
export async function prepararRelatorio(db) {
  const [s = {}] = await db.select("audit_settings", { filters: { id: "eq.1" } });
  const dest = await destinoResumo(db, s);
  if (!dest.tels) return { s, motivo: dest.motivo };
  const modelos = await carregarModelos(db, s.org_id);
  return { s, dest, modelos, ap: await numerosDaApresentacao(db, s.org_id) };
}

// turno "manha" (13h) ou "dia" (19h). prep: o que prepararRelatorio ja leu (o ciclo le antes, para esperar o painel).
// semPainel: o painel nao respondeu e ja passou da espera: manda so o aviso (sem isso, sem painel nao manda nada).
export async function enviarRelatorio(db, { turno = "dia", envio = enviarWhatsApp, prep = null, semPainel = false } = {}) {
  const hoje = today();
  const { s, dest, modelos, ap, motivo } = prep ?? await prepararRelatorio(db);
  if (!dest?.tels) return motivo;
  if (!ativo(modelos, turno === "manha" ? "resumo_manha" : "resumo_dia")) return "resumo desligado em Mensagens";
  if (!ap && !semPainel) return "painel sem resposta: nada enviado (numeros de outra conta nao saem)";
  // retrato das 13h com os numeros do painel (o mesmo que saiu no resumo)
  if (turno === "manha" && ap) await db.insert("resumos_turno", [{ data: hoje, turno: "manha", dados: { fonte: "painel", dia: ap.dia } }], { onConflict: "data,turno", returning: false });
  const texto = ap ? textoResumoApresentacao(ap, s, hoje, { turno, modelos }) : textoSemPainel(s, hoje, turno);
  await notificar(db, await gestores(db), { categoria: "resumo", titulo: `${turno === "manha" ? "☀️ Resumo das 13h" : "🌙 Resumo do dia"} · ${ddmm(hoje)}`, texto: texto.replace(/^.*\n\n/, ""), link: "/" });
  const ok = await mandar(db, dest, texto, envio, "relatorio");
  if (ok) await db.update("audit_settings", { id: "eq.1" }, { resumo_ultimo_envio: new Date().toISOString() });
  return `${turno === "manha" ? "resumo da manha" : "resumo do dia"}${ap ? "" : " (sem numeros: painel fora do ar)"} enviado para ${ok} de ${dest.tels.length}`;
}

export const horaAgora = () => new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: cfg.tz }).format(new Date());
