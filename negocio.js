// Aba "Negócio": calendário, lucro por hora, promoção, orçamento e relatório da farm
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, onSnapshot }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { taxaShopee, precoPara, automatico } from './taxas.js';

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const num = id => Number($(id).value) || 0;
const produtos = () => window._produtos || [];
const filamentos = () => window._filamentos || [];
const LIMITE_MANUTENCAO = 100; // horas entre uma limpeza/lubrificação e outra
let impressoes = [], manutencao = {}, parar = [];

/* ── Calendário ─────────────────────────────────────────── */
const enesimo = (ano, mes, diaSemana, n) => {
  const d = new Date(ano, mes, 1);
  d.setDate(1 + (diaSemana - d.getDay() + 7) % 7 + (n-1)*7);
  return d;
};
function pascoa(a){
  const g = a%19, c = Math.floor(a/100), h = (c - Math.floor(c/4) - Math.floor((8*c+13)/25) + 19*g + 15) % 30;
  const i = h - Math.floor(h/28)*(1 - Math.floor(29/(h+1))*Math.floor((21-g)/11));
  const l = i - (a + Math.floor(a/4) + i + 2 - c + Math.floor(c/4)) % 7;
  const mes = 3 + Math.floor((l+40)/44);
  return new Date(a, mes-1, l + 28 - 31*Math.floor(mes/4));
}
const datas = a => {
  const bf = enesimo(a,10,4,4); bf.setDate(bf.getDate()+1);
  return [
    ['Volta às aulas', new Date(a,1,1), 'organizadores, porta-lápis, chaveiros'],
    ['Páscoa', pascoa(a), 'coelhos, porta-ovos, lembrancinhas'],
    ['Dia das Mães', enesimo(a,4,0,2), 'vasos, porta-joias, luminárias'],
    ['Dia dos Namorados', new Date(a,5,12), 'itens personalizados, suportes de foto'],
    ['Dia dos Pais', enesimo(a,7,0,2), 'suportes de mesa, itens geek'],
    ['Dia das Crianças', new Date(a,9,12), 'articulados, brinquedos, action figures'],
    ['Halloween', new Date(a,9,31), 'abóboras, decoração temática'],
    ['Black Friday', bf, 'estoque dos campeões de venda'],
    ['Natal', new Date(a,11,25), 'enfeites, presépios, presentes']
  ];
};
function calendario(){
  const hoje = new Date(); hoje.setHours(0,0,0,0);
  const prox = [...datas(hoje.getFullYear()), ...datas(hoje.getFullYear()+1)]
    .map(([nome, dia, ideias]) => ({ nome, dia, ideias, faltam: Math.round((dia - hoje)/864e5) }))
    .filter(d => d.faltam >= 0).sort((a,b) => a.faltam - b.faltam).slice(0,4);
  $('ng-calendario').innerHTML = prox.map(d => {
    const [rotulo, classe] = d.faltam <= 20 ? ['Última chamada','badge-esgotado'] : d.faltam <= 60 ? ['Produzir agora','badge-low'] : ['Planejar','badge-ok'];
    return `<div class="item-unit-info" style="margin-bottom:8px"><span><strong>${d.nome}</strong> · ${d.dia.toLocaleDateString('pt-BR')} · faltam ${d.faltam} dias <span class="badge ${classe}">${rotulo}</span></span><span>${d.ideias}</span></div>`;
  }).join('');
}

/* ── Lucro por hora ─────────────────────────────────────── */
function horas(tempo){
  const t = String(tempo || '').toLowerCase().replace(',', '.');
  const h = t.match(/([\d.]+)\s*h/), m = t.match(/(\d+)\s*m/);
  if(h || m) return Number(h?.[1] || 0) + Number(m?.[1] || 0)/60;
  return Number(t) || 0;
}
const taxas = p => ({ perc: Number(p?.calcData?.taxaPerc) || 0, fixa: Number(p?.calcData?.taxaFixa) || 0 });
const lucro = (preco, custo, perc, fixa) => preco - custo - preco*perc/100 - fixa;
function ranking(){
  const linhas = [], faltam = [];
  produtos().forEach(p => {
    const h = horas(p.tempo);
    if(!(h > 0 && p.precoVenda > 0 && p.custoProducao >= 0)) return faltam.push(p.nome);
    const { perc, fixa } = taxas(p);
    const l = lucro(p.precoVenda, p.custoProducao, perc, fixa);
    linhas.push({ nome:p.nome, l, h, porHora:l/h });
  });
  linhas.sort((a,b) => b.porHora - a.porHora);
  $('ng-ranking').innerHTML = (linhas.map((x,i) => `<div class="item-unit-info" style="margin-bottom:6px"><span><strong>${i+1}. ${esc(x.nome)}</strong> · <strong style="color:${x.porHora > 0 ? 'var(--neon)' : 'var(--red)'}">${brl(x.porHora)}/h</strong></span><span>lucro ${brl(x.l)} em ${x.h.toFixed(1)} h</span></div>`).join('') || '<div class="unit-hint">Nenhum produto com preço e tempo de impressão.</div>')
    + (faltam.length ? `<div class="unit-hint">Fora do ranking (falta preço ou tempo, salve pela aba Precificar): ${faltam.map(esc).join(', ')}</div>` : '');
}

