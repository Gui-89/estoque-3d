// Aba "Oficina": fila de produção, catálogo de modelos 3D e carretéis
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, addDoc, updateDoc, deleteDoc, onSnapshot }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { norm, gramasDe, temFilamento, sugestoes } from './oficina-regras.js';

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const tempo = min => !min ? '—' : min < 60 ? `${min} min` : `${Math.floor(min/60)}h ${min%60}min`;
const corCss = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : 'transparent';
const bolinha = c => `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;border:1px solid var(--bdr2);background:${corCss(c)}"></span>`;
let modelos = [], fila = [], filamentos = [], produtos = [], pedidos = [], parar = [], abrirDaEtiqueta = new URLSearchParams(location.search).get('carretel');

const custoDe = m => (m.filamentos || []).reduce((s,u) => {
  const mesmos = filamentos.filter(f => f.precoKg && (!f.tipo || !u.tipo || norm(f.tipo) === norm(u.tipo)));
  const media = mesmos.length ? mesmos.reduce((t,f) => t + f.precoKg, 0)/mesmos.length : 0;
  return s + u.gramas/1000*media;
}, 0);

function resumoFilamento(precisa, copias){
  const r = temFilamento(precisa, filamentos, copias);
  if(!r.length) return '';
  const texto = { ok:'✅ tem', conferir:'🟡 tem, confira a cor', emendar:'🟠 tem, mas em mais de um carretel', falta:'🔴 falta' };
  return r.map(x => `<div>${bolinha(x.cor)} ${esc(x.tipo || 'Filamento')} ${x.precisa.toFixed(0)} g: ${texto[x.situacao]}${x.situacao === 'falta' ? ` (tem ${x.tem.toFixed(0)} g)` : ''}</div>`).join('');
}

// O que o item da fila precisa: do modelo ou da receita do produto
function precisaDe(item){
  if(item.modeloId) return modelos.find(m => m.id === item.modeloId)?.filamentos || [];
  const p = produtos.find(x => x._id === item.produtoId);
  return (p?.receita || []).map(r => {
    const f = filamentos.find(x => x._id === r.filId);
    return { tipo:f?.tipo || '', cor:f?.hex || '', gramas:r.gramas || 0 };
  });
}

function renderFila(){
  $('of-fila').innerHTML = fila.length ? fila.map((it,i) => `<div class="item-card" style="opacity:1">
    <div class="item-name">${i+1}. ${esc(it.nome)} × ${Number(it.copias) || 1}</div>
    ${(t => t ? `<div class="item-unit-info">${t}</div>` : '')(resumoFilamento(precisaDe(it), Number(it.copias) || 1))}
    <div class="card-actions">
      ${i ? `<button type="button" class="btn-sm btn-edit" data-subir="${esc(it.id)}">⬆️ Subir</button>` : ''}
      <button type="button" class="btn-sm btn-calc" data-feito="${esc(it.id)}">✅ Feito</button>
    </div></div>`).join('') : '<div class="unit-hint">Fila vazia. Adicione pelas sugestões ou pelos modelos.</div>';

  const naFila = new Set(fila.map(f => f.produtoId).filter(Boolean));
  const lista = sugestoes(produtos, pedidos).filter(s => !naFila.has(s.produto._id)).slice(0,8);
  $('of-sugestoes').innerHTML = lista.length ? lista.map(s => `<div style="display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--bdr)">
    <div><strong>${esc(s.produto.nome)}</strong> × ${s.copias}<div class="unit-hint">${s.pedido ? `Pedido aberto${s.prazo ? `, entrega ${s.prazo.split('-').reverse().join('/')}` : ''}` : `Estoque baixo (${s.estoque} un.)`}${s.porHora ? ` · lucro ${brl(s.porHora)}/hora` : ''}</div></div>
    <button type="button" class="btn-sm btn-calc" data-add-produto="${esc(s.produto._id)}" data-copias="${s.copias}">➕ Fila</button></div>`).join('')
    : '<div class="unit-hint">Nenhum pedido pendente nem estoque baixo.</div>';
}

