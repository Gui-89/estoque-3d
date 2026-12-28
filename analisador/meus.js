// Abas "Meus produtos" e "Testes" do radar. Usa o mesmo app Firebase aberto pelo radar.js
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, onSnapshot, arrayUnion, query, where }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { achar } from "../vendas-regras.js";
import { mercado, posicaoPreco, palavrasTitulo, termoPadrao, andamento, unidades, DIAS_TESTE } from "./radar-regras.js";

const db = getFirestore(getApp()), auth = getAuth(getApp());
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const web = u => /^https:\/\//.test(u) ? esc(u) : '';
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const hoje = () => new Date().toLocaleDateString('en-CA');       // AAAA-MM-DD no fuso daqui
const dias = n => new Date(Date.now() - n*864e5).toLocaleDateString('en-CA');

let produtos = [], meus = [], mercados = {}, vendas = [], vinculos = {}, testes = [], loja = '', parar = [];
const ligar = i => achar(i, produtos, vinculos);
const falhou = e => { $('meu-aviso').textContent = 'Erro: ' + e.message; };
const salvar = (colecao, id, dados) => setDoc(doc(db,colecao,id), dados, { merge:true }).catch(e => alert('Não salvou: ' + e.message));

// ---------- abas ----------
function abrir(aba){
  for(const b of document.querySelectorAll('[data-aba]')){
    b.classList.toggle('ativa', b.dataset.aba === aba);
    $('aba-' + b.dataset.aba).classList.toggle('oculto', b.dataset.aba !== aba);
  }
}
document.querySelector('.abas').onclick = e => { if(e.target.dataset.aba) abrir(e.target.dataset.aba); };
abrir('garimpo');

// Não redesenha enquanto a pessoa está digitando dentro da caixa
const digitando = el => el.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
['meus','testes'].forEach(id => $(id).addEventListener('focusout', () => setTimeout(render, 0)));

// ---------- meus produtos ----------
function cartaoMeu(m){
  const p = produtos.find(x => x._id === m.id);
  const col = mercados[m.id];
  const atual = col && col.termo === m.termo;
  const r = mercado(atual ? col.itens : [], { termo:m.termo, ignorar:m.ignorar || [], loja });
  const preco = Number(p?.precoVenda) || 0;
  const pos = posicaoPreco(preco, r);
  const palavrasTop = palavrasTitulo(r.lista, m.titulo || p?.nome || m.nome);
  const vendi = unidades(vendas, ligar, m.id, dias(30));
  const analise = !col || !atual ? '<div class="num">Ainda sem coleta para essa busca. Clique em "Coletar só meus produtos" (a ponte precisa estar ligada).</div>'
    : !r.n ? '<div class="num">Nenhum anúncio parecido. Tente uma busca mais curta.</div>'
    : `<div><b>Preço:</b> o meu ${preco ? brl(preco) : 'não cadastrado'} · mercado ${brl(r.mediana)} no meio (maioria entre ${brl(r.baixo)} e ${brl(r.alto)})
        ${pos ? `· <span class="${pos.faixa === 'acima' ? 'neg' : 'alta'}">${Math.abs(pos.dif) < 1 ? 'igual ao meio' : `${Math.abs(pos.dif).toFixed(0)}% ${pos.dif > 0 ? 'acima' : 'abaixo'} do meio`}</span>` : ''}</div>
      <div class="num">${r.n} anúncios parecidos · eu vendi ${vendi} nos últimos 30 dias</div>
      <div style="margin-top:8px"><b>Quem mais vende</b></div>
      ${r.top.map(i => `<div class="linha num" style="justify-content:space-between">
        <span style="min-width:0;flex:1"><a href="${web(i.link)}" target="_blank" rel="noopener">${esc(i.nome)}</a><br>${brl(i.preco)} · ${Number(i.vendas).toLocaleString('pt-BR')} vendidos · ★ ${Number(i.nota).toFixed(1)} · ${esc(i.loja)}</span>
        <button class="sec" data-nao="${esc(i.id)}" data-de="${esc(m.id)}">Não é parecido</button></div>`).join('')}
      <div style="margin-top:8px"><b>Palavras dos títulos que vendem</b> <span class="num">(em negrito: faltam no meu)</span></div>
      <div class="chips">${palavrasTop.map(w => `<span class="chip ${w.falta ? 'falta' : ''}">${w.falta ? '+ ' : '✓ '}${esc(w.palavra)} · ${w.n}/${w.total}</span>`).join('') || '<span class="num">Poucos anúncios para comparar.</span>'}</div>
      <div class="num">Use só o que for verdade sobre o seu produto e não coloque marca de terceiros.</div>`;
  return `<div class="caixa cartao">
    <div class="linha" style="justify-content:space-between"><b>${esc(p?.nome || m.nome)}</b><button class="sec" data-sair="${esc(m.id)}">Parar de acompanhar</button></div>
    <div class="linha" style="margin:8px 0">
      <div style="flex:1;min-width:180px"><label>Buscar na Shopee por</label><input style="width:100%" maxlength="60" data-campo="termo" data-id="${esc(m.id)}" value="${esc(m.termo)}"></div>
      <div style="flex:2;min-width:200px"><label>Título atual do meu anúncio</label><input style="width:100%" maxlength="120" data-campo="titulo" data-id="${esc(m.id)}" value="${esc(m.titulo)}" placeholder="cole aqui o título da Shopee"></div>
    </div>${analise}</div>`;
}