/* ── Simulador de promoção ──────────────────────────────── */
function simular(){
  const preco = num('ng-sim-preco'), custo = num('ng-sim-custo'), perc = num('ng-sim-perc'), fixa = num('ng-sim-fixa');
  const desc = num('ng-sim-desc'), cupom = num('ng-sim-cupom');
  if(!(preco > 0) || perc >= 100) return $('ng-sim-res').innerHTML = '<div class="unit-hint">Informe o preço e o custo.</div>';
  const final = preco*(1 - desc/100);
  // Produto com taxa automática: a comissão acompanha a faixa do preço com desconto
  const modo = produtos().find(x => x._id === $('ng-sim-prod').value)?.calcData?.taxaModo;
  const t = automatico(modo) ? taxaShopee(final, modo) : { perc, fixa };
  if(automatico(modo)){ $('ng-sim-perc').value = t.perc; $('ng-sim-fixa').value = t.fixa.toFixed(2); }
  const l = lucro(final, custo, t.perc, t.fixa) - cupom;
  const minimo = precoPara(custo + cupom, modo, perc, fixa);
  const descMax = Math.max(0, (1 - minimo/preco)*100);
  $('ng-sim-res').innerHTML = `<div class="item-unit-info">
    <span>Preço na promoção: <strong>${brl(final)}</strong></span>
    <span>Resultado por venda: <strong style="color:${l >= 0 ? 'var(--neon)' : 'var(--red)'}">${brl(l)} ${l < 0 ? '(prejuízo)' : ''}</strong></span>
    <span>Preço mínimo sem prejuízo: <strong>${brl(minimo)}</strong></span>
    <span>Desconto máximo: <strong>${descMax.toFixed(1)}%</strong></span></div>`;
}

/* ── Orçamento ──────────────────────────────────────────── */
function calcOrcamento(){
  const fil = filamentos().find(f => f._id === $('ng-orc-fil').value);
  const gramas = num('ng-orc-gramas'), h = num('ng-orc-horas'), qtd = Math.max(1, Math.floor(num('ng-orc-qtd')));
  const custo = gramas/1000*(fil?.precoKg || 0) + h*num('ng-orc-hora') + num('ng-orc-mao');
  const unit = Math.round(custo*(1 + num('ng-orc-margem')/100)*100)/100;
  return { fil, gramas, h, qtd, custo, unit, total:unit*qtd, ok: !!fil && gramas > 0 };
}
function orcamento(){
  const o = calcOrcamento();
  $('ng-orc-res').innerHTML = o.ok
    ? `<div class="item-unit-info"><span>Custo por peça: <strong>${brl(o.custo)}</strong> (só você vê)</span><span>Preço por peça: <strong>${brl(o.unit)}</strong></span><span>Total: <strong style="color:var(--neon)">${brl(o.total)}</strong></span></div>`
    : '<div class="unit-hint">Escolha o filamento e informe as gramas.</div>';
}
function textoOrcamento(){
  const o = calcOrcamento();
  if(!o.ok){ aviso('Escolha o filamento e informe as gramas', 'err'); return null; }
  return [
    '*Orçamento — GLM Universe*', '',
    `Cliente: ${$('ng-orc-cliente').value.trim() || '—'}`,
    `Item: ${$('ng-orc-item').value.trim() || 'Peça sob encomenda'}`,
    `Material: ${o.fil.tipo || 'PLA'} ${o.fil.cor}`,
    `Quantidade: ${o.qtd}`,
    `Valor unitário: ${brl(o.unit)}`,
    `*Total: ${brl(o.total)}*`,
    `Prazo: ${Math.max(1, num('ng-orc-prazo'))} dias`,
    'Orçamento válido por 7 dias.'
  ].join('\n');
}

