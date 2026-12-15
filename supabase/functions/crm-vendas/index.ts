// Edge Function "crm-vendas": vendas do CRM Q5 (negocios + produtos) quase em tempo real, por empresa que tem chave do CRM.
//
// Como as vendas chegam:
//  Venda = produto num negocio GANHO ou ABERTO, de qualquer funil (Vendas, Pos-vendas, Plataforma, Workshop...). Perdido nao conta.
//  1) Aviso do CRM (webhook conversation.updated, so quando o campo status muda = cartao mudou de etapa):
//     POST ?k=<segredo>&org=<slug>. Conversa em etapa de ganho, com negocio de valor ou que ja tinha venda: le o cliente na hora.
//  2) Rede de seguranca a cada 3 min (pg_cron, header x-crm-sync-token): varre TODAS as conversas (status=all, inclusive as
//     encerradas) e compara etapa, situacao e valor do negocio com o que esta guardado. Venda nova, valor mudado ou venda
//     desfeita: le o cliente na hora. A lista vem ordenada pela ultima MENSAGEM, nao pela ultima mudanca, entao nao da para
//     olhar so as primeiras paginas.
//  3) Venda ganha relida a cada 20 min na primeira semana e depois a cada 24 h (valor e produtos sao corrigidos depois).
//
// O negocio do cliente vem de /contacts/{id}/deals (todas as instancias); o detalhe (produtos e campos) so existe em
// /conversations/{chat}/deal e so para o negocio atual daquela conversa.
// Administracao (header x-crm-sync-token): ?acao=assinar | webhooks | remover&id=<webhook>   (org=<slug>, padrao weevo)
// Dados pessoais: nunca escrever nome, telefone ou valores em log.
import { createClient } from "jsr:@supabase/supabase-js@2";

const SITE = Deno.env.get("SUPABASE_URL")!;
const sb = createClient(SITE, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const API = "https://api.grupoquatro5.com/public/v1";
const LIMITE_MS = 120_000, REVER_GANHO_H = 24, MAX_FILA = 150;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const primeiro = (n: unknown) => String(n ?? "").trim().split(/\s+/)[0]?.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase() || "";
const digitos = (t: unknown) => String(t ?? "").replace(/\D/g, "") || null;

// Tipo do produto pelo nome (o painel separa as vendas por tipo)
export function tipoDe(nome: string | null | undefined): string {
  const n = String(nome ?? "").toLowerCase();
  if (/imers/.test(n)) return "imersao";
  if (/in.?company/.test(n)) return "incompany";
  if (/workshop/.test(n)) return "workshop";
  if (/plataforma|start/.test(n)) return "plataforma";
  return n ? "outro" : "";
}

// Le todas as linhas da empresa (o Supabase devolve no maximo 1000 por consulta)
async function todas(tabela: string, colunas: string, org: string, ordem: string): Promise<any[]> {
  const out: any[] = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await sb.from(tabela).select(colunas).eq("org_id", org).order(ordem).range(de, de + 999);
    if (error) throw new Error(`${tabela}: ${error.message}`);
    out.push(...(data ?? []));
    if ((data ?? []).length < 1000) return out;
  }
}

