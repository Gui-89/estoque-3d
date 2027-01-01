# Compras Públicas (PNCP)

Acha compras de órgãos públicos (dispensas e pregões eletrônicos) com itens que a impressora 3D faz.

## Como funciona
1. **Coleta automática** (`compras/coletar.mjs`, rodada pelo GitHub Actions às 6h e 18h): puxa do PNCP as compras com propostas abertas, olha os itens de cada uma e guarda só as que têm itens imprimíveis em `compras/oportunidades.json`.
2. **Tela** (`analisador/compras.html`): lista, filtra, calcula custo e piso do lance com a IA, e analisa o edital (PDF) com os pontos: descrição, local de entrega, prazo de entrega, prazo de pagamento, quem pode participar, habilitação, amostra, garantia e critério da disputa.
3. **Piso do lance**: (custo + frete) × (1 + margem) ÷ (1 − impostos). Use como *valor final mínimo* no sistema do órgão: o Compras.gov.br dá os lances automáticos até esse piso.

## Primeira vez
1. Suba os arquivos (veja a lista no chat). O `compras.yml` vai em `.github/workflows/`.
2. No GitHub: **Actions → Coletar compras públicas → Run workflow**. Espere terminar (uns 5 min).
   - Se falhar com erro de conexão, o PNCP pode estar bloqueando os servidores do GitHub. Me avise (tem plano B pelo PC da ponte).
3. Abra `analisador/compras.html` (menu **Compras Públicas** no Print Scout).

## Aviso no Telegram (opcional)
Em **Settings → Secrets and variables → Actions** crie `TELEGRAM_TOKEN` e `TELEGRAM_CHAT_ID`. A cada coleta, as oportunidades novas boas chegam no celular.

## Ajustes (variáveis no `compras.yml`, em `env:`)
`MODALIDADES` (8 = dispensa, 6 = pregão eletrônico), `DIAS_A_FRENTE`, `VALOR_MAX_DISPENSA`, `LIMITE_DISPENSA` (art. 75, II: atualize todo ano).
