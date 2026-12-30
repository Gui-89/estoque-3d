import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, getDocs, arrayUnion, arrayRemove }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

import { taxaShopee } from "../taxas.js";
import { ritmo, classificar, tipo3d, nota, NICHOS_3D, tendencia, concorrencia, acharModelo, modelosParecidos, fatiado, potencial } from "./radar-regras.js";
import { configurar, custoPeca, precoKgDe, lucroPeca } from "../custos-regras.js";
import { proximas } from "../calendario-regras.js";

const app = initializeApp({ apiKey:"AIzaSyDEWD_R8z5dFFEhRQ1bUUpk9CCo47a7RHA", authDomain:"estoque-3d.firebaseapp.com", projectId:"estoque-3d",
  storageBucket:"estoque-3d.firebasestorage.app", messagingSenderId:"970757670839", appId:"1:970757670839:web:cf41d4c9ad4acac96c0a32" });
const db = getFirestore(app), auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const web = u => /^https:\/\//.test(u) ? esc(u) : '';
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const idNicho = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
let palavras = [], nichos = [], favoritos = {}, testes = {}, status = null, parar = [];
let filamentos = [], modelos = [], custosSalvos = {}, ligacoes = {}, ligando = null;

const SELO = { confirmado:'✅ Confirmado', quase:'🟡 Quase confirmado', observando:'👀 Observando' };
const PESO = { confirmado:0, quase:1, observando:2 };
const CAMPOS_CUSTO = ['precoKg','kwh','potenciaW','maquina','vidaH','embalagem','mao','outros','manut','perdaPct'];
const custosCfg = () => configurar(custosSalvos);
const tempoTxt = min => min < 60 ? `${Math.round(min)} min` : `${Math.floor(min/60)}h ${Math.round(min%60)}min`;
// Modelo da Oficina deste anúncio: o que você ligou, ou o achado pelo nome ('' = você disse que não é nenhum)
function modeloDe(item){
  const id = ligacoes[item.id];
  if(id === '') return null;
  if(id){ const m = modelos.find(x => x.id === id); return m ? { modelo:m, origem:'manual' } : null; }
  const auto = acharModelo(item, modelos);
  return auto ? { modelo:auto, origem:'auto' } : null;
}
function lucro(item){
  const n = id => Number($(id).value) || 0;
  const lig = modeloDe(item), usa = !!lig && fatiado(lig.modelo);
  const gramas = usa ? Number(lig.modelo.gramas) : n('c-gramas');
  const horas = usa ? Number(lig.modelo.tempoMin)/60 : n('c-horas');
  const custo = custoPeca({ gramas, horas }, custosCfg(), filamentos);
  const { lucro: l } = lucroPeca(item.preco, custo.total, taxaShopee(item.preco, 'shopee'));
  return { l, hora: horas > 0 ? l/horas : null, horas, gramas, custo:custo.total, lig:lig ? { ...lig, usa } : null };
}
const salvarLigacao = (id, valor) => setDoc(doc(db,'radar','config'), { ligacoes:{ [id]:valor } }, { merge:true }).catch(falhou);

function itensVisiveis(){
  const ver = $('ver').value;
  const vivos = new Map();
  nichos.forEach(n => n.itens.forEach(i => vivos.set(i.id, i)));
  if(ver === 'favoritos') return Object.entries(favoritos).map(([id,f]) => vivos.get(id) || { ...f, id });
  return ver ? (nichos.find(n => n.id === ver)?.itens || []) : [...vivos.values()];
}

function render(){
  $('nichos').innerHTML = palavras.map(p => `<button class="sec" data-tirar="${esc(p)}" title="Remover">${esc(p)} ✕</button>`).join('')
    || '<span class="num">Adicione pelo menos um nicho.</span>';
  const antes = $('ver').value;
  $('ver').innerHTML = '<option value="">Todos os nichos</option><option value="favoritos">⭐ Favoritos</option>' + nichos.map(n => `<option value="${esc(n.id)}">${esc(n.palavra)}</option>`).join('');
  $('ver').value = [...$('ver').options].some(o => o.value === antes) ? antes : '';
  renderStatus();
  renderDatas();
  lista();
}