function renderMeus(){
  if(!digitando($('meus'))){
    $('meus').innerHTML = meus.map(cartaoMeu).join('') || '<div class="caixa num">Escolha acima os produtos que você quer comparar com o mercado. Comece pelos que mais importam (até 30).</div>';
  }
  const antes = $('meu-novo').value;
  const livres = produtos.filter(p => !meus.some(m => m.id === p._id)).sort((a,b) => String(a.nome).localeCompare(String(b.nome),'pt-BR'));
  $('meu-novo').innerHTML = '<option value="">Escolha um produto do estoque…</option>' + livres.map(p => `<option value="${esc(p._id)}">${esc(p.nome)}</option>`).join('');
  $('meu-novo').value = livres.some(p => p._id === antes) ? antes : '';
  if(document.activeElement !== $('minha-loja')) $('minha-loja').value = loja;
}

$('btn-meu-add').onclick = () => {
  const p = produtos.find(x => x._id === $('meu-novo').value);
  if(!p) return;
  if(meus.length >= 30) return alert('O limite é de 30 produtos acompanhados.');
  salvar('radar_meus', p._id, { nome:p.nome, termo:termoPadrao(p.nome) || p.nome, titulo:'', ignorar:[] });
};
$('btn-meu-coletar').onclick = () => setDoc(doc(db,'radar','pedido'), { em:Date.now(), so:'meus' })
  .then(() => { $('meu-aviso').textContent = 'Pedido enviado à ponte. O andamento aparece lá em cima.'; }).catch(falhou);
$('minha-loja').onchange = () => salvar('radar','config', { minhaLoja:$('minha-loja').value.trim() });
$('meus').addEventListener('change', e => {
  const { campo, id } = e.target.dataset;
  if(!campo) return;
  const valor = e.target.value.trim();
  if(campo === 'termo' && !valor) return render();
  salvar('radar_meus', id, { [campo]:valor });
});
$('meus').addEventListener('click', e => {
  const { sair, nao, de } = e.target.dataset;
  if(nao) salvar('radar_meus', de, { ignorar:arrayUnion(nao) });
  if(sair && confirm('Parar de acompanhar este produto?'))
    Promise.all([deleteDoc(doc(db,'radar_meus',sair)), deleteDoc(doc(db,'radar_mercado',sair))]).catch(falhou);
});

