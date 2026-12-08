import { Link } from "react-router-dom";
import type { Restaurante } from "../api/types";
import { reais } from "../store";

export function CartaoRestaurante({ r }: { r: Restaurante }) {
  return (
    <Link to={`/restaurante/${r.id}`} className={`restaurante${r.aberto ? "" : " restaurante--fechado"}`}>
      <span className="restaurante__logo" style={{ background: r.cor }} aria-hidden>
        {r.urlImagem ? <img src={r.urlImagem} alt="" loading="lazy" /> : r.icone}
      </span>
      <span className="restaurante__info">
        <span className="restaurante__nome">{r.nome}</span>
        <span className="restaurante__meta">
          {r.nota !== undefined ? <><span className="nota">★ {r.nota.toFixed(1)}</span> · </> : null}
          {r.categoria} · {r.tempoMin}-{r.tempoMax} min
        </span>
        <span className="frete">{r.aberto ? `Entrega a partir de ${reais(r.freteCentavos)}` : "Fechado agora"}</span>
      </span>
    </Link>
  );
}
