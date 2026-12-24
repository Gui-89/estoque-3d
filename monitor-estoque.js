// Aba "Monitor": leva as impressões terminadas para o estoque
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, updateDoc, onSnapshot, query, where, runTransaction }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const lista = document.getElementById('me-lista');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');
const produtos = () => window._produtos || [];
const filamentos = () => window._filamentos || [];
let pendentes = [], parar = null, pararModelos = null, modelos = [];

// Lembra qual produto cada arquivo gera (neste navegador)
function lembrado(arquivo){ try{ return JSON.parse(localStorage.getItem('me-arquivos') || '{}')[arquivo]; }catch{ return null; } }
function lembrar(arquivo, dados){
  try{
    const m = JSON.parse(localStorage.getItem('me-arquivos') || '{}');
    m[arquivo] = dados; localStorage.setItem('me-arquivos', JSON.stringify(m));
  }catch{ /* sem armazenamento: só não lembra */ }
}

const opcoes = (itens, escolhido, vazio) => `<option value="">${vazio}</option>` +
  itens.map(([v,t]) => `<option value="${esc(v)}" ${v === escolhido ? 'selected' : ''}>${esc(t)}</option>`).join('');

function receitaDe(prod){
  if(prod?.receita?.length) return prod.receita;
  if(prod?.gasto > 0) return [{ label:'Filamento', gramas: prod.unidade === 'kg' ? prod.gasto*1000 : prod.gasto }];
  return [{ label:'Filamento', gramas:0 }];
}

// Linhas de filamento: gramas do produto × peças (falha: só a parte já impressa)
function preencherFilamentos(card){
  const imp = pendentes.find(x => x.id === card.dataset.id);
  const prod = produtos().find(p => p._id === card.querySelector('[data-prod]').value);
  const pecas = Math.max(1, Number(card.querySelector('[data-pecas]').value) || 1);
  const parte = imp.resultado === 'FINISH' ? 1 : (imp.progresso || 0) / 100;
  // Sem receita no produto: usa o peso do modelo catalogado (mesa única), já para a mesa inteira
  const modelo = modelos.find(m => m.placas === 1 && norm(m.nome) === norm(imp.arquivo));
  const doModelo = !receitaDe(prod).some(r => r.gramas > 0) && modelo?.filamentos?.length;
  const linhas = doModelo ? modelo.filamentos.map(f => ({ label:`${f.tipo} (do modelo)`, gramas:f.gramas })) : receitaDe(prod);
  const vezes = doModelo ? 1 : pecas;
  card.querySelector('[data-fils]').innerHTML = linhas.map(r => `<div class="form-row">
    <div class="form-group"><label>${esc(r.label || 'Filamento')}</label><select data-fil>${opcoes(filamentos().map(f => [f._id, `${f.cor} (${f.marca}) · ${f.qtd}${f.unidade || 'g'}`]), r.filId, 'escolha o filamento')}</select></div>
    <div class="form-group"><label>Gramas usadas</label><input type="number" step="any" min="0" data-gramas value="${Number(((r.gramas || 0)*vezes*parte).toFixed(1))}"></div></div>`).join('');
}

function render(){
  // Não redesenha um cartão já aberto, para não apagar o que foi digitado
  const abertos = new Map([...lista.querySelectorAll('[data-id]')].map(e => [e.dataset.id, e]));
  lista.querySelector('[data-vazio]')?.remove();
  abertos.forEach((el, id) => { if(!pendentes.some(x => x.id === id)) el.remove(); });
  pendentes.forEach(imp => {
    if(abertos.has(imp.id)) return;
    const ok = imp.resultado === 'FINISH';
    const memo = lembrado(imp.arquivo);
    const nome = norm(imp.arquivo);
    const sugerido = produtos().find(p => p._id === memo?.produto)?._id
      || produtos().find(p => norm(p.nome) && nome.includes(norm(p.nome)))?._id || '';
    const card = document.createElement('div');
    card.className = 'item-card'; card.dataset.id = imp.id; card.style.cssText = 'opacity:1;margin-bottom:10px';
    card.innerHTML = `<div class="item-name">${esc(imp.arquivo || 'Impressão sem nome')} <span class="badge ${ok ? 'badge-ok' : 'badge-esgotado'}">${ok ? 'Concluída' : `Falhou em ${Number(imp.progresso) || 0}%`}</span></div>
      <div class="item-sub">${esc(imp.nome)} · ${new Date(imp.terminadoEm).toLocaleString('pt-BR')}</div>
      <div class="form-row">
        <div class="form-group"><label>Produto</label><select data-prod>${opcoes(produtos().map(p => [p._id, p.nome]), sugerido, 'sem produto (só filamento)')}</select></div>
        <div class="form-group"><label>${ok ? 'Peças prontas' : 'Peças na mesa'}</label><input type="number" min="1" step="1" data-pecas value="${memo?.pecas || 1}"></div>
      </div>
      <div data-fils></div>
      <label style="display:flex;gap:8px;align-items:center;cursor:pointer;margin-bottom:8px"><input type="checkbox" data-baixar checked style="width:auto;margin:0"> Dar baixa no filamento (desmarque se o pedido já deu a baixa)</label>
      <div class="card-actions"><button type="button" class="btn-sm btn-calc" data-registrar>✅ Registrar</button><button type="button" class="btn-sm btn-delete" data-ignorar>Ignorar</button></div>`;
    lista.appendChild(card);
    preencherFilamentos(card);
  });
  if(!pendentes.length) lista.innerHTML = '<div class="unit-hint" data-vazio>Nenhuma impressão esperando registro.</div>';
}