function renderModelos(){
  const q = norm($('of-busca').value);
  const lista = modelos.filter(m => norm(`${m.nome} ${m.pasta}`).includes(q));
  $('of-qtd-modelos').textContent = modelos.length;
  $('of-modelos').innerHTML = lista.length ? lista.slice(0,60).map(m => `<div class="item-card" style="opacity:1">
    ${m.miniatura ? `<img alt="" src="data:image/png;base64,${esc(m.miniatura)}" style="width:100%;height:130px;object-fit:contain">` : ''}
    <div class="item-name">${esc(m.nome)}</div>
    <div class="item-sub">${m.pasta ? esc(m.pasta) + ' · ' : ''}${m.fatiado ? `⏱ ${tempo(m.tempoMin)} · ${Number(m.gramas) || 0} g${m.placas > 1 ? ` · ${m.placas} mesas` : ''}` : m.medidas ? `STL · ${m.medidas.map(Number).join(' × ')} mm` : 'não fatiado: sem tempo e peso'}</div>
    <div class="item-unit-info">${resumoFilamento(m.filamentos || [], 1)}${custoDe(m) ? `<span>💰 filamento ≈ ${brl(custoDe(m))}</span>` : ''}</div>
    <div class="card-actions"><button type="button" class="btn-sm btn-calc" data-add-modelo="${esc(m.id)}">➕ Fila</button></div>
  </div>`).join('') + (lista.length > 60 ? `<div class="unit-hint">Mostrando 60 de ${lista.length}. Use a busca para achar os outros.</div>` : '')
    : '<div class="unit-hint">Nenhum modelo. Confira a pasta configurada no computador da ponte.</div>';
}

function renderCarreteis(){
  const baixo = f => gramasDe(f) <= (f.minimo ?? 200);
  const comprar = filamentos.filter(baixo);
  $('of-comprar').innerHTML = comprar.length
    ? `🛒 <strong>Comprar:</strong> ${comprar.map(f => `${esc(f.cor)} ${esc(f.tipo || '')} (${esc(f.marca)}, resta ${gramasDe(f).toFixed(0)} g)`).join(' · ')}` : '✅ Nenhum filamento abaixo do mínimo.';
  $('of-carreteis').innerHTML = filamentos.slice().sort((a,b) => String(a.cor).localeCompare(String(b.cor))).map(f => `<div class="item-card" style="opacity:1">
    <div class="item-name">${bolinha(f.hex)} ${esc(f.cor)} ${baixo(f) ? '<span class="badge badge-low">BAIXO</span>' : ''}</div>
    <div class="item-sub">${esc(f.marca)}${f.tipo ? ' · ' + esc(f.tipo) : ''}${f.local ? ' · 📍 ' + esc(f.local) : ''}</div>
    <div class="item-qty">${gramasDe(f).toFixed(0)} g</div>
    <div class="card-actions">
      <button type="button" class="btn-sm btn-edit" data-carretel="${esc(f._id)}">⚖️ Pesar / ajustar</button>
      <button type="button" class="btn-sm btn-calc" data-etiqueta="${esc(f._id)}">🏷️ Etiqueta</button>
    </div></div>`).join('') || '<div class="unit-hint">Cadastre filamentos na aba Filamentos.</div>';
}

const render = () => { renderFila(); renderModelos(); renderCarreteis(); };

/* ── Carretel: pesar e ajustar ─────────────────────────── */
function abrirCarretel(id){
  const f = filamentos.find(x => x._id === id);
  if(!f) return aviso('Carretel não encontrado', 'err');
  const d = $('of-dialogo');
  d.dataset.id = id;
  $('of-d-titulo').textContent = `${f.cor} (${f.marca}) · ${gramasDe(f).toFixed(0)} g`;
  $('of-d-peso').value = '';
  $('of-d-tara').value = f.tara ?? '';
  $('of-d-minimo').value = f.minimo ?? 200;
  $('of-d-local').value = f.local || '';
  $('of-d-hex').value = /^#[0-9a-f]{6}$/i.test(f.hex || '') ? f.hex : '#808080';
  $('of-d-hex').dataset.mudou = '';
  d.showModal();
}

async function salvarCarretel(){
  const id = $('of-dialogo').dataset.id, f = filamentos.find(x => x._id === id);
  if(!f) return;
  const peso = $('of-d-peso').value, tara = $('of-d-tara').value;
  const novo = { minimo:Math.max(0, Number($('of-d-minimo').value) || 0), local:$('of-d-local').value.trim() };
  if($('of-d-hex').dataset.mudou) novo.hex = $('of-d-hex').value;
  if(tara !== '') novo.tara = Math.max(0, Number(tara));
  let dif = 0, sobra = 0;
  if(peso !== ''){
    if(tara === '') return aviso('Informe o peso do carretel vazio', 'err');
    sobra = Math.round(Number(peso) - Number(tara));
    if(!(sobra >= 0)) return aviso('O peso na balança é menor que o carretel vazio', 'err');
    dif = sobra - gramasDe(f);
    novo.qtd = f.unidade === 'kg' ? sobra/1000 : sobra;
  }
  try{
    await updateDoc(doc(db,'filamentos',id), novo);
    if(Math.abs(dif) >= 1) await addDoc(collection(db,'movimentos'), { tipo: dif > 0 ? 'entrada' : 'saida', colecao:'filamentos', itemId:id, itemNome:`${f.cor} (${f.marca})`,
      quantidade:Math.abs(Math.round(dif)), unidade:'g', motivo:'Ajuste por pesagem', data:new Date().toISOString(), usuario:auth.currentUser?.email || '—' });
    $('of-dialogo').close();
    aviso('Carretel atualizado ✓');
  }catch(e){ aviso('Erro: ' + e.message, 'err'); }
}