// A ponte avisa o progresso; sem aviso há 6 minutos, considera que não está mais coletando
function renderStatus(){
  const p = status?.progresso;
  const coletando = !!p && Date.now() - p.em < 6*60e3;
  $('btn-parar').classList.toggle('oculto', !coletando);
  if(coletando){ $('status').textContent = `⏳ Coletando ${p.n} de ${p.total}: ${p.palavra}…`; return; }
  $('btn-parar').disabled = false;
  $('status').innerHTML = status?.em
    ? `Última coleta: ${new Date(status.em).toLocaleString('pt-BR')} · ${Number(status.feitos) || 0} nicho(s)${status.meus ? ` e ${Number(status.meus)} produto(s) seu(s)` : ''}${status.parada ? ' · parada por você' : ''}${status.erro ? ` · <span class="neg">erro em ${esc(status.erro)}</span>` : ''}`
    : 'Nenhuma coleta concluída ainda. Ela precisa da ponte ligada e das credenciais de afiliado.';
}
setInterval(renderStatus, 30e3);

function lista(){
  const ordem = $('ordem').value, favs = $('ver').value === 'favoritos';
  const cfg = { min:Number($('f-min').value) || 0, max:Number($('f-max').value) || Infinity, recentes:$('f-recentes').checked };
  const fatia = Math.min(100, Math.max(1, Number($('c-fatia').value) || 10));
  const todos = itensVisiveis().map(i => ({ ...i, ...ritmo(i), tipo:tipo3d(i.nome), classe:classificar(i, cfg), ...lucro(i) }));
  // concorrência: medida entre os anúncios que já coletamos
  const base = [...new Map(nichos.flatMap(n => n.itens).map(i => [i.id, i])).values()];
  todos.forEach(i => {
    i.op = nota(i, { itens:base, lucroHora:i.hora, max:Number.isFinite(cfg.max) ? cfg.max : 150 });
    i.tend = tendencia(i);
    i.pot = potencial({ mes:i.mes, lucro:i.l, horas:i.horas }, fatia);
  });
  const itens = favs ? todos : todos.filter(i => i.classe && ($('f-tudo').checked || i.tipo !== 'não parece'));
  const SEM = -1e12;
  itens.sort((a,b) => ordem === 'nota' ? b.op.total - a.op.total : ordem === 'lucro' ? b.l - a.l
    : ordem === 'maquina' ? (b.hora ?? SEM) - (a.hora ?? SEM)
    : ordem === 'potencial' ? (b.pot?.lucroMes ?? SEM) - (a.pot?.lucroMes ?? SEM)
    : ordem === 'tendencia' ? (b.tend ? (b.tend.variacao ?? 1e6) : SEM) - (a.tend ? (a.tend.variacao ?? 1e6) : SEM) : ordem === 'vendas' ? (b.mes ?? -1) - (a.mes ?? -1) || b.vendas - a.vendas
    : (PESO[a.classe] ?? 3) - (PESO[b.classe] ?? 3) || (a.tipo === 'feito em 3D' ? 0 : 1) - (b.tipo === 'feito em 3D' ? 0 : 1) || b.vendas - a.vendas);
  const conta = c => itens.filter(i => i.classe === c).length;
  $('resumo').textContent = `${itens.length} de ${todos.length} anúncios · ${conta('confirmado')} confirmados, ${conta('quase')} quase, ${conta('observando')} em observação`;
  $('lista').innerHTML = itens.slice(0,100).map(i => `<div class="item">
    ${web(i.img) ? `<img src="${web(i.img)}" alt="" loading="lazy">` : '<span></span>'}
    <div><a href="${web(i.link)}" target="_blank" rel="noopener">${esc(i.nome)}</a>
      <div class="num">${SELO[i.classe] || 'Fora do critério hoje'} · ${i.tipo === 'feito em 3D' ? '🖨️ feito em 3D' : i.tipo === 'avaliar' ? '🤔 ver se dá para imprimir' : 'não parece imprimível'}</div>
      <div title="Procura até 40, lucro por hora até 30, pouca concorrência até 15, concorrente mal avaliado até 15"><b>Nota ${i.op.total}/100</b><span class="num"> · procura ${i.op.partes.procura}${i.op.estimada ? ' (estimada)' : ''} · lucro ${i.op.partes.lucro} · concorrência ${i.op.partes.concorrencia} (${i.op.conc} parecidos) · avaliação ${i.op.partes.avaliacao}</span></div>
      <div class="num">${brl(i.preco)} · ${Number(i.vendas).toLocaleString('pt-BR')} vendidos no total · ★ ${Number(i.nota).toFixed(1)} · ${esc(i.loja)}</div>
      <div class="num">${i.mes === null ? 'ritmo: medindo' : `<span class="alta">~${Math.round(i.mes)}/mês</span> (${i.dias} dia(s) medidos)`}
        · com seus custos: <span class="${i.l < 0 ? 'neg' : 'alta'}">${brl(i.l)}${i.hora === null ? '' : ` (${brl(i.hora)}/h de máquina)`}</span></div>
      <div class="num">${tendenciaTxt(i.tend)}</div>
      <div class="num">${potencialTxt(i.pot, fatia)}</div>
      <div class="num">${modeloTxt(i)}</div>
      <details><summary>🔎 Concorrência: ${i.op.conc} parecidos</summary><div class="conc">${concorrenciaTxt(concorrencia(i, base))}</div></details></div>
    <div><button class="sec" data-fav="${esc(i.id)}">${favoritos[i.id] ? '⭐ Salvo' : '☆ Salvar'}</button>
    <button class="sec" data-testar="${esc(i.id)}" ${testes[i.id] ? 'disabled' : ''}>${testes[i.id] ? '🧪 Na fila' : '🧪 Testar'}</button></div>
  </div>`).join('') || '<div class="caixa num">Nada dentro do critério ainda. Adicione nichos e deixe a ponte coletar por alguns dias.</div>';
}

