import { useCallback, useEffect, useState } from "react";
import { servicosMonitorados, verificarServico, versaoDoZeppel, type Caminho, type SaudeServico } from "../api";

// Painel de saúde da integração: um endpoint de saúde por serviço, consultado pelo mesmo caminho que
// as telas usam. Abra uns minutos antes da demo: a primeira consulta também acorda o Render.

const ROTULO_CAMINHO: Record<Caminho, string> = {
  gateway: "Gateway (Caddy → Render)",
  "mesmo domínio": "Mesmo domínio (VPS)",
  direto: "Direto (CORS liberado)",
};

// Depois deste tempo sem resposta, o serviço provavelmente está acordando no Render.
const ACORDANDO_MS = 5000;

type Linha = SaudeServico | "verificando" | "acordando";

export function Status() {
  const servicos = servicosMonitorados();
  const [resultados, setResultados] = useState<Record<string, Linha>>({});
  const [versao, setVersao] = useState("");
  const [verificadoEm, setVerificadoEm] = useState<Date | null>(null);

  const verificar = useCallback(() => {
    const lista = servicosMonitorados();
    setResultados(Object.fromEntries(lista.map((s) => [s.url, "verificando" as const])));
    setVerificadoEm(null);
    const lento = setTimeout(() => {
      setResultados((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === "verificando" ? "acordando" : v])));
    }, ACORDANDO_MS);
    // Todos ao mesmo tempo: o tempo total é o do serviço mais lento, não a soma.
    void Promise.all(
      lista.map(async (s) => {
        const r = await verificarServico(s);
        setResultados((atual) => ({ ...atual, [s.url]: r }));
      }),
    ).then(() => {
      clearTimeout(lento);
      setVerificadoEm(new Date());
    });
  }, []);

  useEffect(() => {
    verificar();
    void versaoDoZeppel().then(setVersao);
  }, [verificar]);

  const prontos = servicos.filter((s) => {
    const r = resultados[s.url];
    return typeof r === "object" && r.ok;
  }).length;
  const emAndamento = Object.values(resultados).some((r) => typeof r === "string");
  const equipes = [...new Set(servicos.map((s) => s.equipe))];

  return (
    <section className="painel">
      <div className="painel-item__topo">
        <div>
          <h1>Status da integração</h1>
          <p className="mudo">
            {prontos} de {servicos.length} serviços no ar
            {verificadoEm ? ` · verificado às ${verificadoEm.toLocaleTimeString("pt-BR")}` : ""}
            {versao ? ` · Zeppel ${versao === "local" ? "local" : versao.slice(0, 7)}` : ""}
          </p>
        </div>
        <button type="button" className="botao botao--pequeno" onClick={verificar} disabled={emAndamento}>
          {emAndamento ? "Verificando…" : "Verificar de novo"}
        </button>
      </div>

      {equipes.map((equipe) => (
        <div key={equipe} className="cartao painel-item">
          <h2>Equipe {equipe}</h2>
          {servicos
            .filter((s) => s.equipe === equipe)
            .map((s) => {
              const r = resultados[s.url];
              const estado = typeof r === "object" ? (r.ok ? "ok" : "fora") : r === "acordando" ? "acordando" : "verificando";
              return (
                <div key={s.url} className="status-linha">
                  <span className={`status-ponto status-ponto--${estado}`} aria-hidden />
                  <div className="status-linha__texto">
                    <b>{s.servico}</b>
                    {!s.real ? <span className="etiqueta">mock</span> : null}
                    <span className="mudo"> · {s.papel}</span>
                    <div className="mudo status-linha__via">{ROTULO_CAMINHO[s.caminho]}</div>
                  </div>
                  <div className="status-linha__resultado">
                    {typeof r === "object" ? (
                      <>
                        <b className={r.ok ? "ok" : "erro"}>{r.ok ? "No ar" : "Fora"}</b>
                        <div className="mudo">
                          {r.ms < 1000 ? `${r.ms} ms` : `${(r.ms / 1000).toFixed(1)} s`} · {r.detalhe}
                        </div>
                      </>
                    ) : (
                      <span className="mudo">{r === "acordando" ? "Acordando no Render…" : "Verificando…"}</span>
                    )}
                  </div>
                </div>
              );
            })}
        </div>
      ))}

      <p className="mudo">
        Os serviços do Render dormem sem uso e levam até cerca de 80 s para acordar na primeira consulta. O Checkout
        (Eq. 3) está no ar, mas o Zeppel ainda registra o pedido no mock do Financeiro; o Pagamentos procura o
        pedido nas duas fontes, então o checkout da Eq. 3 também paga.
      </p>
    </section>
  );
}
