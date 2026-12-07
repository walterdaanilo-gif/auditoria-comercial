"use client";
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { marcaDosDados } from "../actions";

// A TV se atualiza sozinha, mas so quando algum numero mudou (07/12/2026):
// a cada 1 min pergunta ao servidor so a marca da ultima mudanca (consulta leve). Se mudou desde a ultima recarga,
// recarrega a tela, no maximo 1 vez a cada 5 min. Aba escondida (outra aba, tela bloqueada) nao pergunta nada.
const A_CADA_MS = 60_000, RECARGA_MIN_MS = 5 * 60_000;

export default function AtualizaSozinha() {
  const router = useRouter();
  const marca = useRef<string | null>(null);
  const ultimaRecarga = useRef(Date.now());

  useEffect(() => {
    let vivo = true;
    const conferir = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const agora = await marcaDosDados();
        if (!vivo || !agora) return;
        if (marca.current === null) { marca.current = agora; return; } // primeira leitura: so guarda
        if (agora === marca.current || Date.now() - ultimaRecarga.current < RECARGA_MIN_MS) return;
        marca.current = agora; ultimaRecarga.current = Date.now();
        router.refresh();
      } catch { /* sem rede: tenta no proximo minuto */ }
    };
    void conferir();
    const t = setInterval(conferir, A_CADA_MS);
    return () => { vivo = false; clearInterval(t); };
  }, [router]);

  return null;
}
