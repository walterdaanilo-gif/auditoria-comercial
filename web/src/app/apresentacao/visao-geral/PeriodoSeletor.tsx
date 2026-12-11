"use client";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";

const PRESETS: [string, string][] = [["mes", "Mês atual"], ["semana", "Semana atual"], ["hoje", "Hoje"], ["livre", "Datas livres"]];

// Seletor do periodo na tela da TV (Visao geral). Troca o endereco (?p=... ou ?de=...&ate=...) e a tela recalcula no servidor.
// O endereco guarda a escolha: o refresh automatico da TV continua no mesmo periodo.
// chave "p" (11/12/2026): periodo proprio do bloco "Por pessoa" (?pp=..., ?pde=...&pate=...). Sem ele (seguir), o bloco usa o
// periodo de cima. Cada seletor so mexe nas proprias chaves do endereco: trocar um nao desfaz o outro.
export default function PeriodoSeletor({ p, de, ate, detalhe, chave = "", seguir = false, compacto = false }:
  { p: string; de: string; ate: string; detalhe: string; chave?: "" | "p"; seguir?: boolean; compacto?: boolean }) {
  const router = useRouter();
  const caminho = usePathname();
  const k = (n: string) => chave + n; // "p" -> pp, pde, pate
  const inicial = seguir ? "" : PRESETS.some(([v]) => v === p) ? p : "livre"; // "7" e "30" (atalhos antigos) aparecem como datas livres
  const [preset, setPreset] = useState(inicial);
  const [d1, setD1] = useState(de), [d2, setD2] = useState(ate);
  useEffect(() => { setPreset(inicial); setD1(de); setD2(ate); }, [inicial, de, ate]);

  const ir = (q: Record<string, string>) => {
    const u = new URLSearchParams(window.location.search);
    for (const n of ["p", "de", "ate"]) u.delete(k(n));
    for (const [n, v] of Object.entries(q)) u.set(k(n), v);
    const s = u.toString();
    router.push(s ? `${caminho}?${s}` : caminho);
  };
  const trocarPreset = (v: string) => { setPreset(v); if (v !== "livre") ir(v ? { p: v } : {}); };
  const trocarData = (a: string, b: string) => { setD1(a); setD2(b); if (a && b) ir({ de: a <= b ? a : b, ate: a <= b ? b : a }); };
  const opcoes: [string, string][] = chave ? [["", "Igual ao de cima"], ...PRESETS] : PRESETS;
  const id = `vg-periodo${chave}`;

  return (
    <div className="row cd" style={{ borderRadius: 999, padding: compacto ? "2px 14px" : "8px 18px", gap: compacto ? 8 : 10, flexShrink: 0 }}>
      <label htmlFor={id} className="lb nw" style={{ fontSize: compacto ? 13 : 15 }}>Período</label>
      <select id={id} value={preset} onChange={(e) => trocarPreset(e.target.value)} aria-label={chave ? "Período do bloco Por pessoa" : "Período mostrado na TV"}
        style={{ cursor: "pointer", fontWeight: 700, fontSize: compacto ? 16 : 21, borderRadius: 8, padding: "2px 4px" }}>
        {opcoes.map(([v, t]) => <option key={v || "igual"} value={v}>{t}</option>)}
      </select>
      {preset === "livre" && (
        <span className="row" style={{ gap: 8, flexShrink: 0 }}>
          <input type="date" aria-label="Data inicial" value={d1} max={d2 || undefined} onChange={(e) => trocarData(e.target.value, d2)} style={{ fontSize: compacto ? 15 : 18, fontVariantNumeric: "tabular-nums", flexShrink: 0, minWidth: "8.6em" }} />
          <span className="mu">a</span>
          <input type="date" aria-label="Data final" value={d2} min={d1 || undefined} onChange={(e) => trocarData(d1, e.target.value)} style={{ fontSize: compacto ? 15 : 18, fontVariantNumeric: "tabular-nums", flexShrink: 0, minWidth: "8.6em" }} />
        </span>
      )}
      {/* nas datas livres o intervalo ja aparece nos campos: mostra so os dias uteis (antes repetia e sobrepunha as datas) */}
      {preset !== "" && <span className="mu nw" style={{ flexShrink: 0, fontSize: compacto ? 15 : undefined }}>{preset === "livre" ? detalhe.split(" · ").slice(1).join(" · ") : detalhe}</span>}
    </div>
  );
}
