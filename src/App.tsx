import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { Cadastro } from "./pages/Cadastro";
import { Carrinho } from "./pages/Carrinho";
import { Entrar } from "./pages/Entrar";
import { EntregadorPage } from "./pages/Entregador";
import { PainelCardapio } from "./pages/PainelCardapio";
import { PainelLoja } from "./pages/PainelLoja";
import { Home } from "./pages/Home";
import { PedidoPage, PedidosPage } from "./pages/Pedido";
import { RestaurantePage } from "./pages/Restaurante";
import { RetornoLogin } from "./pages/RetornoLogin";
import { Status } from "./pages/Status";
import { Provedores } from "./store";

export default function App() {
  return (
    <Provedores>
      <BrowserRouter>
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<Home />} />
            <Route path="restaurante/:id" element={<RestaurantePage />} />
            <Route path="carrinho" element={<Carrinho />} />
            <Route path="entrar" element={<Entrar />} />
            <Route path="cadastro" element={<Cadastro />} />
            <Route path="oauth/callback" element={<RetornoLogin />} />
            <Route path="pedidos" element={<PedidosPage />} />
            <Route path="pedido/:id" element={<PedidoPage />} />
            <Route path="loja" element={<PainelLoja />} />
            <Route path="loja/:id/cardapio" element={<PainelCardapio />} />
            <Route path="entregador" element={<EntregadorPage />} />
            <Route path="status" element={<Status />} />
            <Route path="*" element={<p className="vazio">Página não encontrada.</p>} />
          </Route>
        </Routes>
      </BrowserRouter>
    </Provedores>
  );
}