// Tudo numa transação: ou grava tudo ou nada, e nunca registra duas vezes
async function registrar(imp, prodId, pecas, usos){
  await runTransaction(db, async t => {
    const refImp = doc(db,'impressoes',imp.id);
    const atual = await t.get(refImp);
    if(!atual.exists() || atual.data().registrada) throw new Error('essa impressão já foi registrada');
    const somar = imp.resultado === 'FINISH' && prodId;
    const refProd = somar ? doc(db,'produtos',prodId) : null;
    const prod = refProd ? await t.get(refProd) : null;
    const porFil = new Map();
    usos.forEach(u => porFil.set(u.filId, (porFil.get(u.filId) || 0) + u.gramas));
    const fils = [];
    for(const [id, gramas] of porFil){
      const ref = doc(db,'filamentos',id), snap = await t.get(ref);
      if(!snap.exists()) throw new Error('filamento não encontrado');
      fils.push({ ref, id, gramas, dados:snap.data() });
    }
    const base = { data:new Date().toISOString(), usuario:auth.currentUser?.email || '—' };
    const movimento = m => t.set(doc(collection(db,'movimentos')), { ...base, ...m });
    for(const f of fils){
      const kg = f.dados.unidade === 'kg';
      const resto = Math.max(0, (kg ? f.dados.qtd*1000 : f.dados.qtd) - f.gramas);
      t.update(f.ref, { qtd: kg ? resto/1000 : resto });
      movimento({ tipo:'saida', colecao:'filamentos', itemId:f.id, itemNome:`${f.dados.cor} (${f.dados.marca})`, quantidade:f.gramas, unidade:'g',
        motivo:`Impressão ${imp.resultado === 'FINISH' ? '' : 'falhada '}— ${imp.nome} | ${imp.arquivo}` });
    }
    if(somar){
      if(!prod.exists()) throw new Error('produto não encontrado');
      t.update(refProd, { qtd:(prod.data().qtd || 0) + pecas });
      movimento({ tipo:'entrada', colecao:'produtos', itemId:prodId, itemNome:prod.data().nome, quantidade:pecas, unidade:'un.', motivo:`Impresso em ${imp.nome}` });
    }
    t.update(refImp, { registrada:true, registradaEm:Date.now(), gramas:usos.reduce((s,u) => s + u.gramas, 0), produto:prodId || '', pecas:somar ? pecas : 0 });
  });
}

lista.addEventListener('change', e => {
  const card = e.target.closest('[data-id]');
  if(card && e.target.matches('[data-prod],[data-pecas]')) preencherFilamentos(card);
});

lista.addEventListener('click', async e => {
  const botao = e.target.closest('[data-registrar],[data-ignorar]');
  if(!botao) return;
  const card = botao.closest('[data-id]');
  const imp = pendentes.find(x => x.id === card.dataset.id);
  if(!imp) return;
  if(botao.matches('[data-ignorar]')){
    if(confirm('Descartar sem mexer no estoque?')) updateDoc(doc(db,'impressoes',imp.id), { registrada:true, ignorada:true }).catch(err => aviso('Erro: ' + err.message, 'err'));
    return;
  }
  const prodId = card.querySelector('[data-prod]').value;
  const pecas = Math.floor(Number(card.querySelector('[data-pecas]').value));
  if(!(pecas >= 1)) return aviso('Informe a quantidade de peças', 'err');
  let usos = [];
  if(card.querySelector('[data-baixar]').checked){
    const sel = [...card.querySelectorAll('[data-fil]')], gr = [...card.querySelectorAll('[data-gramas]')];
    usos = sel.map((s,i) => ({ filId:s.value, gramas:Number(gr[i].value) })).filter(u => u.gramas > 0);
    if(usos.some(u => !u.filId)) return aviso('Escolha o filamento de cada linha', 'err');
  }
  if(!usos.length && !(prodId && imp.resultado === 'FINISH')) return aviso('Nada para registrar: use "Ignorar"', 'err');
  botao.disabled = true;
  try{
    await registrar(imp, prodId, pecas, usos);
    lembrar(imp.arquivo, { produto:prodId, pecas });
    aviso('Estoque atualizado ✓');
  }catch(err){ aviso('Erro: ' + err.message, 'err'); botao.disabled = false; }
});

onAuthStateChanged(auth, user => {
  parar?.(); pararModelos?.(); parar = pararModelos = null;
  pendentes = []; lista.innerHTML = '';
  if(!user) return;
  pararModelos = onSnapshot(collection(db,'modelos'), s => { modelos = s.docs.map(d => d.data()); }, () => {});
  // Espera produtos e filamentos chegarem antes de montar os cartões
  const desenhar = (tentativas = 20) => (produtos().length || filamentos().length || !tentativas) ? render() : setTimeout(() => desenhar(tentativas-1), 500);
  parar = onSnapshot(query(collection(db,'impressoes'), where('registrada','==',false)), s => {
    pendentes = s.docs.map(d => ({ id:d.id, ...d.data() })).sort((a,b) => b.terminadoEm - a.terminadoEm);
    desenhar();
  }, err => aviso('Impressões: ' + err.message, 'err'));
});
