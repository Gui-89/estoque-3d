// Montador de Kits (aba Negócio)
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { automatico } from './taxas.js';
import * as K from './kits-regras.js';

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);
const brl = n => (n < 0 ? '− ' : '') + 'R$ ' + Math.abs(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const num = id => Number($(id).value) || 0;

let produtos = [], filamentos = [], modelos = [], parar = [];
const escolhidos = new Map(); // id do produto -> quantidade
let precoManual = false, embManual = false, tituloManual = false, descManual = false;

$('kits').innerHTML = `<div class="card-form">
  <h3>Montador de Kits <span>/ preço e anúncio</span></h3>
  <div class="form-row">
    <div class="form-group"><label>Produto</label><select id="kt-prod"></select></div>
    <div class="form-group"><label>Quantidade</label><input type="number" id="kt-qtd" value="1" min="1" step="1"></div>
  </div>
  <button type="button" class="btn-sm btn-calc" id="kt-add">➕ Colocar no kit</button>
  <div id="kt-itens" style="margin:10px 0"></div>
  <div class="form-row">
    <div class="form-group"><label>Desconto do kit (%)</label><input type="number" id="kt-desc" value="10" min="0" max="90"></div>
    <div class="form-group"><label>Embalagem do kit (R$)</label><input type="number" id="kt-emb" value="0" min="0" step="0.1"></div>
  </div>
  <div class="form-row">
    <div class="form-group"><label>Taxas</label><select id="kt-modo">
      <option value="shopee">Shopee automática</option>
      <option value="shopee-alto">Shopee, CPF alto volume (+R$ 3)</option>
      <option value="manual">Manual</option></select></div>
    <div class="form-group"><label>Comissão de afiliado (%)</label><input type="number" id="kt-afil" value="0" min="0" max="80"></div>
  </div>
  <div class="form-row" id="kt-manual" style="display:none">
    <div class="form-group"><label>Taxa (%)</label><input type="number" id="kt-perc" value="0" min="0"></div>
    <div class="form-group"><label>Taxa fixa (R$)</label><input type="number" id="kt-fixa" value="0" min="0" step="0.1"></div>
  </div>
  <div id="kt-saida" style="display:none">
    <div class="form-group"><label>Preço do kit (R$, editável)</label><input type="number" id="kt-preco" min="0" step="0.01">
      <button type="button" class="btn-sm btn-edit" id="kt-sugerir" style="display:none;margin-top:6px">Voltar ao sugerido</button></div>
    <div id="kt-res" class="item-unit-info"></div>
    <div class="form-group" style="margin-top:10px"><label>Título do anúncio (<span id="kt-n">0</span> caracteres)</label><input type="text" id="kt-titulo" maxlength="100"></div>
    <div class="form-group"><label>Descrição</label><textarea id="kt-texto" rows="12"></textarea></div>
    <div class="form-group"><label>Prazo de preparo (dias)</label><input type="number" id="kt-prazo" value="2" min="1"></div>
    <div class="card-actions">
      <button type="button" class="btn-sm btn-edit" id="kt-cop-titulo">📋 Copiar título</button>
      <button type="button" class="btn-sm btn-edit" id="kt-cop-texto">📋 Copiar descrição</button>
      <button type="button" class="btn-sm btn-calc" id="kt-salvar">💾 Salvar como produto</button>
    </div>
  </div></div>`;

const cfg = () => ({ modo:$('kt-modo').value, perc:num('kt-perc'), fixa:num('kt-fixa'), afiliado:num('kt-afil') });
const valido = p => p.precoVenda > 0 && p.custoProducao >= 0 && !p.kit;
const itens = () => [...escolhidos].map(([id,q]) => ({ p:produtos.find(p => p._id === id), q })).filter(i => i.p && valido(i.p));

// Medidas (do modelo de mesmo nome), material e cores (da receita)
function extra(p){
  const norm = s => String(s || '').trim().toLowerCase();
  const fils = (p.receita || []).map(r => filamentos.find(f => f._id === r.filId)).filter(Boolean);
  const juntar = campo => [...new Set(fils.map(f => f[campo]).filter(Boolean))].join(', ');
  return { medidas:modelos.find(m => m.medidas && norm(m.nome) === norm(p.nome))?.medidas, material:juntar('tipo'), cores:juntar('cor') };
}

function lista(){
  const atual = $('kt-prod').value;
  const ok = produtos.filter(valido).sort((a,b) => String(a.nome).localeCompare(String(b.nome)));
  $('kt-prod').innerHTML = ok.map(p => `<option value="${esc(p._id)}">${esc(p.nome)} — ${brl(p.precoVenda)}</option>`).join('')
    || '<option value="">Salve produtos com preço na aba Precificar</option>';
  if(ok.some(p => p._id === atual)) $('kt-prod').value = atual;
}

function render(){
  const l = itens(), c = cfg();
  $('kt-manual').style.display = c.modo === 'manual' ? '' : 'none';
  $('kt-itens').innerHTML = l.map(({p,q}) => `<div style="display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--bdr)">
    <span>${q}x ${esc(p.nome)} · ${brl(p.precoVenda*q)}</span><button type="button" class="btn-sm btn-delete" data-tirar="${esc(p._id)}">✕</button></div>`).join('')
    || '<div class="unit-hint">Coloque pelo menos 2 peças no kit.</div>';
  const pecas = l.reduce((s,i) => s + i.q, 0);
  $('kt-saida').style.display = pecas >= 2 ? '' : 'none';
  if(pecas < 2) return;
  if(!embManual) $('kt-emb').value = K.maiorEmbalagem(l);
  const soma = K.somaAvulsa(l), sugerido = K.precoDoKit(soma, num('kt-desc'), c);
  if(!precoManual) $('kt-preco').value = sugerido.toFixed(2);
  $('kt-sugerir').style.display = precoManual ? '' : 'none';
  const preco = num('kt-preco'), custo = K.custoKit(l, num('kt-emb')), t = K.taxasDoPreco(preco, c);
  const taxas = preco - K.liquido(preco, c), lucro = preco - taxas - custo, avulso = K.lucroAvulso(l, c);
  const melhor = K.semArmadilha(preco, c);
  $('kt-res').innerHTML = `
    <span>Separado custaria <strong>${brl(soma)}</strong> · o cliente economiza <strong>${brl(soma - preco)}</strong></span>
    <span>Custo ${brl(custo)} · taxas ${brl(taxas)}${automatico(c.modo) ? ` (${t.perc}% + ${brl(t.fixa)})` : ''}</span>
    <span>Lucro do kit: <strong style="color:${lucro >= 0 ? 'var(--neon)' : 'var(--red)'}">${brl(lucro)}</strong>${preco > 0 ? ` (${(lucro/preco*100).toFixed(1)}%)` : ''}</span>
    <span>Vendendo as peças separadas: ${brl(avulso)}</span>
    ${melhor < preco ? `<span style="color:var(--red)">⚠️ A ${brl(melhor)} você ganha mais do que a ${brl(preco)}, por causa da faixa da comissão.</span>` : ''}`;
  if(!tituloManual) $('kt-titulo').value = K.titulo(l);
  if(!descManual) $('kt-texto').value = K.descricao(l, extra, Math.max(1, num('kt-prazo')));
  $('kt-n').textContent = $('kt-titulo').value.length;
}

// Mudou o kit: preço, título e descrição voltam a acompanhar
const recomecar = () => { precoManual = tituloManual = descManual = false; render(); };

$('kt-add').addEventListener('click', () => {
  const id = $('kt-prod').value;
  if(!id) return;
  escolhidos.set(id, (escolhidos.get(id) || 0) + Math.max(1, Math.floor(num('kt-qtd'))));
  recomecar();
});
$('kits').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if(!b) return;
  if(b.dataset.tirar){ escolhidos.delete(b.dataset.tirar); recomecar(); }
  else if(b.id === 'kt-sugerir'){ precoManual = false; render(); }
  else if(b.id === 'kt-cop-titulo' || b.id === 'kt-cop-texto'){
    const t = $(b.id === 'kt-cop-titulo' ? 'kt-titulo' : 'kt-texto').value;
    try{ await navigator.clipboard.writeText(t); aviso('Copiado ✓'); }catch{ aviso('Selecione o texto e copie', 'err'); }
  }else if(b.id === 'kt-salvar'){
    const l = itens(), nome = $('kt-titulo').value.trim(), preco = num('kt-preco');
    if(!nome || !(preco > 0)) return aviso('Informe título e preço', 'err');
    if(produtos.some(p => p.nome === nome)) return aviso('Já existe um produto com esse título', 'err');
    b.disabled = true;
    try{
      const dados = K.produtoDoKit(l, { nome, desc:$('kt-texto').value, preco, custo:K.custoKit(l, num('kt-emb')), embalagem:num('kt-emb'), cfg:cfg() });
      await addDoc(collection(db,'produtos'), { ...dados, qtd:0, atualizadoEm:new Date().toISOString(), adicionadoPor:auth.currentUser?.email || '—' });
      aviso('Kit salvo no estoque ✓');
    }catch(err){ aviso('Erro: ' + err.message, 'err'); }
    b.disabled = false;
  }
});
$('kits').addEventListener('input', e => {
  const id = e.target.id;
  if(id === 'kt-preco') precoManual = true;
  if(id === 'kt-titulo') tituloManual = true;
  if(id === 'kt-texto') descManual = true;
  if(id === 'kt-emb') embManual = true;
  if(id === 'kt-desc') precoManual = false;
  if(id !== 'kt-qtd' && id !== 'kt-prod') render();
});

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  produtos = []; filamentos = []; modelos = []; escolhidos.clear(); embManual = false;
  lista(); recomecar();
  if(!user) return;
  const ouvir = (nome, guardar) => parar.push(onSnapshot(collection(db,nome), s => { guardar(s.docs.map(d => ({ ...d.data(), _id:d.id }))); lista(); render(); }, () => {}));
  ouvir('produtos', l => produtos = l);
  ouvir('filamentos', l => filamentos = l);
  ouvir('modelos', l => modelos = l);
});
