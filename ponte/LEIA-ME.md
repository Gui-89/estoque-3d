# Ponte GLM (monitor da farm)

Roda em um computador com Windows, ligado, na mesma rede das impressoras.

## Instalar (uma vez)
1. Instale o Node.js LTS (nodejs.org).
2. Copie a pasta `ponte` para o computador.
3. Crie a pasta `glm-ponte` dentro da sua pasta de usuário (`C:\Users\SEU_NOME\glm-ponte`).
4. Copie `config.exemplo.json` para lá com o nome `config.json` e preencha IP, número de série e código de acesso de cada impressora (tela da impressora, em Configurações > Rede/LAN e Dispositivo).
5. No console do Firebase (projeto estoque-3d): Configurações do projeto > Contas de serviço > Gerar nova chave privada. Salve na mesma pasta como `chave-firebase.json`.
6. Dê dois cliques em `iniciar.bat`.

Para ligar junto com o Windows: tecle Win+R, digite `shell:startup` e coloque ali um atalho do `iniciar.bat`.

## Segurança
- `chave-firebase.json` dá acesso total ao banco. Nunca envie ao GitHub nem por mensagem.
- O código de acesso das impressoras fica só no `config.json`, neste computador.

## Imprimir pelo sistema
1. No Bambu Studio, fatie e use "Exportar arquivo fatiado" (`.gcode.3mf`).
2. Salve em `C:\Users\SEU_NOME\glm-ponte\arquivos`.
3. Na aba Monitor, escolha impressora, arquivo e filamento.

A impressora precisa de cartão SD. O primeiro teste deve ser com você ao lado dela.
Se o envio funcionar mas a impressão não começar, acrescente `"urlBase": "file:///sdcard/"` na impressora, no `config.json`.

## Comandos
Em firmware recente, a Bambu pode recusar comandos fora do aplicativo dela. Se o status aparecer mas um comando não funcionar, será preciso ativar Modo LAN + Modo Desenvolvedor na impressora. Isso desliga a nuvem e o Bambu Handy.