async function q5(caminho: string, chave: string, init: { method?: string; corpo?: unknown } = {}) {
  for (let t = 0; t < 3; t++) {
    const r = await fetch(API + caminho, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${chave}`, Accept: "application/json", ...(init.corpo ? { "Content-Type": "application/json" } : {}) },
      body: init.corpo ? JSON.stringify(init.corpo) : undefined,
    });
    if (r.status === 429) { await espera(3000); continue; }
    const corpo = await r.json().catch(() => null);
    return { status: r.status, corpo };
  }
  return { status: 429, corpo: null };
}

type Org = { id: string; slug: string; crm_segredo: string };
type Info = { telefone: string | null; nome: string | null; chats: Map<string, string | null> };
type Ctx = { org: Org; chave: string; perfis: { id: string; nome: string }[]; salvo: Map<string, any>; rever: number };

// Conversa em etapa de ganho (ex.: custom_vendas_2_ganho) ou com negocio ganho (conversa encerrada perde a etapa, o negocio fica)
const ganhoNaLista = (c: any) => c?.deal?.status === "won" || /_ganho$/.test(String(c?.status ?? ""));

// ---------- leitura de um cliente: todos os negocios dele, de qualquer instancia ----------
async function lerContato(ctx: Ctx, contato: string, info: Info, assinatura?: string): Promise<{ ok: boolean; gravados: number; removidos: number; erro?: string }> {
  const { org, chave, salvo, rever, perfis } = ctx;
  const r = await q5(`/contacts/${contato}/deals`, chave);
  if (r.status === 403) return { ok: false, gravados: 0, removidos: 0, erro: "chave sem deals:read" };
  if (r.status !== 200) return { ok: false, gravados: 0, removidos: 0 };
  const porPrimeiroNome = (n: unknown) => { const k = primeiro(n); return k ? perfis.filter((p) => primeiro(p.nome) === k) : []; };
  const dealsDoCrm = (r.corpo?.data ?? []) as any[];
  const linhas: any[] = [];
  for (const d of dealsDoCrm) {
    const ant = salvo.get(d.id);
    let itens = ant?.produtos ?? [], campos = ant?.campos ?? {};
    // detalhe (produtos e campos): so o negocio atual da conversa; o antigo mantem o que ja tinhamos
    if (d.status !== "lost" && d.chat_id && (!itens.length || d.status === "open" || Date.parse(d.closed_at || d.won_at || 0) > rever)) {
      const det = await q5(`/conversations/${d.chat_id}/deal`, chave);
      if (det.status === 200 && det.corpo?.id === d.id) {
        const antes = [...((ant?.produtos ?? []) as any[])], agoraIso = new Date().toISOString();
        itens = (Array.isArray(det.corpo.products) ? det.corpo.products : []).map((p: any) => {
          const i = antes.findIndex((x) => (x.produto_id ?? x.nome) === (p.product_id ?? p.name));
          const velho = i >= 0 ? antes.splice(i, 1)[0] : null;
          // produto acrescentado num negocio que ja tinha produtos: o dia em que apareceu (negocio novo para nos: vale a data do CRM)
          // (a data preenchida no CRM, quando existe, vale mais: web/src/lib/resultados.ts, diaDaVenda)
          return { produto_id: p.product_id, nome: p.name, quantidade: p.quantity, total_cents: p.total_cents, visto_em: velho ? velho.visto_em ?? null : (ant?.produtos ?? []).length ? agoraIso : null };
        });
        campos = det.corpo.field_values && typeof det.corpo.field_values === "object" ? det.corpo.field_values : {};
      }
      await espera(80);
    }
    const produto = itens[0]?.nome || (typeof campos["produto-vendido"] === "string" ? campos["produto-vendido"] : null) || ant?.produto || null;
    // quem vendeu: o vendedor da conversa no sistema; sem ele (ex.: Comercial inbound), o closer e depois o SDR do CRM
    const daConversa = info.chats.get(d.chat_id) ?? null;
    const peloCampo = [campos.closer, campos.sdr].map((n) => porPrimeiroNome(n)).find((l) => l.length === 1)?.[0]?.id ?? null;
    // negocio marcado como "removido" (teste, apagado) continua removido mesmo se o CRM ainda mostrar ele ganho
    linhas.push({
      deal_id: d.id, org_id: org.id, chat_id: d.chat_id || null, contato_crm_id: contato,
      telefone: info.telefone ?? ant?.telefone ?? null, cliente: info.nome ?? ant?.cliente ?? null, status: ant?.status === "removido" ? "removido" : d.status || null, valor_cents: d.value_cents ?? null,
      aberto_em: d.opened_at || null, ganho_em: d.won_at || (d.status === "won" ? d.closed_at || d.opened_at : null) || null, dono_crm_id: d.owner_user_id || null,
      vendedor_id: daConversa || peloCampo, sdr: typeof campos.sdr === "string" ? campos.sdr : null, closer: typeof campos.closer === "string" ? campos.closer : null,
      produto, tipo: tipoDe(produto), produtos: itens, campos: { ...campos, instancia: d.instance_name ?? campos.instancia ?? null }, sincronizado_em: new Date().toISOString(),
    });
  }
  let gravados = 0, removidos = 0;
  if (linhas.length) { const { error } = await sb.from("crm_vendas").upsert(linhas); if (!error) gravados = linhas.length; }
  // negocio que sumiu do CRM (apagado ou unido) deixa de contar
  const vistos = new Set(dealsDoCrm.map((d) => d.id));
  const sumiram = [...salvo.values()].filter((s) => s.contato_crm_id === contato && !vistos.has(s.deal_id) && s.status !== "removido").map((s) => s.deal_id);
  if (sumiram.length) { await sb.from("crm_vendas").update({ status: "removido", sincronizado_em: new Date().toISOString() }).in("deal_id", sumiram); removidos = sumiram.length; }
  await sb.from("crm_contatos_lidos").upsert({ contato_crm_id: contato, org_id: org.id, lido_em: new Date().toISOString(), ...(assinatura !== undefined ? { assinatura } : {}) });
  return { ok: true, gravados, removidos };
}

const perfisDaEmpresa = async (org: Org) => ((await sb.from("profiles").select("id,nome").eq("org_id", org.id).eq("ativo", true).limit(500)).data ?? []) as { id: string; nome: string }[];

// ---------- rede de seguranca: varre todas as conversas e le so o que mudou ----------
async function varrerEmpresa(org: Org, ate: number) {
  const chave = Deno.env.get(org.crm_segredo) || "";
  if (!chave) return { empresa: org.slug, erro: "sem chave" };

  // catalogo de produtos
  const pr = await q5("/products?limit=100", chave);
  if (pr.status === 403) return { empresa: org.slug, erro: "chave sem products:read/deals:read" };
  const produtos = (pr.corpo?.data ?? []) as any[];
  if (produtos.length) await sb.from("crm_produtos").upsert(produtos.map((p) => ({ id: p.id, org_id: org.id, nome: p.name, codigo: p.code, preco_cents: p.price_cents, ativo: p.active, tipo: tipoDe(p.name), sincronizado_em: new Date().toISOString() })));

  const [perfis, lidas, contatosLidos, convsSis] = await Promise.all([
    perfisDaEmpresa(org),
    todas("crm_vendas", "deal_id,chat_id,contato_crm_id,telefone,cliente,status,valor_cents,ganho_em,produto,produtos,campos,sincronizado_em", org.id, "deal_id"),
    todas("crm_contatos_lidos", "contato_crm_id,lido_em,assinatura", org.id, "contato_crm_id"),
    todas("crm_conversas", "id,telefone,contato_nome,vendedor_id,contato:raw->contact->>id", org.id, "id"),
  ]);
  const salvo = new Map<string, any>(lidas.map((l: any) => [l.deal_id, l]));
  const porChat = new Map<string, any[]>();
  for (const l of lidas) if (l.chat_id) porChat.set(l.chat_id, [...(porChat.get(l.chat_id) ?? []), l]);
  const lidoEm = new Map<string, number>(contatosLidos.map((l: any) => [l.contato_crm_id, Date.parse(l.lido_em)]));
  // estados da conversa que ja geraram releitura do cliente (id|etapa|negocio|valor): o mesmo estado nao relê de novo
  const assinaturas = new Map<string, Set<string>>(contatosLidos.map((l: any) => [l.contato_crm_id, new Set(String(l.assinatura ?? "").split(";").filter(Boolean))]));
  const contatos = new Map<string, Info>();
  for (const c of convsSis) {
    if (!c.contato) continue;
    const o = contatos.get(c.contato) ?? { telefone: null, nome: null, chats: new Map() };
    o.telefone ||= digitos(c.telefone); o.nome ||= c.contato_nome || null;
    o.chats.set(c.id, c.vendedor_id);
    contatos.set(c.contato, o);
  }

  // todas as conversas do CRM (status=all inclui as encerradas, onde ficam muitas vendas)
  const fila = new Map<string, { motivo: string; sigs: Set<string> }>();
  const marcar = (id: string, motivo: string, sig: string) => {
    if (assinaturas.get(id)?.has(sig)) return;
    const f = fila.get(id) ?? { motivo, sigs: new Set<string>() };
    f.sigs.add(sig); fila.set(id, f);
  };
  let chats = 0, paginas = 0;
  for (let pagina = 1; pagina <= 60 && Date.now() < ate - 45_000; pagina++) {
    const r = await q5(`/conversations?status=all&limit=100&page=${pagina}`, chave);
    if (r.status !== 200) break;
    const lista = (r.corpo?.data ?? []) as any[];
    paginas = pagina;
    for (const c of lista) {
      chats++;
      const id = c?.contact?.id;
      if (!id) continue;
      const o = contatos.get(id) ?? { telefone: null, nome: null, chats: new Map() };
      o.telefone ||= digitos(c.contact.phoneE164); o.nome ||= c.contact.name || null;
      if (!o.chats.has(c.id)) o.chats.set(c.id, null);
      contatos.set(id, o);
      const guardados = porChat.get(c.id) ?? [];
      const valorNaLista = c.deal?.valueCents ?? null;
      const sig = `${c.id}|${c.status}|${c.deal?.status ?? ""}|${valorNaLista ?? ""}`;
      if (ganhoNaLista(c)) {
        if (!guardados.some((g) => g.status === "won" && (g.valor_cents ?? null) === valorNaLista)) marcar(id, "venda nova ou valor mudou", sig);
      } else if (c.deal && c.deal.status !== "lost" && (valorNaLista ?? 0) > 0) {
        // negocio aberto com produto (pos-venda, plataforma, workshop...): produto acrescentado conta como venda
        if (!guardados.some((g) => g.status === (c.deal.status ?? null) && (g.valor_cents ?? null) === valorNaLista)) marcar(id, "produto no negocio mudou", sig);
      } else if (c.status === "waiting" && c.deal && c.deal.status !== "lost" && !guardados.some((g) => (g.produtos ?? []).length)) {
        // inscrito no workshop com negocio R$ 0 que guardamos sem produto: pode ser cortesia (produto com 100% de desconto)
        // acrescentada depois. Le uma vez por estado (a assinatura evita reler a cada rodada) (07/12/2026)
        marcar(id, "inscricao sem produto", sig);
      } else if (guardados.some((g) => g.status === "won") && !guardados.some((g) => g.status === (c.deal?.status ?? null) && (g.valor_cents ?? null) === valorNaLista)) marcar(id, "venda desfeita", sig);
    }
    if (lista.length < 100) break;
    await espera(60);
  }
  // venda ganha recente sem produtos (o produto e preenchido depois de mover o cartao) e vendas ganhas ha mais de 24 h
  const agora = Date.now();
  const porContato = new Map<string, any[]>();
  for (const l of lidas) if (l.contato_crm_id) porContato.set(l.contato_crm_id, [...(porContato.get(l.contato_crm_id) ?? []), l]);
  for (const [id, ds] of porContato) {
    const ganhos = ds.filter((d: any) => d.status === "won");
    if (!ganhos.length || fila.has(id)) continue;
    const recenteSemProduto = ganhos.some((d: any) => Date.parse(d.ganho_em || 0) > agora - 2 * 86400_000 && !(d.produtos ?? []).length && Date.parse(d.sincronizado_em || 0) < agora - 150_000);
    // venda ganha nos ultimos 7 dias: relida a cada 20 min (o time corrige valor e produto depois de fechar, sem mudar a etapa,
    // e a conversa pode estar mostrando outro negocio do cliente); as mais antigas, 1 vez por dia
    const recente = ganhos.some((d: any) => Date.parse(d.ganho_em || 0) > agora - 7 * 86400_000);
    const velho = (lidoEm.get(id) ?? 0) < agora - (recente ? 20 * 60_000 : REVER_GANHO_H * 3600_000);
    if (recenteSemProduto) fila.set(id, { motivo: "venda recente sem produto", sigs: new Set() }); else if (velho) fila.set(id, { motivo: recente ? "venda recente (confere valor)" : "releitura diaria", sigs: new Set() });
  }

  const ctx: Ctx = { org, chave, perfis, salvo, rever: agora - 6 * 3600_000 };
  let lidos = 0, gravados = 0, removidos = 0, falhas = 0;
  const motivos: Record<string, number> = {};
  for (const [contato, f] of [...fila].slice(0, MAX_FILA)) {
    if (Date.now() > ate) break;
    const assin = f.sigs.size ? [...new Set([...(assinaturas.get(contato) ?? []), ...f.sigs])].slice(-30).join(";") : undefined;
    const res = await lerContato(ctx, contato, contatos.get(contato) ?? { telefone: null, nome: null, chats: new Map() }, assin);
    const motivo = f.motivo;
    lidos++; gravados += res.gravados; removidos += res.removidos;
    if (!res.ok) { falhas++; if (res.erro) return { empresa: org.slug, erro: res.erro, lidos }; }
    motivos[motivo] = (motivos[motivo] || 0) + 1;
    await espera(80);
  }
  const reunioes = Date.now() < ate - 5000 ? await lerReunioes(org, chave, ate).catch((e) => ({ erro: String((e as Error).message).slice(0, 80) })) : { pulou: "sem tempo" };
  return { empresa: org.slug, produtos: produtos.length, conversas_no_crm: chats, paginas, na_fila: fila.size, lidos, gravados, removidos, falhas, motivos, reunioes };
}

// ---------- campos do negocio dos cartoes de reuniao realizada (15/12/2026) ----------
// A TV conta a reuniao no dia da "Data do diagnostico" do negocio (Bruno, 15/12/2026), mas a crm_vendas so le o negocio quando o
// cartao vira venda: o cartao do Vendas 2 em Diagnostico realizado (negocio aberto, sem valor) ficava sem a data. Aqui le o
// negocio atual de cada conversa que entrou numa etapa de reuniao nos ultimos 60 dias e guarda os campos em crm_negocio_campos
// (tabela separada: nao mexe em vendas nem inscricoes). Le de novo quando o cartao muda de etapa depois da ultima leitura e, nos
// cartoes com reuniao nos ultimos 14 dias, a cada 6 h (a data e corrigida no CRM quando a reuniao e remarcada).
const ETAPAS_REUNIAO = ["custom_vendas_2_diagnostico_realizado", "custom_vendas_2_proposta_enviada", "custom_vendas_2_em_negociacao", "custom_vendas_2_ganho", "resolved"];
const MAX_REUNIOES = 40;
async function lerReunioes(org: Org, chave: string, ate: number) {
  const agora = Date.now();
  const ultima = new Map<string, number>(); // conversa -> ultima entrada numa etapa de reuniao
  for (let de = 0; de < 10000; de += 1000) {
    const { data, error } = await sb.from("crm_etapas").select("conversa_id,em").eq("org_id", org.id).in("etapa", ETAPAS_REUNIAO)
      .gte("em", new Date(agora - 60 * 86400_000).toISOString()).order("em").range(de, de + 999);
    if (error) throw new Error(`crm_etapas: ${error.message}`);
    for (const e of (data ?? []) as { conversa_id: string; em: string }[]) ultima.set(e.conversa_id, Math.max(ultima.get(e.conversa_id) ?? 0, Date.parse(e.em)));
    if ((data ?? []).length < 1000) break;
  }
  const lidos = new Map<string, number>((await todas("crm_negocio_campos", "chat_id,lido_em", org.id, "chat_id")).map((l: any) => [l.chat_id, Date.parse(l.lido_em)]));
  const fila = [...ultima].filter(([chat, em]) => {
    const lido = lidos.get(chat);
    return lido == null || lido < em || (em > agora - 14 * 86400_000 && lido < agora - 6 * 3600_000);
  }).sort((a, b) => (lidos.has(a[0]) ? 1 : 0) - (lidos.has(b[0]) ? 1 : 0) || b[1] - a[1]).slice(0, MAX_REUNIOES); // nunca lidos primeiro
  let lidas = 0, falhas = 0;
  for (const [chat] of fila) {
    if (Date.now() > ate) break;
    const r = await q5(`/conversations/${chat}/deal`, chave);
    if (r.status === 200 || r.status === 404) {
      const d = r.status === 200 ? r.corpo : null;
      await sb.from("crm_negocio_campos").upsert({ chat_id: chat, org_id: org.id, deal_id: d?.id ?? null,
        campos: d?.field_values && typeof d.field_values === "object" ? d.field_values : {}, lido_em: new Date().toISOString() });
      lidas++;
    } else falhas++;
    await espera(80);
  }
  return { cartoes: ultima.size, na_fila: fila.length, lidas, falhas };
}

// ---------- historico de etapas pelo aviso do CRM ----------
// Etapa de funil = status "custom_..." (o resto, open/pending/closed/resolved/waiting, e so a situacao da conversa).
// Vale a etapa que veio no aviso (data.status); sem ela, a da conversa lida agora. So grava se a conversa ja existe no
// sistema (crm_etapas aponta para crm_conversas) e se a ultima etapa gravada for outra (o gatilho da sincronizacao pode
// gravar a mesma depois: as contas usam conversa distinta por etapa, entao a repeticao nao conta duas vezes).
// A etapa pode vir em qualquer ponto do aviso (ex.: data.status, data.changes.status.to): vale o primeiro "custom_..." achado,
// preferindo chaves de valor novo (to/new/current/after) as de valor antigo (from/old/previous/before). 26/11/2026: o aviso da
// Nita (Interessado no workshop, 09:00) chegou mas a etapa nao foi gravada.
const SITUACAO = /^(custom_[a-z0-9_]+|open|pending|waiting|resolved|closed)$/;
function etapaDoAviso(corpo: any): string | null {
  const achadas: { caminho: string; v: string }[] = [];
  const andar = (v: any, caminho: string, nivel: number) => {
    if (v == null || nivel > 6) return;
    if (typeof v === "string") { if (v.startsWith("custom_")) achadas.push({ caminho, v }); return; }
    if (Array.isArray(v)) { v.slice(0, 10).forEach((x, i) => andar(x, `${caminho}[${i}]`, nivel + 1)); return; }
    if (typeof v === "object") for (const [k, x] of Object.entries(v)) andar(x, caminho ? `${caminho}.${k}` : k, nivel + 1);
  };
  andar(corpo?.data, "data", 0);
  const nova = achadas.find((a) => /(^|\.)(to|new|current|after|novo|atual)\b/i.test(a.caminho));
  const velha = (a: { caminho: string }) => /(^|\.)(from|old|previous|before|anterior)\b/i.test(a.caminho);
  return (nova ?? achadas.find((a) => !velha(a)))?.v ?? null;
}
// formato do aviso, sem dados pessoais: caminho=valor so para situacao/etapa; o resto so o tipo (ex.: data.contact.name:string)
function formaDoAviso(corpo: any): string[] {
  const out: string[] = [];
  const andar = (v: any, caminho: string, nivel: number) => {
    if (out.length >= 60 || nivel > 6) return;
    if (v === null || typeof v !== "object") { out.push(typeof v === "string" && SITUACAO.test(v) ? `${caminho}=${v}` : `${caminho}:${v === null ? "null" : typeof v}`); return; }
    if (Array.isArray(v)) { if (!v.length) out.push(`${caminho}:[]`); v.slice(0, 3).forEach((x, i) => andar(x, `${caminho}[${i}]`, nivel + 1)); return; }
    for (const [k, x] of Object.entries(v)) andar(x, caminho ? `${caminho}.${k}` : k, nivel + 1);
  };
  andar(corpo, "", 0);
  return out;
}

// 26/11/2026: "Inscrito no workshop" NAO e etapa custom: e a coluna padrao "waiting" do funil Workshop (o funil principal),
// renomeada. O selo "Aguardando Xm" da tela e outra coisa (cronometro) e nao chega pela API. Por isso "waiting" tambem e gravado.
const ehEtapa = (s: string) => s.startsWith("custom_") || s === "waiting";
// De quem e o cartao (mesma regra do crm-sync). Weevo (01/12/2026, SDRs no mesmo numero): o RESPONSAVEL do cartao
// (profiles.crm_user_id) e, sem responsavel vendedor, o campo SDR 2 (ou SDR) do negocio; sem nenhum, ninguem.
// Outras empresas: numero de vendedor -> dono do numero; numero sem dono -> responsavel / SDR 2 / SDR.
// semDono = o NUMERO nao e de vendedor (a instancia do CRM nao e ligada a ninguem); numeroDe = dono do numero, se houver.
const PELO_RESPONSAVEL = new Set(["weevo"]);
const semAcento = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase().replace(/\s+/g, " ");
const chave8 = (n: unknown) => { const d = String(n ?? "").replace(/\D/g, "").replace(/^55/, ""); return d.length >= 10 ? d.slice(0, 2) + d.slice(-8) : null; };
type DonoCartao = { instancia_id: string; vendedor_id: string; semDono: boolean; numeroDe: { instancia_id: string; vendedor_id: string } | null };
async function donoDoCartao(org: Org, chat: any): Promise<DonoCartao | null> {
  const k = chave8(chat?.instance?.phoneE164);
  if (!k) return null;
  const pelaPessoa = PELO_RESPONSAVEL.has(org.slug);
  const { data: insts } = await sb.from("instancias_whatsapp").select("id,numero,vendedor_id,profiles!inner(fonte_conversas,org_id,crm_user_id,nome,ativo)")
    .eq("profiles.fonte_conversas", "crm").eq("profiles.org_id", org.id);
  const lista = (insts ?? []) as any[];
  const doNumero = lista.find((i) => chave8(i.numero) === k);
  const numeroDe = doNumero ? { instancia_id: doNumero.id, vendedor_id: doNumero.vendedor_id } : null;
  if (doNumero && !pelaPessoa) return { instancia_id: doNumero.id, vendedor_id: doNumero.vendedor_id, semDono: false, numeroDe };
  const resp = chat?.assignedAgentUserId ? lista.find((i) => i.profiles?.crm_user_id === chat.assignedAgentUserId) : null;
  if (resp) return { instancia_id: resp.id, vendedor_id: resp.vendedor_id, semDono: !doNumero, numeroDe };
  const { data: negs } = await sb.from("crm_vendas").select("campos").eq("org_id", org.id).eq("chat_id", chat.id).limit(5);
  for (const n of (negs ?? []) as any[]) for (const campo of ["sdr-2", "sdr"]) {
    const nome = semAcento(n.campos?.[campo]);
    const v = nome ? lista.find((i) => i.profiles?.ativo !== false && semAcento(i.profiles?.nome) === nome) : null;
    if (v) return { instancia_id: v.id, vendedor_id: v.vendedor_id, semDono: !doNumero, numeroDe };
  }
  return null;
}
// quem fez a mudanca (data.actor do aviso): pessoa (userId), automacao do CRM (flowId) ou integracao (apiKeyId: site, scripts)
// (supabase/crm_etapas_quem_moveu.sql). Sem actor no aviso: null.
function atorDoAviso(corpo: any): { tipo: string; id: string | null } | null {
  const a = corpo?.data?.actor;
  if (!a || typeof a !== "object") return null;
  if (a.userId) return { tipo: "pessoa", id: String(a.userId) };
  if (a.flowId) return { tipo: "automacao", id: String(a.flowId) };
  if (a.apiKeyId) return { tipo: "integracao", id: String(a.apiKeyId) };
  return typeof a.type === "string" ? { tipo: a.type, id: null } : null;
}
async function gravarEtapa(org: Org, chat: any, corpo: any) {
  const ator = atorDoAviso(corpo);
  const movido = { movido_por_tipo: ator?.tipo ?? null, movido_por_crm_id: ator?.id ?? null };
  const patch = corpo?.data?.patch?.status ?? corpo?.data?.status;
  const doAviso = etapaDoAviso(corpo) ?? (typeof patch === "string" ? patch : null);
  const etapa = String(doAviso ?? chat?.status ?? "");
  if (!ehEtapa(etapa)) return;
  // entrada de lead (Lead novo, Lead trafego, Formulario abandonado) de qualquer numero, mesmo sem vendedor no sistema
  // (ex.: Comercial inbound): vai para crm_entradas, que o KPI "Leads novos" conta por telefone (supabase/crm_entradas.sql)
  const fone = String(chat?.contact?.phoneE164 ?? "").replace(/\D/g, "").replace(/^55/, "");
  if (/lead_novo$|trafego|formulario/.test(etapa) && fone.length >= 10)
    await sb.from("crm_entradas").upsert({ org_id: org.id, conversa_crm_id: chat.id, etapa, telefone_chave: fone.slice(0, 2) + fone.slice(-8), instancia: chat?.instance?.name ?? null, criada_crm_em: chat?.createdAt ?? null },
      { onConflict: "conversa_crm_id,etapa", ignoreDuplicates: true });
  let { data: conv } = await sb.from("crm_conversas").select("id,vendedor_id,crm_instancias(vendedor_id)").eq("org_id", org.id).eq("id", chat.id).maybeSingle();
  // cartao ja conhecido: vale o responsavel de AGORA (a automacao do CRM troca o responsavel na inscricao). Weevo: todo cartao;
  // outras empresas: so cartao em numero sem dono. Sem dono pela regra (Weevo), o cartao fica sem vendedor e nao conta.
  if (conv && (PELO_RESPONSAVEL.has(org.slug) || !(conv as any).crm_instancias?.vendedor_id)) {
    const d = await donoDoCartao(org, chat);
    const novo = d?.vendedor_id ?? (PELO_RESPONSAVEL.has(org.slug) ? null : conv.vendedor_id);
    if (novo !== conv.vendedor_id && (d || PELO_RESPONSAVEL.has(org.slug))) {
      await sb.from("crm_conversas").update({ vendedor_id: novo, responsavel_crm_id: chat.assignedAgentUserId ?? null }).eq("id", conv.id);
      conv = { ...conv, vendedor_id: novo };
    }
  }
  if (!conv) {
    // cartao novo que a sincronizacao (volta de ~45 min) ainda nao puxou (ex.: Francisco Celio, 26/11, inscrito 17 min apos
    // criado): cria a conversa aqui (dono pela regra de donoDoCartao); o gatilho de crm_etapas grava a etapa.
    const dono = await donoDoCartao(org, chat);
    if (!dono) return;
    // a instancia do CRM fica ligada ao dono do NUMERO (null se nao e de vendedor), nunca ao responsavel do cartao
    await sb.from("crm_instancias").upsert({ id: chat.instance.id, nome: chat.instance.name, telefone: chat.instance.phoneE164, status: chat.instance.status,
      provider: chat.instance.provider, instancia_id: dono.numeroDe?.instancia_id ?? null, vendedor_id: dono.numeroDe?.vendedor_id ?? null,
      org_id: org.id, atualizado_em: new Date().toISOString() });
    const { error } = await sb.from("crm_conversas").insert({
      id: chat.id, org_id: org.id, crm_instancia_id: chat.instance.id, vendedor_id: dono.vendedor_id, status: etapa,
      responsavel_crm_id: chat.assignedAgentUserId ?? null, contato_crm_id: chat.contact?.id ?? null, contato_nome: chat.contact?.name ?? null,
      telefone: chat.contact?.phoneE164 ?? null, tags: (chat.tags || []).map((t: any) => t.name), origem: chat.deal?.originLabel ?? null,
      negocio_status: chat.deal?.status ?? null, negocio_valor_cents: chat.deal?.valueCents ?? null, ultima_msg_em: chat.lastMessageAt ?? null,
      criada_crm_em: chat.createdAt ?? null, raw: chat, sincronizada_em: new Date().toISOString(),
    });
    if (error) console.error("[crm-vendas] conversa nova:", error.message.slice(0, 120));
    // o aviso chega na hora da mudanca, mas so e registrado em crm_eventos no fim: o gatilho (crm_etapa_quando) ainda nao
    // o ve e usaria a criacao do cartao. A mudanca e AGORA.
    else await sb.from("crm_etapas").update({ em: new Date().toISOString(), ...movido }).eq("conversa_id", chat.id).eq("etapa", etapa);
    return; // o gatilho ja gravou a etapa
  }
  const { data: ult } = await sb.from("crm_etapas").select("id,etapa,movido_por_tipo").eq("conversa_id", conv.id).order("em", { ascending: false }).limit(1).maybeSingle();
  if (ult?.etapa === etapa) {
    // a sincronizacao ja gravou esta entrada (sem o aviso ainda): completa quem moveu
    if (!ult.movido_por_tipo && ator) await sb.from("crm_etapas").update(movido).eq("id", ult.id);
    return;
  }
  await sb.from("crm_etapas").insert({ org_id: org.id, conversa_id: conv.id, vendedor_id: conv.vendedor_id, etapa, anterior: ult?.etapa ?? null, ...movido });
}

// ---------- aviso do CRM: um cartao mudou de etapa ----------
async function tratarEvento(org: Org, corpo: any) {
  const chave = Deno.env.get(org.crm_segredo) || "";
  const evento = String(corpo?.event ?? corpo?.type ?? corpo?.eventType ?? corpo?.name ?? "").slice(0, 60);
  const registrar = (chat: string | null, acao: string) => sb.from("crm_eventos").insert({ org: org.slug, evento, chaves: formaDoAviso(corpo ?? {}), chat_id: chat, acao,
    ator_tipo: atorDoAviso(corpo)?.tipo ?? null, ator_id: atorDoAviso(corpo)?.id ?? null });
  if (!chave || !corpo || typeof corpo !== "object") { await registrar(null, "sem_corpo_ou_chave"); return; }

  // candidatos a id da conversa: primeiro as chaves que falam de chat/conversa, depois qualquer id
  const prioritarios = new Set<string>(), outros = new Set<string>();
  const coletar = (v: any, k = "", nivel = 0) => {
    if (v == null || nivel > 5) return;
    if (typeof v === "string") { if (UUID.test(v)) (/chat|conversation|conversa/i.test(k) ? prioritarios : outros).add(v); return; }
    if (Array.isArray(v)) { v.slice(0, 5).forEach((x) => coletar(x, k, nivel + 1)); return; }
    if (typeof v === "object") for (const [kk, x] of Object.entries(v)) coletar(x, kk, nivel + 1);
  };
  coletar(corpo);
  let chat: any = null;
  for (const id of [...prioritarios, ...outros].slice(0, 5)) {
    const r = await q5(`/conversations/${id}`, chave);
    if (r.status === 200 && r.corpo?.contact?.id) { chat = r.corpo; break; }
  }
  if (!chat) { await registrar(null, "conversa_nao_achada"); return; }
  // historico de etapas (25/11/2026): o aviso chega a cada mudanca de etapa, mesmo que logo depois a conversa seja
  // encerrada (ai a sincronizacao so ve "closed" e a etapa se perde). Grava a etapa aqui tambem; falha nao atrapalha a venda.
  await gravarEtapa(org, chat, corpo).catch((e) => console.error("[crm-vendas] etapa:", String((e as Error).message).slice(0, 120)));

  const contato = chat.contact.id as string;
  const salvos = ((await sb.from("crm_vendas").select("deal_id,chat_id,contato_crm_id,telefone,cliente,status,valor_cents,produto,produtos,campos").eq("org_id", org.id).eq("contato_crm_id", contato)).data ?? []) as any[];
  const tinhaGanho = salvos.some((s) => s.chat_id === chat.id && s.status === "won");
  const comValor = chat.deal && chat.deal.status !== "lost" && (chat.deal.valueCents ?? 0) > 0;
  // entrou em "Inscrito no workshop" (status "waiting"): le o negocio mesmo com valor R$ 0. A cortesia (produto com 100% de
  // desconto) ficava com a copia de quando o negocio foi aberto, sem produto, e o Cabueta a tratava como negocio vazio (07/12/2026)
  const inscrito = chat.status === "waiting" && chat.deal && chat.deal.status !== "lost";
  if (!ganhoNaLista(chat) && !tinhaGanho && !comValor && !inscrito && !salvos.some((s) => s.chat_id === chat.id && (s.produtos ?? []).length)) { await registrar(chat.id, "ignorado_sem_venda"); return; }

  const chatsSis = ((await sb.from("crm_conversas").select("id,vendedor_id,telefone,contato_nome").eq("org_id", org.id).eq("raw->contact->>id", contato)).data ?? []) as any[];
  const info: Info = { telefone: digitos(chat.contact.phoneE164) ?? digitos(chatsSis[0]?.telefone), nome: chat.contact.name ?? chatsSis[0]?.contato_nome ?? null, chats: new Map(chatsSis.map((x) => [x.id, x.vendedor_id])) };
  info.chats.set(chat.id, info.chats.get(chat.id) ?? null);
  const res = await lerContato({ org, chave, perfis: await perfisDaEmpresa(org), salvo: new Map(salvos.map((s) => [s.deal_id, s])), rever: Date.now() - 6 * 3600_000 }, contato, info);
  await registrar(chat.id, res.ok ? (ganhoNaLista(chat) ? "venda_lida" : "venda_desfeita_lida") : "falha_na_leitura");
}

const orgPorSlug = async (slug: string) => ((await sb.from("organizacoes").select("id,slug,crm_segredo").eq("slug", slug).not("crm_segredo", "is", null).maybeSingle()).data ?? null) as Org | null;
const semSegredos = (w: any) => ({ id: w.id, url: String(w.url ?? "").split("?")[0], events: w.events, fields: w.fields, ativo: w.active, falhas_seguidas: w.consecutive_failures, ultimo_sucesso: w.last_success_at, ultima_falha: w.last_failure_at, motivo_da_falha: String(w.last_failure_reason ?? "").slice(0, 120), desativado_em: w.disabled_at, criado_em: w.created_at });

Deno.serve(async (req) => {
  const u = new URL(req.url);

  // 1) aviso do CRM (webhook): ?k=<segredo>&org=<slug>. Responde logo e le o cliente em seguida.
  if (u.searchParams.has("k")) {
    const { data: sg } = await sb.from("crm_webhook_segredo").select("token").eq("id", 1).maybeSingle();
    if (!sg?.token || u.searchParams.get("k") !== sg.token) return json({ erro: "nao autorizado" }, 401);
    const corpo = await req.json().catch(() => null);
    const trabalho = (async () => {
      try { const org = await orgPorSlug(u.searchParams.get("org") || "weevo"); if (org) await tratarEvento(org, corpo); }
      catch (e) { console.error("[crm-vendas] evento:", String((e as Error).message).slice(0, 120)); }
    })();
    const er = (globalThis as any).EdgeRuntime;
    if (er?.waitUntil) er.waitUntil(trabalho); else await trabalho;
    return json({ ok: true });
  }

  // 2) relogio (pg_cron) e administracao
  const { data: tk } = await sb.from("crm_sync_token").select("token").eq("id", 1).single();
  if (!tk || req.headers.get("x-crm-sync-token") !== tk.token) return json({ erro: "nao autorizado" }, 401);

  const acao = u.searchParams.get("acao");
  if (acao) {
    const org = await orgPorSlug(u.searchParams.get("org") || "weevo");
    const chave = org ? Deno.env.get(org.crm_segredo) || "" : "";
    if (!org || !chave) return json({ erro: "empresa sem chave do CRM" }, 400);
    const lista = await q5("/webhooks", chave);
    if (lista.status !== 200) return json({ erro: "o CRM recusou listar webhooks (permissao webhooks:manage)", status: lista.status }, 502);
    const nossos = ((lista.corpo ?? []) as any[]).filter((w) => String(w.url ?? "").startsWith(`${SITE}/functions/v1/crm-vendas`));
    if (acao === "webhooks") return json({ webhooks: ((lista.corpo ?? []) as any[]).map(semSegredos), eventos_recentes: (await sb.from("crm_eventos").select("recebido_em,evento,chaves,acao").order("recebido_em", { ascending: false }).limit(10)).data });
    if (acao === "assinar") {
      if (nossos.length) return json({ ja_existe: true, webhook: semSegredos(nossos[0]) });
      const { data: sg } = await sb.from("crm_webhook_segredo").select("token").eq("id", 1).single();
      const r = await q5("/webhooks", chave, { method: "POST", corpo: { url: `${SITE}/functions/v1/crm-vendas?k=${sg!.token}&org=${org.slug}`, events: ["conversation.updated"], fields: ["status"] } });
      return json({ status: r.status, webhook: r.status < 300 ? semSegredos(r.corpo) : undefined, erro: r.status >= 300 ? r.corpo : undefined }, r.status < 300 ? 200 : 502);
    }
    if (acao === "remover") {
      const id = u.searchParams.get("id");
      if (!id || !nossos.some((w) => w.id === id)) return json({ erro: "so removo webhook que aponta para esta funcao" }, 400); // nunca mexe no da Q5 (gestao)
      const r = await q5(`/webhooks/${id}`, chave, { method: "DELETE" });
      return json({ status: r.status });
    }
    return json({ erro: "acao desconhecida" }, 400);
  }

  // relogio: varre e le o que mudou (uma rodada por vez)
  if (!(await sb.rpc("pegar_vez", { p_nome: "crm-vendas", p_segundos: 170 })).data) return json({ ok: true, pulou: "ja esta rodando" });
  try {
    const ate = Date.now() + LIMITE_MS;
    const { data: orgs } = await sb.from("organizacoes").select("id,slug,crm_segredo").not("crm_segredo", "is", null).order("criado_em");
    const out = [];
    for (const o of orgs ?? []) {
      try { out.push(await varrerEmpresa(o as Org, ate)); }
      catch (e) { console.error(`[crm-vendas] ${o.slug}:`, String((e as Error).message).slice(0, 120)); out.push({ empresa: o.slug, erro: "falhou" }); }
    }
    console.log("[crm-vendas]", JSON.stringify(out));
    return json({ ok: true, resultado: out });
  } finally {
    await sb.rpc("soltar_vez", { p_nome: "crm-vendas" });
  }
});