/* ── Etiqueta com QR Code ──────────────────────────────── */
async function etiqueta(id){
  const f = filamentos.find(x => x._id === id);
  const janela = window.open('', '_blank'); // abre já no clique para o navegador não bloquear
  if(!janela) return aviso('Permita pop-ups para imprimir a etiqueta', 'err');
  try{
    const qrcode = (await import('https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/+esm')).default;
    const qr = qrcode(0, 'M');
    qr.addData(`${location.origin}${location.pathname}?carretel=${encodeURIComponent(id)}`);
    qr.make();
    janela.document.write(`<!doctype html><meta charset="utf-8"><title>Etiqueta</title>
      <body style="font-family:sans-serif;margin:4mm"><div style="display:flex;gap:3mm;align-items:center;width:62mm;border:1px dashed #999;padding:2mm">
      <img src="${qr.createDataURL(6, 2)}" style="width:25mm;height:25mm">
      <div style="font-size:9pt"><b style="font-size:11pt">${esc(f.cor)}</b><br>${esc(f.marca)}<br>${esc(f.tipo || '')}<br><small>GLM Universe</small></div></div>
      <script>onload=()=>print()<\/script>`);
    janela.document.close();
  }catch(e){ janela.close(); aviso('Não consegui gerar o QR: ' + e.message, 'err'); }
}

/* ── Cliques ───────────────────────────────────────────── */
const colFila = () => collection(db,'fila');
const proximaOrdem = () => fila.reduce((m,f) => Math.max(m, f.ordem || 0), 0) + 1;

$('oficina').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if(!b) return;
  const d = b.dataset;
  try{
    if(d.addModelo){
      const m = modelos.find(x => x.id === d.addModelo);
      await addDoc(colFila(), { modeloId:m.id, nome:m.nome, copias:1, ordem:proximaOrdem() }); aviso('Na fila ✓');
    }else if(d.addProduto){
      const p = produtos.find(x => x._id === d.addProduto);
      await addDoc(colFila(), { produtoId:p._id, nome:p.nome, copias:Number(d.copias), ordem:proximaOrdem() }); aviso('Na fila ✓');
    }else if(d.feito) await deleteDoc(doc(db,'fila',d.feito));
    else if(d.subir){
      const i = fila.findIndex(x => x.id === d.subir), a = fila[i], c = fila[i-1];
      if(a && c) await Promise.all([updateDoc(doc(db,'fila',a.id), { ordem:c.ordem }), updateDoc(doc(db,'fila',c.id), { ordem:a.ordem })]);
    }else if(d.carretel) abrirCarretel(d.carretel);
    else if(d.etiqueta) await etiqueta(d.etiqueta);
  }catch(err){ aviso('Erro: ' + err.message, 'err'); }
});
$('of-busca').addEventListener('input', renderModelos);
$('of-d-salvar').addEventListener('click', salvarCarretel);
$('of-d-fechar').addEventListener('click', () => $('of-dialogo').close());
$('of-d-hex').addEventListener('input', e => e.target.dataset.mudou = '1');

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  modelos = []; fila = []; filamentos = []; produtos = []; pedidos = [];
  render();
  if(!user) return;
  const ouvir = (nome, guardar) => parar.push(onSnapshot(collection(db,nome), s => { guardar(s.docs.map(d => ({ ...d.data(), id:d.id, _id:d.id }))); render(); },
    err => aviso(`${nome}: ${err.message}`, 'err')));
  ouvir('modelos', l => modelos = l.sort((a,b) => String(a.nome).localeCompare(String(b.nome))));
  ouvir('fila', l => fila = l.sort((a,b) => (a.ordem || 0) - (b.ordem || 0)));
  ouvir('produtos', l => produtos = l);
  ouvir('pedidos', l => pedidos = l);
  ouvir('filamentos', l => {
    filamentos = l;
    // Veio pelo QR Code da etiqueta: abre direto o carretel
    if(abrirDaEtiqueta && l.length){
      const id = abrirDaEtiqueta; abrirDaEtiqueta = null;
      setTimeout(() => { window.goToTab?.('oficina'); abrirCarretel(id); });
    }
  });
});
