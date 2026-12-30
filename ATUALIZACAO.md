# Atualização do analisador (Print Scout + Radar)

Copie os arquivos desta pasta para o repositório, mantendo as pastas, e faça o commit.
Rode `npm test` (precisa do Node 20 ou mais novo) para conferir as 26 verificações das regras.

## Arquivos novos
- `custos-regras.js`: a conta de custo da Calculadora, usada por Radar e Print Scout
- `calendario-regras.js`: datas fortes (saiu da aba Negócio) e nichos de cada data
- `analisador/scout-regras.js`: junta as ideias da IA com os dados medidos no Radar
- `ponte/alertas.js` e `ponte/regras-radar.js`: avisos no Telegram
- `tests/` e `package.json`: testes das regras

## Arquivos alterados
`negocio.js`, `analisador/app.js`, `analisador/index.html`, `analisador/style.css`, `analisador/firebase-config.js`,
`analisador/radar.js`, `analisador/radar.html`, `analisador/radar-regras.js`, `ponte/ponte.js`, `ponte/config.exemplo.json`, `ponte/LEIA-ME.md`

## Antes de usar
- Regras do Firestore (projeto estoque-3d): o Radar passa a ler `filamentos` e `modelos` e a gravar `radar/custos`;
  o Print Scout passa a ler `radar/custos`, `filamentos` e `radar_nichos` pelo login do GLM Studio. Confirme que seus dois e-mails podem.
- Avisos: siga a seção "Avisos do Radar no celular" do `ponte/LEIA-ME.md` e reinicie a ponte (cópia nova da pasta `ponte`).
