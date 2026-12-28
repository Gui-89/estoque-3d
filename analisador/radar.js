import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

import { taxaShopee } from "../taxas.js";
import { ritmo, classificar, tipo3d, nota, NICHOS_3D } from "./radar-regras.js";

const app = initializeApp({ apiKey:"AIzaSyDEWD_R8z5dFFEhRQ1bUUpk9CCo47a7RHA", authDomain:"estoque-3d.firebaseapp.com", projectId:"estoque-3d",
  storageBucket:"estoque-3d.firebasestorage.app", messagingSenderId:"970757670839", appId:"1:970757670839:web:cf41d4c9ad4acac96c0a32" });
const db = getFirestore(app), auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const web = u => /^https:\/\//.test(u) ? esc(u) : '';
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const idNicho = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
let palavras = [], nichos = [], favoritos = {}, testes = {}, status = null, parar = [];

const SELO = { confirmado:'✅ Confirmado', quase:'🟡 Quase confirmado', observando:'👀 Observando' };
const PESO = { confirmado:0, quase:1, observando:2 };
function lucro(preco){
  const n = id => Number($(id).value) || 0;
  const custo = n('c-gramas')/1000*n('c-kg') + n('c-horas')*n('c-hora');
  const t = taxaShopee(preco, 'shopee');
  const l = preco*(1 - t.perc/100) - t.fixa - custo;
  return { l, hora: n('c-horas') > 0 ? l/n('c-horas') : null };
}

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
  const todos = itensVisiveis().map(i => ({ ...i, ...ritmo(i), tipo:tipo3d(i.nome), classe:classificar(i, cfg), ...lucro(i.preco) }));
  // concorrência: medida entre os anúncios que já coletamos
  const base = [...new Map(nichos.flatMap(n => n.itens).map(i => [i.id, i])).values()];
  todos.forEach(i => { i.op = nota(i, { itens:base, lucroHora:i.hora, max:Number.isFinite(cfg.max) ? cfg.max : 150 }); });
  const itens = favs ? todos : todos.filter(i => i.classe && ($('f-tudo').checked || i.tipo !== 'não parece'));
  itens.sort((a,b) => ordem === 'nota' ? b.op.total - a.op.total : ordem === 'lucro' ? b.l - a.l : ordem === 'vendas' ? (b.mes ?? -1) - (a.mes ?? -1) || b.vendas - a.vendas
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
        · com seus custos: <span class="${i.l < 0 ? 'neg' : 'alta'}">${brl(i.l)}${i.hora === null ? '' : ` (${brl(i.hora)}/h)`}</span></div></div>
    <div><button class="sec" data-fav="${esc(i.id)}">${favoritos[i.id] ? '⭐ Salvo' : '☆ Salvar'}</button>
    <button class="sec" data-testar="${esc(i.id)}" ${testes[i.id] ? 'disabled' : ''}>${testes[i.id] ? '🧪 Na fila' : '🧪 Testar'}</button></div>
  </div>`).join('') || '<div class="caixa num">Nada dentro do critério ainda. Adicione nichos e deixe a ponte coletar por alguns dias.</div>';
}

const falhou = e => { $('status').textContent = 'Erro: ' + e.message; };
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
['ver','ordem','f-min','f-max','f-recentes','f-tudo'].forEach(id => $(id).addEventListener('change', lista));
['c-gramas','c-horas','c-kg','c-hora'].forEach(id => {
  try{ $(id).value = localStorage.getItem('radar-' + id) ?? $(id).value; }catch{ /* sem armazenamento */ }
  $(id).addEventListener('input', () => { try{ localStorage.setItem('radar-' + id, $(id).value); }catch{ /* só não lembra */ } lista(); });
});

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  $('entrar').classList.toggle('oculto', !!user);
  $('app').classList.toggle('oculto', !user);
  if(!user) return;
  parar = [
    onSnapshot(doc(db,'radar','config'), s => { palavras = s.data()?.palavras || []; render(); }, falhou),
    onSnapshot(doc(db,'radar','status'), s => { status = s.data() || null; render(); }, falhou),
    onSnapshot(collection(db,'radar_nichos'), s => { nichos = s.docs.map(d => ({ id:d.id, ...d.data() })).filter(n => palavras.includes(n.palavra) || !palavras.length); render(); }, falhou),
    onSnapshot(collection(db,'radar_testes'), s => { testes = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); lista(); }, falhou),
    onSnapshot(collection(db,'radar_favoritos'), s => { favoritos = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); render(); }, falhou)
  ];
});