// ---------- fila de testes ----------
function cartaoTeste(t){
  // ligado a um produto: conta as vendas reais dos 14 dias; senão, o número digitado
  const fim = t.inicio ? new Date(Date.parse(t.inicio) + (DIAS_TESTE-1)*864e5).toISOString().slice(0,10) : '';
  const vendidos = t.produtoId ? (t.inicio ? unidades(vendas, ligar, t.produtoId, t.inicio, fim) : 0) : Number(t.manual) || 0;
  const a = andamento(t, hoje(), vendidos);
  const situacao = t.decisao === 'manter' ? '✅ Mantido no catálogo' : t.decisao === 'descartar' ? '🗑️ Descartado'
    : !t.inicio ? '🛠️ Preparando' : a.dia > DIAS_TESTE ? '⏰ Teste encerrado' : `⏳ Dia ${a.dia} de ${DIAS_TESTE}`;
  const dica = t.decisao || !a.sugestao ? '' : a.sugestao === 'manter'
    ? '<div class="alta">Bateu a meta: vale manter e produzir mais.</div>' : '<div class="neg">Não bateu a meta: vale descartar ou mudar foto, título e preço.</div>';
  const campo = (nome, extra) => `data-campo="${nome}" data-id="${esc(t.id)}" ${extra}`;
  return `<div class="caixa cartao">
    <div class="linha" style="justify-content:space-between">
      <div style="min-width:0;flex:1"><a href="${web(t.link)}" target="_blank" rel="noopener">${esc(t.nome)}</a>
        <div class="num">referência ${brl(t.preco)} · ${situacao}${t.inicio ? ` · publicado em ${t.inicio.split('-').reverse().join('/')} · <b>${vendidos} vendido(s)</b>` : ''}</div>${dica}</div>
      <button class="sec" data-excluir="${esc(t.id)}">Excluir</button></div>
    <div class="linha" style="margin-top:8px">
      <div style="flex:1;min-width:180px"><label>Meu produto no estoque</label><select style="width:100%" ${campo('produtoId','')}><option value="">Ainda não cadastrado</option>${produtos.map(p => `<option value="${esc(p._id)}" ${p._id === t.produtoId ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></div>
      <div><label>Meta em 14 dias</label><input type="number" min="1" style="width:90px" ${campo('meta',`value="${Number(t.meta) || 5}"`)}></div>
      ${t.produtoId ? '' : `<div><label>Vendidos</label><input type="number" min="0" style="width:90px" ${campo('manual',`value="${Number(t.manual) || 0}"`)}></div>`}
    </div>
    <div class="linha" style="margin-top:8px">
      ${t.inicio ? '' : `<button data-publiquei="${esc(t.id)}">Publiquei hoje</button>`}
      ${t.inicio && !t.decisao ? `<button data-decidir="manter" data-id="${esc(t.id)}">Manter</button><button class="sec" data-decidir="descartar" data-id="${esc(t.id)}">Descartar</button>` : ''}
    </div></div>`;
}

function renderTestes(){
  if(digitando($('testes'))) return;
  const ordem = [...testes].sort((a,b) => (a.decisao ? 1 : 0) - (b.decisao ? 1 : 0) || b.criado - a.criado);
  $('testes').innerHTML = ordem.map(cartaoTeste).join('') || '<div class="caixa num">Nenhum teste ainda. No Garimpo, clique em "🧪 Testar" num anúncio.</div>';
}

$('testes').addEventListener('change', e => {
  const { campo, id } = e.target.dataset;
  if(!campo) return;
  e.target.blur();
  salvar('radar_testes', id, { [campo]: campo === 'produtoId' ? e.target.value : Math.max(0, Math.round(Number(e.target.value) || 0)) });
});
$('testes').addEventListener('click', e => {
  const { publiquei, decidir, excluir, id } = e.target.dataset;
  if(publiquei) salvar('radar_testes', publiquei, { inicio:hoje() });
  if(decidir) salvar('radar_testes', id, { decisao:decidir });
  if(excluir && confirm('Excluir este teste?')) deleteDoc(doc(db,'radar_testes',excluir)).catch(falhou);
});

function render(){ renderMeus(); renderTestes(); }

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  produtos = []; meus = []; mercados = {}; vendas = []; vinculos = {}; testes = []; loja = '';
  if(!user) return;
  const docs = s => s.docs.map(d => ({ ...d.data(), id:d.id }));
  const ouvir = (ref, fn) => parar.push(onSnapshot(ref, s => { fn(s); render(); }, falhou));
  ouvir(collection(db,'produtos'), s => { produtos = s.docs.map(d => ({ ...d.data(), _id:d.id })); });
  ouvir(collection(db,'radar_meus'), s => { meus = docs(s).sort((a,b) => String(a.nome).localeCompare(String(b.nome),'pt-BR')); });
  ouvir(collection(db,'radar_mercado'), s => { mercados = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); });
  ouvir(collection(db,'radar_testes'), s => { testes = docs(s); });
  ouvir(query(collection(db,'vendas'), where('data','>=',dias(90))), s => { vendas = s.docs.map(d => d.data()); });
  ouvir(doc(db,'vendas_info','vinculos'), s => { vinculos = s.data()?.mapa || {}; });
  ouvir(doc(db,'radar','config'), s => { loja = s.data()?.minhaLoja || ''; });
});