const falhou = e => { $('status').textContent = 'Erro: ' + e.message; };

function tendenciaTxt(t){
  if(!t) return 'tendência: precisa de 10 dias medidos e algumas vendas';
  const sem = `${t.semana.toFixed(0)}/semana contra ${t.anterior.toFixed(0)}/semana antes`;
  if(t.sinal === 'acelerando') return `<span class="alta">📈 acelerando ${t.variacao === null ? '(saiu do zero)' : '+' + Math.round(t.variacao) + '%'}</span> · ${sem}`;
  if(t.sinal === 'esfriando') return `<span class="neg">📉 esfriando ${Math.round(t.variacao)}%</span> · ${sem}`;
  return `➡️ estável (${t.variacao === null ? '' : (t.variacao > 0 ? '+' : '') + Math.round(t.variacao) + '%, '}${sem})`;
}
function potencialTxt(p, fatia){
  return p ? `Se eu pegar ${fatia}% das vendas: ~${p.pecas.toFixed(1)} peças/mês · ${p.horasMaquina.toFixed(0)} h de máquina · <b class="${p.lucroMes < 0 ? 'neg' : 'alta'}">${brl(p.lucroMes)}/mês</b>`
    : 'potencial por mês: falta ritmo medido';
}
function modeloTxt(i){
  if(ligando === i.id){
    const opcoes = modelosParecidos(i, modelos).map(m => `<option value="${esc(m.id)}">${esc(m.nome)}${fatiado(m) ? ` · ${tempoTxt(m.tempoMin)} · ${Number(m.gramas)} g` : ' · não fatiado'}</option>`).join('');
    return `🗂️ <select data-escolher="${esc(i.id)}"><option value="">Escolha o modelo…</option>${opcoes}</select> <button class="sec" data-cancelar="1">Cancelar</button>`;
  }
  const l = i.lig;
  if(l && l.usa) return `🗂️ <b>Já tenho:</b> ${esc(l.modelo.nome)} (${l.origem === 'auto' ? 'achado pelo nome' : 'ligado por você'}) · ${tempoTxt(l.modelo.tempoMin)} · ${Number(l.modelo.gramas)} g · custo ${brl(i.custo)}
    <button class="sec" data-ligar="${esc(i.id)}">Trocar</button> <button class="sec" data-desligar="${esc(i.id)}">Não é esse</button>`;
  return `🗂️ ${l ? `Modelo "${esc(l.modelo.nome)}" ainda não foi fatiado: ` : 'Sem modelo da Oficina: '}conta com ${i.gramas} g e ${i.horas} h de cima (custo ${brl(i.custo)})
    <button class="sec" data-ligar="${esc(i.id)}">Ligar a um modelo</button>`;
}
function concorrenciaTxt(c){
  if(!c.n) return '<div class="num">Ninguém parecido entre os anúncios coletados.</div>';
  const preco = c.preco ? ` · preço de ${brl(c.preco.min)} a ${brl(c.preco.max)} (no meio ${brl(c.preco.mediana)})${c.difPreco === null ? '' : `, este está ${Math.abs(c.difPreco).toFixed(0)}% ${c.difPreco > 0 ? 'acima' : 'abaixo'}`}` : '';
  return `<div class="num">${c.n} parecidos · ${c.vendedores} vendedor(es)${preco}${c.notaLideres ? ` · nota dos líderes ★ ${c.notaLideres.toFixed(1)}` : ''}</div>
    ${c.lideres.map(l => `<div class="num">${l.esteAnuncio ? '👉 este · ' : ''}<a href="${web(l.link)}" target="_blank" rel="noopener">${esc(l.nome)}</a> · ${esc(l.loja)} · ${Number(l.vendas).toLocaleString('pt-BR')} vendidos · ★ ${Number(l.nota).toFixed(1)} · ${brl(l.preco)}</div>`).join('')}
    ${c.palavras.length ? `<div class="chips">${c.palavras.map(w => `<span class="chip">${esc(w.palavra)} · ${w.n}/${w.total}</span>`).join('')}</div>` : ''}`;
}

