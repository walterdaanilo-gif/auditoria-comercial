"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { atualizarTudoAgora, statusAtualizacao } from "../actions";

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

// "Atualizar" no cabecalho da Apresentacao. Ordem, para nao deixar a pessoa esperando:
// 1) recarrega a tela na hora, com o que ja esta no banco;
// 2) espera so as rotinas que mudam o faturamento (vendas e etapas do CRM), conferindo a cada 2 s, e recarrega de novo;
// 3) as rotinas pesadas (WhatsApp, auditoria por IA, ligacoes, follow-ups) terminam em segundo plano e a tela recarrega sozinha quando acabam.
// Fora disso, a tela se atualiza sozinha quando algum numero muda (AtualizaSozinha.tsx).
export default function BotaoAtualizarCrm({ estilo }: { estilo?: string }) {
  const router = useRouter();
  const [estado, setEstado] = useState<"parado" | "buscando" | "ok" | "erro">("parado");
  const rodada = useRef(0);

  async function esperar(ids: number[], tentativas: number) {
    let st = { prontos: 0, total: ids.length, falhas: 0 };
    for (let i = 0; i < tentativas && st.prontos < st.total; i++) { await espera(i === 0 ? 1500 : 2000); st = await statusAtualizacao(ids); }
    return st;
  }

  async function atualizar() {
    const minha = ++rodada.current;
    setEstado("buscando");
    try {
      const r = await atualizarTudoAgora();
      if (!r.essenciais?.length && !r.demais?.length) { setEstado("erro"); return; }
      router.refresh(); // ja mostra o que esta no banco
      let falhou = false;
      if (r.essenciais?.length) {
        const st = await esperar(r.essenciais, 22); // ate ~45 s
        router.refresh();
        falhou = st.prontos < st.total || st.falhas > 0;
      }
      setEstado(falhou ? "erro" : "ok");
      // o resto termina sozinho (ate 3 min); quando acabar, a tela se atualiza em silencio, se esta rodada ainda for a ultima
      if (r.demais?.length) void esperar(r.demais, 90).then(() => { if (minha === rodada.current) router.refresh(); }).catch(() => {});
    } catch {
      setEstado("erro");
    }
    setTimeout(() => setEstado((e) => (e === "buscando" ? e : "parado")), 6000);
  }

  const texto = { parado: "↻ Atualizar", buscando: "Atualizando…", ok: "✓ Atualizado", erro: "Atualizado em parte, tente de novo" }[estado];
  return (
    <button type="button" onClick={atualizar} disabled={estado === "buscando"} className={estilo ?? "bt nw"} aria-live="polite"
      title="Atualiza o painel: mostra o que já está no banco na hora, busca as vendas no CRM e deixa auditoria, WhatsApp, ligações e follow-ups terminando em segundo plano" style={estado === "buscando" ? { opacity: 0.7, cursor: "wait" } : undefined}>
      {texto}
    </button>
  );
}
