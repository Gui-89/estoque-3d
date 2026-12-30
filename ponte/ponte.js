// Ponte GLM: lê as impressoras Bambu da rede local e publica o status no Firestore.
// Configuração e chave ficam FORA do repositório: pasta "glm-ponte" no seu usuário.
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import mqtt from 'mqtt';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { juntar, resumir, montarComando } from './estado.js';
import { listarArquivos, enviarEImprimir } from './arquivos.js';
import { iniciarAlertas } from './alertas.js';

const PASTA = process.env.GLM_PONTE_DIR || join(homedir(), 'glm-ponte');
const ler = nome => {
  const arq = join(PASTA, nome);
  if(!existsSync(arq)){ console.error(`Falta o arquivo ${arq} (veja o LEIA-ME)`); process.exit(1); }
  return JSON.parse(readFileSync(arq, 'utf8').replace(/^\uFEFF/, ''));
};
const config = ler('config.json');
initializeApp({ credential: cert(ler('chave-firebase.json')) });
const db = getFirestore();
const log = (...a) => console.log(new Date().toLocaleTimeString('pt-BR'), ...a);

const impressoras = new Map();

for(const cfg of config.impressoras){
  const imp = { cfg, bruto:{}, conectada:false, recebeu:false, ultimaGravacao:0, assinatura:'', estado:'' };
  impressoras.set(cfg.id, imp);
  // A impressora usa certificado próprio, por isso rejectUnauthorized:false (só na rede local)
  const cli = mqtt.connect(`mqtts://${cfg.ip}:${cfg.porta || 8883}`, {
    username:'bblp', password:String(cfg.codigo), rejectUnauthorized:false, reconnectPeriod:5000
  });
  imp.cli = cli;
  cli.on('connect', () => {
    imp.conectada = true; log(cfg.nome, 'conectada');
    cli.subscribe(`device/${cfg.serial}/report`, () => pedirTudo(imp));
  });
  cli.on('close', () => { if(imp.conectada) log(cfg.nome, 'desconectada'); imp.conectada = false; });
  cli.on('error', e => log(cfg.nome, 'erro:', e.message));
  cli.on('message', (_, msg) => {
    try{
      const dados = JSON.parse(msg.toString());
      // A impressora responde a cada comando; guarda as recusas para mostrar no painel
      for(const r of [dados.print, dados.system]){
        if(r?.result && String(r.result).toLowerCase() === 'fail') avisar(imp, `A impressora recusou "${r.command}": ${r.reason || 'sem motivo informado'}`);
      }
      const { print } = dados;
      if(!print) return;
      imp.bruto = juntar(imp.bruto, print);
      if(print.gcode_state) imp.recebeu = true;
    }catch{ /* mensagem incompleta: ignora */ }
  });
  // Na A1, pedir o estado completo com muita frequência trava a impressora: a cada 5 min
  setInterval(() => imp.conectada && pedirTudo(imp), 5*60*1000);
}

function enviar(imp, corpo){ imp.cli.publish(`device/${imp.cfg.serial}/request`, JSON.stringify(corpo)); }
function avisar(imp, texto){ imp.aviso = { texto, em:Date.now() }; imp.ultimaGravacao = 0; log(imp.cfg.nome, texto); }
function pedirTudo(imp){ enviar(imp, { pushing:{ sequence_id:'0', command:'pushall' } }); }

// Grava quando o estado muda, a cada 30 s se algo mudou, ou a cada 60 s como sinal de vida
async function publicar(){
  for(const [id, imp] of impressoras){
    const r = resumir(imp.bruto);
    if(!imp.recebeu) r.estado = 'DESCONHECIDO';
    const dados = { nome:imp.cfg.nome, modelo:imp.cfg.modelo || 'A1', conectada:imp.conectada, aviso:imp.aviso || null, ...r };
    const assinatura = JSON.stringify({ ...dados, bico:0, mesa:0 });
    const estado = `${imp.conectada}|${r.estado}|${r.erro}`;
    const agora = Date.now(), passou = agora - imp.ultimaGravacao;
    if(estado === imp.estado && passou < 60000 && !(assinatura !== imp.assinatura && passou >= 30000)) continue;
    try{
      await db.collection('impressoras').doc(id).set({ ...dados, atualizadoEm:agora });
      Object.assign(imp, { ultimaGravacao:agora, assinatura, estado });
    }catch(e){ log('Erro ao gravar no Firebase:', e.message); }
  }
}
setInterval(publicar, 3000);

// Remove do painel impressoras que saíram do config.json
db.collection('impressoras').get()
  .then(s => s.docs.filter(d => !impressoras.has(d.id)).forEach(d => d.ref.delete()))
  .catch(e => log('Erro no Firebase:', e.message));

// Arquivos prontos para imprimir (pasta glm-ponte/arquivos)
const PASTA_ARQ = join(PASTA, 'arquivos');
mkdirSync(PASTA_ARQ, { recursive:true });
let listaAnterior = '';
async function publicarArquivos(){
  try{
    const lista = listarArquivos(PASTA_ARQ);
    const texto = JSON.stringify(lista);
    if(texto === listaAnterior) return;
    await db.collection('farm').doc('arquivos').set({ lista });
    listaAnterior = texto;
  }catch(e){ log('Erro ao listar arquivos:', e.message); }
}
publicarArquivos(); setInterval(publicarArquivos, 15000);

async function imprimir(imp, pedido){
  if(imp.enviando) return avisar(imp, 'Já existe um envio em andamento');
  if(!['IDLE','FINISH','FAILED'].includes(imp.bruto.gcode_state)) return avisar(imp, 'A impressora não está livre');
  imp.enviando = true;
  try{
    enviar(imp, await enviarEImprimir(PASTA_ARQ, imp.cfg, pedido));
    avisar(imp, `Arquivo ${pedido.arquivo} enviado`);
  }catch(e){ avisar(imp, 'Falha no envio: ' + e.message); }
  imp.enviando = false;
}

// Comandos pedidos pelo painel
db.collection('comandos_farm').onSnapshot(snap => {
  snap.docChanges().filter(c => c.type === 'added').forEach(async ({ doc }) => {
    const pedido = doc.data();
    const { impressora, acao } = pedido;
    const imp = impressoras.get(impressora);
    const idade = Date.now() - doc.createTime.toMillis();
    // Apaga antes de executar, para nunca repetir o comando se a ponte reiniciar
    try{ await doc.ref.delete(); }catch(e){ return log('Não consegui apagar o comando:', e.message); }
    const comando = montarComando(pedido);
    if(!imp?.conectada || idade > 120000) return log('Comando ignorado (antigo ou impressora fora do ar)');
    log(imp.cfg.nome, 'comando:', acao);
    if(acao === 'print') await imprimir(imp, pedido);
    else if(comando) enviar(imp, comando);
  });
}, e => log('Erro ao ouvir comandos:', e.message));

log(`Ponte iniciada com ${impressoras.size} impressora(s)`);

// Avisos do Radar no celular (só liga se houver "telegram" no config.json)
try{ iniciarAlertas({ db, config, log }); }catch(e){ log('Avisos do Radar não iniciaram:', e.message); }