// Datas fortes: sugere os nichos com antecedência (o ritmo só se confirma depois de 7 dias de coleta)
function renderDatas(){
  const lista = proximas(new Date(), 3);
  $('datas').innerHTML = `<b>📅 Próximas datas</b> <span class="num">· adicione os nichos cedo: confirmar o ritmo leva 7 dias de coleta</span>`
    + lista.map(d => {
      const faltam = d.nichos.filter(n => !palavras.includes(n));
      return `<div class="linha" style="justify-content:space-between;margin-top:8px"><div style="min-width:0;flex:1"><b>${esc(d.nome)}</b> · ${d.dia.toLocaleDateString('pt-BR')} · faltam ${d.faltam} dias · <span class="${d.faltam <= 20 ? 'neg' : 'alta'}">${esc(d.rotulo)}</span>
        <div class="num">${esc(d.ideias)}</div></div>
        <button class="sec" data-data="${esc(d.nome)}" ${faltam.length ? '' : 'disabled'}>${faltam.length ? `➕ ${faltam.length} nicho(s)` : '✅ nichos já adicionados'}</button></div>`;
    }).join('');
}
$('btn-entrar').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(e => alert(e.message));
$('btn-add').onclick = () => {
  const p = $('novo').value.trim();
  if(!idNicho(p)) return;
  setDoc(doc(db,'radar','config'), { palavras:arrayUnion(p) }, { merge:true }).then(() => { $('novo').value = ''; }).catch(falhou);
};
$('btn-coletar').onclick = () => setDoc(doc(db,'radar','pedido'), { em:Date.now() })
  .then(() => { $('status').textContent = 'Pedido enviado à ponte…'; }).catch(falhou);
$('btn-3d').onclick = () => setDoc(doc(db,'radar','config'), { palavras:arrayUnion(...NICHOS_3D) }, { merge:true }).catch(falhou);
$('btn-parar').onclick = () => setDoc(doc(db,'radar','parar'), { em:Date.now() })
  .then(() => { $('btn-parar').disabled = true; $('status').textContent = 'Parando…'; }).catch(falhou);
