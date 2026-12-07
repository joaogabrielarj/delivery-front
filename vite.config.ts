import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// O proxy evita CORS no desenvolvimento: o front chama /api/<serviço> e o Vite repassa
// para o serviço local (portas do compose do delivery-financeiro).
const destino = (porta: number) => ({
  target: `http://127.0.0.1:${porta}`,
  changeOrigin: true,
  rewrite: (caminho: string) => caminho.replace(/^\/api\/[a-z]+/, ''),
})

// Catálogo (Eq. 2): direto no Render; /api/catalogo/<serviço>/api/... vira https://catalogo-<serviço>.onrender.com/api/...
const catalogo = (servico: string) => ({
  target: `https://catalogo-${servico}.onrender.com`,
  changeOrigin: true,
  secure: true,
  rewrite: (caminho: string) => caminho.replace(new RegExp(`^/api/catalogo/${servico}`), ''),
})

const proxy = {
  '/api/catalogo/busca': catalogo('busca'),
  '/api/catalogo/restaurantes': catalogo('restaurantes'),
  '/api/catalogo/cardapio': catalogo('cardapio'),
  '/api/identidade': destino(8001),
  '/api/pedidos': destino(8008),
  '/api/pagamentos': destino(8013),
  '/api/avaliacoes': destino(8015),
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  // `npm run build && npm run preview` serve o build de produção; os domínios de túnel são liberados para testar no celular.
  preview: { proxy, allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.app'] },
})
