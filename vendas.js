// Aba "Vendas": dados dos pedidos da Bling (trazidos pela ponte) cruzados com a precificadora
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, addDoc, setDoc, onSnapshot, query, where, deleteField }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { FAIXAS, taxaShopee } from './taxas.js';
import { analisar, desde, porCanal, conferir, semLigacao, oQueImprimir, chaveItem } from './vendas-regras.js';

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);
const brl = n => (n < 0 ? '-' : '') + 'R$ ' + Math.abs(Number(n || 0)).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const dia = d => d ? d.split('-').reverse().slice(0,2).join('/') : '';
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
let vendas = [], produtos = [], fila = [], vinculos = {}, status = null, parar = [];

const vazio = t => `<div class="unit-hint">${t}</div>`;
const cartao = (nome, sub, linhas) => `<div class="item-card" style="opacity:1"><div class="item-name">${nome}</div>${sub ? `<div class="item-sub">${sub}</div>` : ''}<div class="item-unit-info">${linhas}</div></div>`;

function renderStatus(){
  $('vd-status').innerHTML = !status ? 'Ainda sem dados. Configure a Bling na ponte (veja o LEIA-ME).'
    : status.erro ? `⚠️ ${esc(status.erro)}`
    : `Atualizado em ${new Date(status.em).toLocaleString('pt-BR')}`;
}

function renderCanais(){
  const linhas = porCanal(vendas, hojeISO());
  const c = x => `${brl(x.v)} <small>(${x.n})</small>`;
  $('vd-canais').innerHTML = linhas.length ? `<div class="item-grid">${linhas.map(l => cartao(esc(l.canal), '',
    `<span>Hoje: <strong>${c(l.hoje)}</strong></span><span>7 dias: <strong>${c(l.semana)}</strong></span><span>30 dias: <strong>${c(l.mes)}</strong></span>`)).join('')}</div>`
    : vazio('Nenhuma venda nos últimos 30 dias.');
}

function renderLucro(){
  const lista = desde(vendas, hojeISO(), 30).map(v => ({ v, a:analisar(v, produtos, vinculos) }))
    .sort((x,y) => y.v.data.localeCompare(x.v.data) || Number(y.v.numero) - Number(x.v.numero));
  const ok = lista.filter(x => x.a.lucro !== null);
  const soma = f => ok.reduce((s,x) => s + f(x), 0);
  $('vd-resumo').innerHTML = lista.length ? `<div class="item-unit-info" style="margin-bottom:10px"><span>Lucro em 30 dias: <strong style="color:${soma(x => x.a.lucro) < 0 ? 'var(--red)' : 'var(--neon)'}">${brl(soma(x => x.a.lucro))}</strong> em ${ok.length} de ${lista.length} pedidos</span>
    <span>Recebido ${brl(soma(x => x.a.liquido))} · custo de produção ${brl(soma(x => x.a.custo))}</span></div>` : '';
  $('vd-pedidos').innerHTML = lista.length ? lista.slice(0,40).map(({v,a}) => cartao(
    `${dia(v.data)} · ${esc(v.canal)} · nº ${esc(v.numero)}`,
    v.itens.map(i => `${i.qtd}× ${esc(i.nome)}`).join(' · '),
    a.lucro !== null
      ? `<span>Venda ${brl(v.base)} · tarifa ${brl(v.comissao)}${v.frete ? ` · frete ${brl(v.frete)}` : ''} · custo ${brl(a.custo)}</span><span>Lucro: <strong style="color:${a.lucro < 0 ? 'var(--red)' : 'var(--neon)'}">${brl(a.lucro)}</strong></span>`
      : `<span>Venda ${brl(v.base)}</span><span>⏳ ${a.semTaxa ? 'a Bling ainda não trouxe a tarifa' : 'ligue o produto abaixo para ver o lucro'}</span>`)).join('')
    : vazio('Nenhum pedido nos últimos 30 dias.');
}

function renderLigacoes(){
  const faltam = semLigacao(vendas, produtos, vinculos);
  const ordenados = produtos.slice().sort((a,b) => String(a.nome).localeCompare(String(b.nome)));
  const opcoes = ordenados.map(p => `<option value="${esc(p._id)}">${esc(p.nome)}${p.custoProducao ? '' : ' (sem custo)'}</option>`).join('');
  // Não redesenha enquanto você está escolhendo
  if(!$('vd-ligar').contains(document.activeElement)){
    $('vd-ligar').innerHTML = faltam.length ? faltam.slice(0,30).map((f,n) => cartao(esc(f.nome), `${f.codigo ? 'código ' + esc(f.codigo) + ' · ' : ''}${f.qtd} vendido(s)`,
      `<span><select data-produto="${n}" style="max-width:100%"><option value="">Qual produto é este?</option>${opcoes}</select></span>
       <span>Unidades por venda <input type="number" min="1" value="1" data-un="${n}" style="width:70px"> <button type="button" class="btn-sm btn-calc" data-ligar="${esc(f.chave)}" data-n="${n}">Ligar</button></span>`)).join('')
      : vazio('Todos os itens vendidos estão ligados a um produto. ✅');
  }
  const feitas = Object.entries(vinculos);
  $('vd-feitas').innerHTML = feitas.map(([chave,v]) => {
    const item = vendas.flatMap(x => x.itens).find(i => chaveItem(i) === chave);
    return `<div class="item-unit-info"><span>${esc(item?.nome || chave.slice(2))} → ${esc(produtos.find(p => p._id === v.id)?.nome || 'produto apagado')} (${v.un || 1} un.)
      <button type="button" class="btn-sm btn-delete" data-desligar="${esc(chave)}">Desfazer</button></span></div>`;
  }).join('') || vazio('Nenhuma ligação manual.');
}

