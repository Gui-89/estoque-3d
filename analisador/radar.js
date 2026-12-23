import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, arrayUnion, arrayRemove }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

const app = initializeApp({ apiKey:"AIzaSyDEWD_R8z5dFFEhRQ1bUUpk9CCo47a7RHA", authDomain:"estoque-3d.firebaseapp.com", projectId:"estoque-3d",
  storageBucket:"estoque-3d.firebasestorage.app", messagingSenderId:"970757670839", appId:"1:970757670839:web:cf41d4c9ad4acac96c0a32" });
const db = getFirestore(app), auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const web = u => /^https:\/\//.test(u) ? esc(u) : '';
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const idNicho = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
let palavras = [], nichos = [], favoritos = {}, status = null, parar = [];

// Vendas por dia: diferença entre o primeiro e o último dia guardados
function porDia(i){
  const h = i.h || [];
  if(h.length < 2) return null;
  const dias = (Date.parse(h.at(-1).d) - Date.parse(h[0].d))/864e5;
  return dias > 0 ? Math.max(0, h.at(-1).v - h[0].v)/dias : null;
}
function lucro(preco){
  const n = id => Number($(id).value) || 0;
  const custo = n('c-gramas')/1000*n('c-kg') + n('c-horas')*n('c-hora');
  const l = preco*(1 - n('c-perc')/100) - n('c-fixa') - custo;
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
  $('status').innerHTML = status
    ? `Última coleta: ${new Date(status.em).toLocaleString('pt-BR')} · ${Number(status.feitos) || 0} nicho(s)${status.erro ? ` · <span class="neg">erro em ${esc(status.erro)}</span>` : ''}`
    : 'Nenhuma coleta ainda. Ela precisa da ponte ligada e das credenciais de afiliado.';
  lista();
}

function lista(){
  const ordem = $('ordem').value;
  const itens = itensVisiveis().map(i => ({ ...i, dia:porDia(i), ...lucro(i.preco) }));
  itens.sort((a,b) => ordem === 'lucro' ? b.l - a.l : ordem === 'vendas' ? b.vendas - a.vendas : (b.dia ?? -1) - (a.dia ?? -1) || b.vendas - a.vendas);
  const precos = itens.map(i => i.preco).filter(Boolean).sort((a,b) => a-b);
  $('resumo').textContent = precos.length ? `${itens.length} anúncios · preço de ${brl(precos[0])} a ${brl(precos.at(-1))}, mediana ${brl(precos[Math.floor(precos.length/2)])} · ${new Set(itens.map(i => i.loja)).size} lojas` : '';
  $('lista').innerHTML = itens.slice(0,100).map(i => `<div class="item">
    ${web(i.img) ? `<img src="${web(i.img)}" alt="" loading="lazy">` : '<span></span>'}
    <div><a href="${web(i.link)}" target="_blank" rel="noopener">${esc(i.nome)}</a>
      <div class="num">${brl(i.preco)} · ${Number(i.vendas).toLocaleString('pt-BR')} vendidos · ★ ${Number(i.nota).toFixed(1)} · ${esc(i.loja)}</div>
      <div class="num">${i.dia === null ? 'tendência: coletando' : `<span class="${i.dia >= 3 ? 'alta' : ''}">${i.dia >= 3 ? '🔥 ' : ''}${i.dia.toFixed(1)} vendas/dia</span>`}
        · com seus custos: <span class="${i.l < 0 ? 'neg' : 'alta'}">${brl(i.l)}${i.hora === null ? '' : ` (${brl(i.hora)}/h)`}</span></div></div>
    <button class="sec" data-fav="${esc(i.id)}">${favoritos[i.id] ? '⭐ Salvo' : '☆ Salvar'}</button>
  </div>`).join('') || '<div class="caixa num">Nada para mostrar ainda.</div>';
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
$('nichos').onclick = e => {
  const p = e.target.dataset.tirar;
  if(!p || !confirm(`Remover o nicho "${p}" e o histórico dele?`)) return;
  setDoc(doc(db,'radar','config'), { palavras:arrayRemove(p) }, { merge:true }).then(() => deleteDoc(doc(db,'radar_nichos',idNicho(p)))).catch(falhou);
};
$('lista').onclick = e => {
  const id = e.target.dataset.fav;
  if(!id) return;
  const i = itensVisiveis().find(x => x.id === id);
  (favoritos[id] ? deleteDoc(doc(db,'radar_favoritos',id))
    : setDoc(doc(db,'radar_favoritos',id), { nome:i.nome, preco:i.preco, vendas:i.vendas, nota:i.nota, loja:i.loja, img:i.img, link:i.link, h:i.h })).catch(falhou);
};
['ver','ordem'].forEach(id => $(id).addEventListener('change', lista));
['c-gramas','c-horas','c-kg','c-hora','c-perc','c-fixa'].forEach(id => {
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
    onSnapshot(collection(db,'radar_favoritos'), s => { favoritos = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); render(); }, falhou)
  ];
});
