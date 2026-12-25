// Painel de vendas do Dashboard (dados da Bling, resumidos)
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, onSnapshot, query, where }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { serieDiaria, resumo, somarDias } from './vendas-regras.js';

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const brl = n => (n < 0 ? '-' : '') + 'R$ ' + Math.abs(Number(n || 0)).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const hojeISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const curta = d => d.split('-').reverse().slice(0,2).join('/');

// Cada canal tem sempre a mesma cor
const CORES = { 'Shopee':'#d95926', 'Venda direta':'#3987e5', 'Mercado Livre':'#c98500', 'Amazon':'#199e70', 'Magazine Luiza':'#9085e9' };
const OUTROS = '#8892a4';
let vendas = [], produtos = [], vinculos = {}, parar = [], dias = 30, linha = null, rosca = null;

$('painel-vendas').innerHTML = `
  <div class="pv-topo">
    <h3>Vendas <span>Bling · marketplaces e diretas</span></h3>
    <div class="pv-periodo">${[7,30,90].map(n => `<button type="button" data-dias="${n}"${n === dias ? ' class="ativo"' : ''}>${n} dias</button>`).join('')}
      <button type="button" data-ver>Ver detalhes →</button></div>
  </div>
  <div class="pv-stats" id="pv-stats"></div>
  <div class="pv-grade">
    <div class="pv-painel pv-largo"><h4>Vendas por dia</h4><div class="pv-grafico"><canvas id="pv-linha" role="img" aria-label="Valor vendido por dia"></canvas></div></div>
    <div class="pv-painel"><h4>Por canal</h4><div class="pv-rosca"><canvas id="pv-canais" role="img" aria-label="Vendas por canal"></canvas><div id="pv-centro"></div></div><div id="pv-legenda"></div></div>
    <div class="pv-painel pv-largo"><h4>Mais vendidos <small>unidades</small></h4><div id="pv-top"></div></div>
    <div class="pv-painel"><h4>Margem de lucro</h4><div id="pv-margem"></div></div>
  </div>`;

