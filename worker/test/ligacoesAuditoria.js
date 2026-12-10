// Ligacoes gravadas: transcricao antes dos audios de WhatsApp e auditoria a cada minuto, varias por vez, sem repetir
import assert from "node:assert/strict";
process.env.ANTHROPIC_API_KEY = "x"; process.env.TRANSCRIBE_API_KEY = "x";
const { fakeSupa } = await import("./fakeSupa.js");
const { auditarLigacoes } = await import("../src/auditor.js");
const { transcribePending } = await import("../src/transcribe.js");

const db = fakeSupa();
const VEND = "00000000-0000-0000-0000-0000000000c1";
db.tables.profiles = [{ id: VEND, nome: "Daniel", funcao: "sdr" }];
db.tables.audit_settings = [{ id: 1, auditoria_automatica: true }];
db.tables.config_auditoria = [{ id: 1, roteiro: "Roteiro de teste", criterios: ["abertura", "descoberta"] }];
for (const t of ["criterios_rubrica", "numeros_ignorados", "auditorias", "notificacoes", "conversas"]) db.tables[t] = [];

// 12 gravacoes enviadas de uma vez + 1 audio de WhatsApp: as ligacoes sao transcritas primeiro
db.tables.ligacoes = Array.from({ length: 12 }, (_, i) => ({ id: `l${String(i).padStart(2, "0")}`, vendedor_id: VEND, contato: `55849900000${String(i).padStart(2, "0")}`, audio_url: `${VEND}/ligacoes/${i}.mp3`, transcricao: null, origem: "manual", iniciada_em: new Date(Date.now() - i * 1000).toISOString() }));
db.tables.mensagens = [{ id: "m1", conversa_id: null, tipo: "audio", audio_url: `${VEND}/whatsapp/a.ogg`, transcricao: null }];
for (const l of db.tables.ligacoes) db.files.set(l.audio_url, Buffer.from("fake"));
db.files.set(`${VEND}/whatsapp/a.ogg`, Buffer.from("fake"));
let aoMesmoTempo = 0, pico = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async u => {
  assert(String(u).includes("audio/transcriptions"));
  aoMesmoTempo++; pico = Math.max(pico, aoMesmoTempo); await new Promise(r => setTimeout(r, 5)); aoMesmoTempo--;
  return { ok: true, json: async () => ({ text: "Fala Joao, bom dia, vamos marcar a reuniao?" }) };
};
assert.equal(await transcribePending(db), 13, "12 ligacoes + 1 audio");
assert.ok(db.tables.ligacoes.every(l => l.transcricao), "todas as ligacoes transcritas");
assert.equal(pico, 3, "3 transcricoes por vez");
// sem tempo: para antes e a proxima volta continua
db.tables.ligacoes.push({ id: "l99", vendedor_id: VEND, contato: "5584990000099", audio_url: `${VEND}/ligacoes/99.mp3`, transcricao: null, iniciada_em: new Date().toISOString() });
db.files.set(`${VEND}/ligacoes/99.mp3`, Buffer.from("fake"));
assert.equal(await transcribePending(db, { ate: Date.now() - 1 }), 0, "sem tempo: nada");
globalThis.fetch = realFetch;
db.tables.ligacoes.find(l => l.id === "l99").transcricao = "[nao foi possivel transcrever]";

// auditoria: varias por vez, sem repetir, sem a que nao foi transcrita; contexto igual ao das conversas
db.tables.conversas = [{ id: "c0", vendedor_id: VEND, instancia_id: "i1", contato: "5584990000000", telefone: "5584990000000", contato_nome: "Joao Lead", canal: "crm", data: new Date().toISOString().slice(0, 10), ultima_msg_em: new Date(Date.now() - 3600_000).toISOString() }];
db.tables.mensagens.push({ id: "h1", conversa_id: "c0", remetente: "cliente", texto: "me liga depois do almoco", tipo: "texto", enviada_em: new Date(Date.now() - 3600_000).toISOString() });
const prompts = [];
let chamadas = 0, simultaneas = 0, max = 0;
const ia = async (_u, o) => {
  prompts.push(JSON.parse(o.body).messages[0].content);
  chamadas++; simultaneas++; max = Math.max(max, simultaneas); await new Promise(r => setTimeout(r, 5)); simultaneas--;
  return { ok: true, json: async () => ({ content: [{ text: "```json\n" + JSON.stringify({ notas: [{ criterio: "abertura", nota: 4 }, { criterio: "descoberta", nota: 3 }], qualidade: "boa", etapa: "agendamento", efetiva: true, agendou: false, venda: { detectada: false }, gatilhos: {}, resumo: "r", pontos_fortes: "f", pontos_melhoria: "m", objecoes: "" }) + "\n```" }] }) };
};
assert.equal(await auditarLigacoes(db, { fetchImpl: ia }), 12);
assert.equal(chamadas, 12, "a transcricao com [..] nao e auditada");
assert.equal(max, 3, "3 auditorias por vez");
const pJoao = prompts.find(p => p.includes("Joao Lead"));
assert.ok(pJoao && pJoao.includes("Vendedor: Daniel") && pJoao.includes("LIGAÇÃO TELEFÔNICA") && pJoao.includes("me liga depois do almoco") && pJoao.includes("TRANSCRIÇÃO DA LIGAÇÃO"), "vendedor, lead, dia da ligacao e historico do lead, como nas conversas");
assert.equal(db.tables.auditorias.filter(a => a.ligacao_id).length, 12);
assert.equal(await auditarLigacoes(db, { fetchImpl: ia }), 0, "rodar de novo nao repete");
// numero ignorado fica de fora
db.tables.ligacoes.push({ id: "l50", vendedor_id: VEND, contato: "5584988887777", transcricao: "Oi, tudo bem?", iniciada_em: new Date().toISOString() });
db.tables.numeros_ignorados = [{ telefone: "5584988887777" }];
assert.equal(await auditarLigacoes(db, { fetchImpl: ia }), 0, "numero ignorado");
console.log("OK: ligacoes gravadas transcritas primeiro e auditadas a cada minuto, 3 por vez, sem repetir");