/* ── Relatório e manutenção ─────────────────────────────── */
const hDe = lista => lista.reduce((s,i) => s + (i.duracaoMin || 0), 0)/60;
function relatorio(){
  const desde = Date.now() - Number($('ng-periodo').value)*864e5;
  const lista = impressoes.filter(i => i.terminadoEm >= desde);
  const falhas = lista.filter(i => i.resultado === 'FAILED');
  const resumo = l => `${l.length} impressões · ${l.filter(i => i.resultado === 'FAILED').length} falhas · ${hDe(l).toFixed(1)} h`;
  const nomes = [...new Map(impressoes.map(i => [i.impressora, i.nome]))].sort((a,b) => String(a[1]).localeCompare(String(b[1])));
  const porArquivo = new Map();
  falhas.forEach(i => porArquivo.set(i.arquivo || 'sem nome', (porArquivo.get(i.arquivo || 'sem nome') || 0) + 1));
  if(!impressoes.length) return $('ng-relatorio').innerHTML = '<div class="unit-hint">Ainda não há impressões. Elas entram quando terminam com a ponte ligada.</div>';
  $('ng-relatorio').innerHTML = `<div class="item-unit-info" style="margin-bottom:10px">
      <span><strong>Total:</strong> ${resumo(lista)}</span>
      <span>Taxa de falha: <strong>${lista.length ? Math.round(falhas.length/lista.length*100) : 0}%</strong> · filamento perdido registrado: <strong>${falhas.reduce((s,i) => s + (i.gramas || 0), 0).toFixed(0)} g</strong></span></div>`
    + nomes.map(([id, nome]) => {
      const desdeManut = hDe(impressoes.filter(i => i.impressora === id && i.terminadoEm > (manutencao[id]?.feitaEm || 0)));
      const vencida = desdeManut >= LIMITE_MANUTENCAO;
      return `<div class="item-unit-info" style="margin-bottom:6px"><span><strong>${esc(nome)}:</strong> ${resumo(lista.filter(i => i.impressora === id))}</span>
        <span>${vencida ? '⚠️ ' : ''}${desdeManut.toFixed(1)} h desde a última manutenção (sugerida a cada ${LIMITE_MANUTENCAO} h) <button type="button" class="btn-sm ${vencida ? 'btn-calc' : 'btn-edit'}" data-manut="${esc(id)}">Feita agora</button></span></div>`;
    }).join('')
    + (porArquivo.size ? `<div class="unit-hint">Mais falharam: ${[...porArquivo].sort((a,b) => b[1]-a[1]).slice(0,5).map(([a,n]) => `${esc(a)} (${n})`).join(', ')}</div>` : '');
}

/* ── Ligações ───────────────────────────────────────────── */
function opcoes(el, html){
  if(el.dataset.html === html) return;
  const antes = el.value; el.innerHTML = html; el.dataset.html = html;
  if([...el.options].some(o => o.value === antes)) el.value = antes;
}
function atualizar(){
  opcoes($('ng-sim-prod'), '<option value="">digitar valores</option>' + produtos().map(p => `<option value="${esc(p._id)}">${esc(p.nome)}</option>`).join(''));
  opcoes($('ng-orc-fil'), '<option value="">escolha</option>' + filamentos().map(f => `<option value="${esc(f._id)}">${esc(f.cor)} (${esc(f.marca)}) · ${brl(f.precoKg)}/kg</option>`).join(''));
  calendario(); ranking(); simular(); orcamento(); relatorio();
}
$('negocio').addEventListener('input', e => {
  if(e.target.id.startsWith('ng-sim')) simular();
  if(e.target.id.startsWith('ng-orc')) orcamento();
  if(e.target.id === 'ng-orc-hora'){ try{ localStorage.setItem('ng-hora', e.target.value); }catch{ /* só não lembra */ } }
});
$('ng-sim-prod').addEventListener('change', e => {
  const p = produtos().find(x => x._id === e.target.value);
  if(p){
    const t = taxas(p);
    $('ng-sim-preco').value = p.precoVenda || ''; $('ng-sim-custo').value = p.custoProducao?.toFixed?.(2) || '';
    $('ng-sim-perc').value = t.perc; $('ng-sim-fixa').value = t.fixa;
  }
  simular();
});
$('ng-periodo').addEventListener('change', relatorio);
$('ng-orc-copiar').addEventListener('click', async () => {
  const t = textoOrcamento();
  if(!t) return;
  try{ await navigator.clipboard.writeText(t); aviso('Orçamento copiado ✓'); }
  catch{ prompt('Copie o orçamento:', t); }
});
$('ng-orc-pdf').addEventListener('click', () => {
  const t = textoOrcamento();
  if(!t) return;
  const j = window.open('', '_blank');
  if(!j) return aviso('Permita pop-ups para imprimir', 'err');
  j.document.write(`<!doctype html><meta charset="utf-8"><title>Orçamento GLM Universe</title><body style="font:16px/1.7 sans-serif;max-width:600px;margin:40px auto;white-space:pre-line">${esc(t).replace(/\*/g,'')}`);
  j.document.close(); j.focus(); j.print();
});
$('ng-relatorio').addEventListener('click', async e => {
  const b = e.target.closest('[data-manut]');
  if(!b || !confirm('Registrar que a manutenção desta impressora foi feita agora?')) return;
  try{ await setDoc(doc(db,'manutencao',b.dataset.manut), { feitaEm:Date.now() }); }
  catch(err){ aviso('Erro: ' + err.message, 'err'); }
});
// Redesenha ao abrir a aba (produtos e filamentos já carregados)
document.querySelector('.sb-item[data-tab=negocio]').addEventListener('click', atualizar);
try{ $('ng-orc-hora').value = localStorage.getItem('ng-hora') || ''; }catch{ /* sem armazenamento */ }

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = []; impressoes = []; manutencao = {};
  if(!user) return;
  const erro = err => aviso('Relatório: ' + err.message, 'err');
  parar = [
    onSnapshot(collection(db,'impressoes'), s => { impressoes = s.docs.map(d => ({ id:d.id, ...d.data() })); relatorio(); }, erro),
    onSnapshot(collection(db,'manutencao'), s => { manutencao = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); relatorio(); }, erro)
  ];
});