/* ── Peças ─────────────────────────────────────────────── */
// Minigráfico no rodapé do cartão
function faisca(valores, cor, id){
  if(valores.every(v => !v)) return '';
  const min = Math.min(0, ...valores), max = Math.max(...valores, min + 1);
  const pts = valores.map((v,i) => `${(i/(valores.length-1)*100).toFixed(2)},${(34 - (v-min)/(max-min)*30).toFixed(2)}`).join(' L');
  return `<svg viewBox="0 0 100 36" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${cor}" stop-opacity=".45"/><stop offset="1" stop-color="${cor}" stop-opacity="0"/></linearGradient></defs>
    <path d="M${pts} L100,36 L0,36 Z" fill="url(#${id})"/><path d="M${pts}" fill="none" stroke="${cor}" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}
const stat = (nome, valor, sub, cor, valores, id) => `<div class="pv-stat" style="--c:${cor}"><div class="pv-nome">${nome}</div><div class="pv-valor">${valor}</div><div class="pv-sub">${sub}</div>${faisca(valores, cor, id)}</div>`;

// Medidor em meia-lua, de 0 a 100%
function medidor(pct){
  const arco = (de, ate) => {
    const p = v => { const a = Math.PI*(1 - v/100); return `${(100 + 80*Math.cos(a)).toFixed(2)},${(95 - 80*Math.sin(a)).toFixed(2)}`; };
    return `M${p(de)} A80,80 0 0 1 ${p(ate)}`;
  };
  const v = Math.max(0, Math.min(100, pct));
  const cor = pct < 15 ? '#ef4444' : pct < 30 ? '#f59e0b' : '#00c781';
  const estado = pct < 15 ? '⚠ Baixa' : pct < 30 ? '● Atenção' : '✓ Boa';
  return `<svg viewBox="0 0 200 112" class="pv-medidor" role="img" aria-label="Margem de ${pct.toFixed(0)}%">
    <path d="${arco(0,100)}" fill="none" stroke="#1e2330" stroke-width="18"/>
    ${v > 0.5 ? `<path d="${arco(0,v)}" fill="none" stroke="${cor}" stroke-width="18" style="filter:drop-shadow(0 0 6px ${cor}66)"/>` : ''}
    <text x="100" y="92" text-anchor="middle" class="pv-pct">${pct.toFixed(0)}%</text>
    <text x="100" y="110" text-anchor="middle" class="pv-estado">${estado}</text></svg>`;
}

const gradiente = cor => ({ chart }) => {
  const a = chart.chartArea;
  if(!a) return cor + '33';
  const g = chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
  g.addColorStop(0, cor + '66'); g.addColorStop(1, cor + '00');
  return g;
};

function graficos(serie, r){
  if(!window.Chart) return;
  const dadosLinha = { labels:serie.map(p => curta(p.data)), datasets:[{ data:serie.map(p => p.total), borderColor:'#3987e5', borderWidth:2, fill:true,
    backgroundColor:gradiente('#3987e5'), cubicInterpolationMode:'monotone', pointRadius:0, pointHoverRadius:5, pointHoverBackgroundColor:'#3987e5' }] };
  if(linha){ linha.data = dadosLinha; linha.$serie = serie; linha.update('none'); }
  else{
    linha = new Chart($('pv-linha'), { type:'line', data:dadosLinha, options:{ responsive:true, maintainAspectRatio:false, interaction:{ mode:'index', intersect:false },
      plugins:{ legend:{ display:false }, tooltip:{ displayColors:false, callbacks:{ label:c => `${brl(c.raw)} em ${c.chart.$serie[c.dataIndex].n} pedido(s)` } } },
      scales:{ x:{ ticks:{ color:'#8892a4', maxTicksLimit:8, maxRotation:0, font:{ size:11 } }, grid:{ display:false } },
        y:{ beginAtZero:true, ticks:{ color:'#8892a4', maxTicksLimit:5, font:{ size:11 }, callback:v => v >= 1000 ? (v/1000).toLocaleString('pt-BR') + 'k' : v }, grid:{ color:'rgba(255,255,255,0.05)' }, border:{ display:false } } } } });
    linha.$serie = serie;
  }
  const ordem = Object.keys(CORES);
  const pos = c => ordem.includes(c) ? ordem.indexOf(c) : ordem.length;
  const canais = r.canais.slice().sort((a,b) => pos(a[0]) - pos(b[0]));
  const dadosRosca = { labels:canais.map(c => c[0]), datasets:[{ data:canais.map(c => c[1]), backgroundColor:canais.map(c => CORES[c[0]] || OUTROS), borderColor:'#12151c', borderWidth:2 }] };
  if(rosca){ rosca.data = dadosRosca; rosca.update('none'); }
  else rosca = new Chart($('pv-canais'), { type:'doughnut', data:dadosRosca, options:{ responsive:true, maintainAspectRatio:false, cutout:'74%',
    plugins:{ legend:{ display:false }, tooltip:{ callbacks:{ label:c => ` ${brl(c.raw)}` } } } } });
  $('pv-centro').innerHTML = `<strong>${r.n}</strong><span>pedido${r.n === 1 ? '' : 's'}</span>`;
  $('pv-legenda').innerHTML = canais.length ? canais.map(([nome,v]) =>
    `<div><i style="background:${CORES[nome] || OUTROS}"></i><span>${esc(nome)}</span><b>${brl(v)}</b><em>${r.total ? Math.round(v/r.total*100) : 0}%</em></div>`).join('')
    : '<div class="unit-hint">Sem vendas no período.</div>';
}

function render(){
  const hoje = hojeISO();
  const serie = serieDiaria(vendas, produtos, vinculos, hoje, dias);
  const r = resumo(vendas, produtos, vinculos, hoje, dias);
  const hj = serie.at(-1), ontem = serie.at(-2);
  // Compara com o período anterior só quando há histórico que o cubra inteiro
  const primeira = vendas.reduce((m,v) => v.data < m ? v.data : m, hoje);
  let variacao = `${r.n} pedido(s)`;
  if(primeira <= somarDias(hoje, 1 - 2*dias)){
    const antes = resumo(vendas, produtos, vinculos, somarDias(hoje, -dias), dias).total;
    if(antes) variacao += ` · ${r.total >= antes ? '▲' : '▼'} ${Math.abs((r.total/antes - 1)*100).toFixed(0)}% que antes`;
  }
  $('pv-stats').innerHTML =
    stat('Hoje', brl(hj.total), `${hj.n} pedido(s) · ontem ${brl(ontem.total)}`, '#9085e9', serie.slice(-7).map(p => p.total), 'pvf1') +
    stat(`Vendido em ${dias} dias`, brl(r.total), variacao, '#3987e5', serie.map(p => p.total), 'pvf2') +
    stat('Ticket médio', brl(r.n ? r.total/r.n : 0), 'por pedido', '#c98500', serie.map(p => p.n ? p.total/p.n : 0), 'pvf3') +
    stat(`Lucro em ${dias} dias`, brl(r.lucro), `calculado em ${r.comLucro} de ${r.n} pedido(s)`, r.lucro < 0 ? '#ef4444' : '#00c781', serie.map(p => p.lucro), 'pvf4');
  const maior = r.top[0]?.[1] || 1;
  $('pv-top').innerHTML = r.top.length ? r.top.map(([nome,n]) =>
    `<div class="pv-barra"><span title="${esc(nome)}">${esc(nome)}</span><div><i style="width:${(n/maior*100).toFixed(1)}%"></i></div><b>${n}</b></div>`).join('')
    : '<div class="unit-hint">Sem vendas no período.</div>';
  $('pv-margem').innerHTML = r.margem === null ? '<div class="unit-hint">Ligue os itens vendidos aos produtos (aba Vendas) para ver a margem.</div>'
    : medidor(r.margem) + `<div class="unit-hint" style="text-align:center">Lucro sobre o valor dos produtos, antes do imposto da nota.</div>`;
  graficos(serie, r);
}

$('painel-vendas').addEventListener('click', e => {
  const b = e.target.closest('button');
  if(!b) return;
  if(b.dataset.ver !== undefined) return window.goToTab?.('vendas');
  dias = Number(b.dataset.dias);
  $('painel-vendas').querySelectorAll('[data-dias]').forEach(x => x.classList.toggle('ativo', x === b));
  render();
});

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  vendas = []; produtos = []; vinculos = {};
  render();
  if(!user) return;
  const erro = nome => err => console.error(nome, err);
  const inicio = new Date(Date.now() - 180*864e5).toISOString().slice(0,10);
  parar.push(onSnapshot(query(collection(db,'vendas'), where('data','>=',inicio)), s => { vendas = s.docs.map(d => ({ itens:[], ...d.data() })); render(); }, erro('vendas')));
  parar.push(onSnapshot(collection(db,'produtos'), s => { produtos = s.docs.map(d => ({ ...d.data(), _id:d.id })); render(); }, erro('produtos')));
  parar.push(onSnapshot(doc(db,'vendas_info','vinculos'), s => { vinculos = s.data()?.mapa || {}; render(); }, erro('vinculos')));
});