function renderTaxas(){
  const g = conferir(vendas, FAIXAS, taxaShopee);
  $('vd-taxas').innerHTML = g.length ? `<div class="item-grid">${g.map(f => cartao(
    f.ate === Infinity ? `A partir de ${brl(f.de)}` : `${brl(f.de)} a ${brl(f.ate)}`, `${f.n} pedido(s) · médias por unidade`,
    `<span>Shopee cobrou: <strong>${brl(f.cobrado)}</strong></span><span>Calculadora previu: <strong>${brl(f.previsto)}</strong></span>${f.frete ? `<span>Frete descontado à parte: ${brl(f.frete)}</span>` : ''}
     <span>${f.confere ? '✅ Confere' : `⚠️ <strong style="color:var(--red)">${f.diferenca > 0 ? 'Cobrando ' + brl(f.diferenca) + ' a mais' : 'Cobrando ' + brl(-f.diferenca) + ' a menos'}</strong>`}</span>`)).join('')}</div>`
    : vazio('Ainda não há pedidos da Shopee com tarifa importada para comparar.');
}

function renderImprimir(){
  const l = oQueImprimir(vendas, produtos, vinculos, fila, hojeISO());
  $('vd-imprimir').innerHTML = l.length ? `<div class="item-grid">${l.slice(0,20).map(x => cartao(esc(x.p.nome),
    `${x.vendidos} vendidos em 30 dias · ${x.estoque} em estoque${x.naFila ? ` · ${x.naFila} na fila` : ''}`,
    `<span><button type="button" class="btn-sm btn-calc" data-fila="${esc(x.p._id)}" data-copias="${x.sugerir}">➕ Pôr ${x.sugerir} na fila</button></span>`)).join('')}</div>`
    : vazio('Estoque e fila cobrem os próximos 14 dias dos produtos ligados.');
}

function render(){ renderStatus(); renderCanais(); renderLucro(); renderLigacoes(); renderTaxas(); renderImprimir(); }

$('vendas').addEventListener('click', async e => {
  const b = e.target.closest('button');
  if(!b) return;
  const d = b.dataset;
  try{
    if(b.id === 'vd-atualizar'){
      await setDoc(doc(db,'vendas_info','pedido'), { em:Date.now() });
      aviso('Pedido enviado. A ponte precisa estar ligada.');
    }else if(d.ligar){
      const id = $('vendas').querySelector(`[data-produto="${d.n}"]`).value;
      if(!id) return aviso('Escolha o produto', 'err');
      const un = Math.max(1, Math.round(Number($('vendas').querySelector(`[data-un="${d.n}"]`).value) || 1));
      b.blur();
      await setDoc(doc(db,'vendas_info','vinculos'), { mapa:{ [d.ligar]:{ id, un } } }, { merge:true });
      aviso('Ligado ✓');
    }else if(d.desligar){
      await setDoc(doc(db,'vendas_info','vinculos'), { mapa:{ [d.desligar]:deleteField() } }, { merge:true });
    }else if(d.fila){
      const p = produtos.find(x => x._id === d.fila);
      b.disabled = true;
      await addDoc(collection(db,'fila'), { produtoId:p._id, nome:p.nome, copias:Number(d.copias), ordem:fila.reduce((m,f) => Math.max(m, f.ordem || 0), 0) + 1 });
      aviso('Na fila da Oficina ✓');
    }
  }catch(err){ aviso('Erro: ' + err.message, 'err'); }
});

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  vendas = []; produtos = []; fila = []; vinculos = {}; status = null;
  render();
  if(!user) return;
  const erro = nome => err => aviso(`${nome}: ${err.message}`, 'err');
  const inicio = new Date(Date.now() - 90*864e5).toISOString().slice(0,10);
  parar.push(onSnapshot(query(collection(db,'vendas'), where('data','>=',inicio)), s => { vendas = s.docs.map(d => ({ itens:[], ...d.data() })); render(); }, erro('vendas')));
  parar.push(onSnapshot(collection(db,'produtos'), s => { produtos = s.docs.map(d => ({ ...d.data(), _id:d.id })); render(); }, erro('produtos')));
  parar.push(onSnapshot(collection(db,'fila'), s => { fila = s.docs.map(d => d.data()); render(); }, erro('fila')));
  parar.push(onSnapshot(doc(db,'vendas_info','vinculos'), s => { vinculos = s.data()?.mapa || {}; render(); }, erro('vínculos')));
  parar.push(onSnapshot(doc(db,'vendas_info','status'), s => { status = s.data() || null; renderStatus(); }, erro('status')));
});