$('nichos').onclick = e => {
  const p = e.target.dataset.tirar;
  if(!p || !confirm(`Remover o nicho "${p}" e o histórico dele?`)) return;
  setDoc(doc(db,'radar','config'), { palavras:arrayRemove(p) }, { merge:true }).then(() => deleteDoc(doc(db,'radar_nichos',idNicho(p)))).catch(falhou);
};
$('lista').onclick = e => {
  const { ligar, desligar, cancelar } = e.target.dataset;
  if(ligar){ ligando = ligar; lista(); return; }
  if(cancelar){ ligando = null; lista(); return; }
  if(desligar){ salvarLigacao(desligar, ''); return; }
  const t = e.target.dataset.testar;
  if(t){
    const i = itensVisiveis().find(x => x.id === t);
    setDoc(doc(db,'radar_testes',t), { nome:i.nome, preco:i.preco, img:i.img || '', link:i.link || '', criado:Date.now(), inicio:'', produtoId:'', meta:5, manual:0, decisao:'' }).catch(falhou);
    return;
  }
  const id = e.target.dataset.fav;
  if(!id) return;
  const i = itensVisiveis().find(x => x.id === id);
  (favoritos[id] ? deleteDoc(doc(db,'radar_favoritos',id))
    : setDoc(doc(db,'radar_favoritos',id), { nome:i.nome, preco:i.preco, vendas:i.vendas, nota:i.nota, loja:i.loja, img:i.img, link:i.link, h:i.h })).catch(falhou);
};
$('lista').addEventListener('change', e => {
  const id = e.target.dataset.escolher;
  if(!id || !e.target.value) return;
  ligando = null;
  salvarLigacao(id, e.target.value);
});
$('datas').onclick = e => {
  const nome = e.target.dataset.data;
  if(!nome) return;
  const d = proximas(new Date(), 3).find(x => x.nome === nome);
  const novos = (d?.nichos || []).filter(n => !palavras.includes(n));
  if(novos.length) setDoc(doc(db,'radar','config'), { palavras:arrayUnion(...novos) }, { merge:true }).catch(falhou);
};
['ver','ordem','f-min','f-max','f-recentes','f-tudo'].forEach(id => $(id).addEventListener('change', lista));
['c-gramas','c-horas','c-fatia'].forEach(id => {
  try{ $(id).value = localStorage.getItem('radar-' + id) ?? $(id).value; }catch{ /* sem armazenamento */ }
  $(id).addEventListener('input', () => { try{ localStorage.setItem('radar-' + id, $(id).value); }catch{ /* só não lembra */ } lista(); });
});

function dicaCustos(){
  const c = custosCfg(), kg = precoKgDe(c, filamentos, '');
  $('k-dica').textContent = c.precoKg > 0 ? 'Usando o preço do kg que você digitou.'
    : kg > 0 ? `Filamento: média dos seus carretéis, R$ ${kg.toFixed(2)}/kg.` : 'Nenhum carretel com preço cadastrado: o material entra como R$ 0 até você informar o R$/kg.';
}
function preencherCustos(){
  for(const k of CAMPOS_CUSTO){
    const el = $('k-' + k);
    if(el && document.activeElement !== el) el.value = custosSalvos[k] === undefined || custosSalvos[k] === null || custosSalvos[k] === '' ? (k === 'precoKg' ? '' : configurar({})[k]) : custosSalvos[k];
  }
  dicaCustos();
}
CAMPOS_CUSTO.forEach(k => $('k-' + k).addEventListener('change', () => {
  setDoc(doc(db,'radar','custos'), { [k]: $('k-' + k).value === '' ? '' : Number($('k-' + k).value) }, { merge:true }).catch(falhou);
}));

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  filamentos = []; modelos = []; custosSalvos = {}; ligacoes = {}; ligando = null;
  $('entrar').classList.toggle('oculto', !!user);
  $('app').classList.toggle('oculto', !user);
  if(!user) return;
  parar = [
    onSnapshot(doc(db,'radar','config'), s => { palavras = s.data()?.palavras || []; ligacoes = s.data()?.ligacoes || {}; render(); }, falhou),
    onSnapshot(doc(db,'radar','custos'), s => { custosSalvos = s.data() || {}; preencherCustos(); lista(); }, falhou),
    onSnapshot(collection(db,'filamentos'), s => { filamentos = s.docs.map(d => d.data()); preencherCustos(); lista(); }, e => console.warn('filamentos:', e.message)),
    onSnapshot(doc(db,'radar','status'), s => { status = s.data() || null; render(); }, falhou),
    onSnapshot(collection(db,'radar_nichos'), s => { nichos = s.docs.map(d => ({ id:d.id, ...d.data() })).filter(n => palavras.includes(n.palavra) || !palavras.length); render(); }, falhou),
    onSnapshot(collection(db,'radar_testes'), s => { testes = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); lista(); }, falhou),
    onSnapshot(collection(db,'radar_favoritos'), s => { favoritos = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); render(); }, falhou)
  ];
  getDocs(collection(db,'modelos')).then(s => {
    modelos = s.docs.map(d => { const { miniatura, ...resto } = d.data(); return { ...resto, id:d.id }; });
    lista();
  }).catch(e => console.warn('modelos:', e.message));
});
