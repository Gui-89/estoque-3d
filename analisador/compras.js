// Tela "Compras Públicas": lê as oportunidades coletadas do PNCP, analisa itens e edital com a IA e calcula o piso do lance.
import { initializeApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, doc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged, signInWithPopup, GoogleAuthProvider } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";
import { configurar, custoPeca } from "../custos-regras.js";
import { diasRestantes, sem, soHttps } from "../compras/regras.js";
import { PONTOS, promptEdital, normalizarEdital, pisoDeLance, lucroNoLote, plataformaDe } from "../compras/edital-regras.js";

const app = initializeApp({ apiKey:"AIzaSyDEWD_R8z5dFFEhRQ1bUUpk9CCo47a7RHA", authDomain:"estoque-3d.firebaseapp.com", projectId:"estoque-3d",
  storageBucket:"estoque-3d.firebasestorage.app", messagingSenderId:"970757670839", appId:"1:970757670839:web:cf41d4c9ad4acac96c0a32" });
const db = getFirestore(app), auth = getAuth(app);

const RAW = "https://raw.githubusercontent.com/Gui-89/estoque-3d/main/compras/oportunidades.json";
const PNCP_API = "https://pncp.gov.br/api/pncp";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const web = u => esc(soHttps(u));
const brl = n => 'R$ ' + Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits:2, maximumFractionDigits:2 });
const seguro = id => String(id).replace(/[^A-Za-z0-9_-]/g, '_');
const aviso = (t, ms = 3500) => { const e = $('toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(e._t); e._t = setTimeout(() => e.style.display = 'none', ms); };

let dados = null, status = {}, custosSalvos = {}, filamentos = [], parar = [];
const abertos = new Set();          // cartões com o painel aberto
const ocupados = new Set();         // cartões com IA trabalhando
const perfil = () => ({
  regime: localStorage.getItem('cp_regime') || 'mei',
  imposto: Number(localStorage.getItem('cp_imposto') ?? 6),
  frete: Number(localStorage.getItem('cp_frete') ?? 8),
  margem: Number(localStorage.getItem('cp_margem') ?? 25)
});

// ── DADOS ──────────────────────────────────────────────────────
async function carregar() {
  const versao = Math.floor(Date.now() / 300000);
  for (const u of [`${RAW}?v=${versao}`, "../compras/oportunidades.json"]) {
    try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) return await r.json(); } catch { /* tenta o próximo */ }
  }
  return null;
}
const diasDe = o => o.encerramento ? diasRestantes(o.encerramento) : null;

function renderFonte() {
  if (!dados) {
    $('fonte').innerHTML = '⚠️ Ainda não há coleta. No GitHub, abra <strong>Actions → Coletar compras públicas → Run workflow</strong> e espere terminar (uns 5 minutos).';
    return;
  }
  const horas = Math.round((Date.now() - Date.parse(dados.geradoEm)) / 36e5);
  const t = dados.totais || {};
  $('fonte').innerHTML = `Coleta do PNCP há ${horas < 1 ? 'menos de 1 hora' : horas + ' h'} (roda às 6h e às 18h) · ${t.abertas ?? '?'} compras abertas, ${t.examinadas ?? '?'} examinadas por dentro, <strong>${t.oportunidades ?? dados.oportunidades.length} com itens imprimíveis</strong>`
    + (horas > 36 ? ' <span class="neg">— dados velhos: a coleta automática pode ter falhado (veja a aba Actions)</span>' : '')
    + (dados.avisos?.length ? ` <span class="aviso">· ${dados.avisos.length} aviso(s) do PNCP na coleta</span>` : '');
}

// ── FILTROS ────────────────────────────────────────────────────
function preencherUF() {
  const atual = $('f-uf').value;
  const ufs = [...new Set((dados?.oportunidades || []).map(o => o.uf).filter(Boolean))].sort();
  $('f-uf').innerHTML = '<option value="">Todos</option>' + ufs.map(u => `<option>${esc(u)}</option>`).join('');
  $('f-uf').value = ufs.includes(atual) ? atual : '';
}

function visiveis() {
  if (!dados) return [];
  const txt = sem($('f-texto').value).trim(), uf = $('f-uf').value, mod = $('f-mod').value;
  const max = Number($('f-dias').value) || Infinity, vmax = Number($('f-valor').value) || Infinity, ver = $('f-ver').value;
  const lista = dados.oportunidades.filter(o => {
    const d = diasDe(o);
    if (d === null || d < 0) return false;
    const est = status[seguro(o.id)]?.estado || '';
    if (ver === '' ? est === 'ignorada' : est !== ver) return false;
    if (uf && o.uf !== uf) return false;
    if (mod === 'dispensa' && !/dispensa/i.test(o.modalidade)) return false;
    if (mod === 'preg' && !/preg/i.test(o.modalidade)) return false;
    if (d > max) return false;
    if (o.valor && o.valor > vmax) return false;
    if (txt && !sem(`${o.objeto} ${o.orgao} ${o.municipio} ${o.itens.map(i => i.desc).join(' ')}`).includes(txt)) return false;
    return true;
  });
  const ordem = $('f-ordem').value;
  lista.sort((a, b) => ordem === 'prazo' ? diasDe(a) - diasDe(b) : ordem === 'valor' ? b.valor - a.valor : (b.pontos - a.pontos || diasDe(a) - diasDe(b)));
  return lista;
}

// ── CUSTO E PISO ───────────────────────────────────────────────
const cfgCusto = () => configurar(custosSalvos);
function linhaItem(it, ia) {
  const p = perfil();
  const custo = ia && ia.imprimivel !== false && ia.gramas > 0 && ia.horas > 0
    ? custoPeca({ gramas: ia.gramas, horas: ia.horas, tipo: ia.material || '' }, cfgCusto(), filamentos).total : null;
  const piso = custo ? pisoDeLance({ custo, vu: it.vu, impostoPct: p.imposto, fretePct: p.frete, margemPct: p.margem }) : null;
  const lucro = piso ? lucroNoLote({ custo, piso: piso.piso, vu: it.vu, qtd: it.qtd, impostoPct: p.imposto, fretePct: p.frete }) : null;
  return { custo, piso, lucro };
}

// ── CARTÕES ────────────────────────────────────────────────────
function tabelaItens(o, ia) {
  const porN = Object.fromEntries((ia?.itens || []).map(x => [Number(x.n), x]));
  const linhas = o.itens.map(it => {
    const x = porN[it.n];
    const c = linhaItem(it, x);
    const ver = !x ? '—' : x.imprimivel === false ? '<span class="neg">não imprime</span>' : c.piso?.cabe === true ? '<span class="ok">✅ cabe</span>' : c.piso?.cabe === false ? '<span class="neg">⛔ abaixo do piso</span>' : '<span class="aviso">sem valor de referência</span>';
    return `<tr><td>${esc(it.desc)}${x?.obs ? `<div class="num">${esc(x.obs)}</div>` : ''}</td><td>${it.qtd} ${esc(it.un)}</td><td>${it.vu ? brl(it.vu) : '—'}</td>
      <td>${x ? `${esc(x.gramas)} g · ${esc(x.horas)} h` : '—'}</td><td>${c.custo ? brl(c.custo) : '—'}</td>
      <td>${c.piso ? `<strong>${brl(c.piso.piso)}</strong>${c.piso.folgaPct !== null ? `<div class="num">dá p/ baixar ${c.piso.folgaPct}%</div>` : ''}` : '—'}</td>
      <td>${c.lucro?.noReferencia !== null && c.lucro ? brl(c.lucro.noReferencia) : '—'}</td><td>${ver}</td></tr>`;
  }).join('');
  return `<table><tr><th>Item</th><th>Qtd</th><th>Ref. unit.</th><th>Estimativa IA</th><th>Custo unit.</th><th>Piso do lance</th><th>Lucro no lote (ref.)</th><th></th></tr>${linhas}</table>
    ${ia?.resumo ? `<div class="num" style="margin-top:6px">🤖 ${esc(ia.resumo)} <em>(estimativa da IA: confira gramas e horas)</em></div>` : ''}`;
}

const ICONE = { ok: ['✓', 'ok'], atencao: ['⚠', 'aviso'], nao_encontrado: ['?', 'num'] };
function painelEdital(ed) {
  if (!ed) return '';
  const cor = { PROPOR: 'ok', AVALIAR: 'aviso', EVITAR: 'neg' }[ed.veredito];
  const pontos = PONTOS.map(p => {
    const x = ed.pontos[p.id], [ic, cl] = ICONE[x.status];
    return `<div class="pto"><div class="ic ${cl}">${ic}</div><div><strong>${esc(p.rotulo)}</strong><small>${esc(p.ajuda)}</small></div>
      <div>${x.valor ? esc(x.valor) : '<span class="num">não consta no edital</span>'}${x.obs ? `<small>${esc(x.obs)}</small>` : ''}</div></div>`;
  }).join('');
  return `<div class="painel"><div><span class="selo ${cor}">${esc(ed.veredito)}</span> ${esc(ed.motivoVeredito)}</div>
    ${ed.resumo ? `<div class="num" style="margin:6px 0">${esc(ed.resumo)}</div>` : ''}
    ${ed.exclusivo === true ? '<div class="aviso">Exclusiva para MEI/ME/EPP: confira se você se enquadra.</div>' : ''}
    ${ed.precisaAmostra ? '<div class="aviso">Pede amostra: conte o prazo e o custo.</div>' : ''}
    ${ed.lacunas >= 5 ? `<div class="aviso">Atenção: ${ed.lacunas} pontos não foram achados. Pode ser o arquivo errado (ex.: só o termo de referência). Leia o edital inteiro.</div>` : ''}
    ${pontos}
    ${ed.riscos.length ? `<div style="margin-top:8px"><strong>Riscos</strong><ul style="margin-left:18px">${ed.riscos.map(r => `<li>${esc(r)}</li>`).join('')}</ul></div>` : ''}
    <div class="num" style="margin-top:6px">A IA pode errar: confirme no edital antes de propor.</div></div>`;
}

function cartao(o) {
  const id = seguro(o.id), st = status[id] || {}, d = diasDe(o), aberto = abertos.has(id), trab = ocupados.has(id);
  const corDias = d <= 1 ? 'neg' : d <= 3 ? 'aviso' : 'ok';
  const plat = plataformaDe(o.linkOrigem);
  const excl = /exclusiv[^.]{0,40}(me|epp|mei|microempresa|pequeno porte)/i.test(`${o.objeto} ${o.info}`);
  const estado = { acompanhando: '⭐ acompanhando', proposta: '📨 proposta feita', ignorada: '🚫 ignorada' }[st.estado] || '';
  return `<div class="cartao" data-id="${esc(id)}">
    <div class="topo"><div><h3>${esc(o.municipio)}/${esc(o.uf)} · ${esc(o.orgao)}</h3>
      <div class="num"><span class="selo">${esc(o.modalidade)}</span>${plat ? `<span class="selo">${esc(plat)}</span>` : ''}${excl ? '<span class="selo aviso">exclusiva ME/EPP/MEI?</span>' : ''}${estado ? `<span class="selo ok">${estado}</span>` : ''}</div></div>
      <div style="text-align:right"><div class="${corDias}"><strong>${d <= 0 ? 'encerra hoje' : `encerra em ${d} dia(s)`}</strong></div>
      <div class="num">${o.valor ? 'estimado ' + brl(o.valor) : 'valor sigiloso'}</div></div></div>
    <div style="margin:8px 0">${esc(o.objeto.slice(0, 320))}${o.objeto.length > 320 ? '…' : ''}</div>
    <div class="itens">${o.itens.slice(0, 5).map(i => `<div>• ${esc(i.desc)} <span class="num">— ${i.qtd} ${esc(i.un)}${i.vu ? ' × ' + brl(i.vu) : ''}</span></div>`).join('')}
      ${o.itens.length > 5 ? `<div class="num">+ ${o.itens.length - 5} item(ns) parecidos</div>` : ''}
      ${o.totalItens > o.itens.length ? `<div class="num">(a compra tem ${o.totalItens} itens no total)</div>` : ''}</div>
    <div class="acoes">
      <button class="peq" data-a="itens" ${trab ? 'disabled' : ''}>${st.analiseItens ? '🔄 Refazer custo e piso' : '🤖 Custo e piso dos itens'}</button>
      <button class="peq" data-a="edital" ${trab ? 'disabled' : ''}>📄 Analisar edital</button>
      <button class="peq sec" data-a="acompanhar">${st.estado === 'acompanhando' ? 'Tirar de acompanhando' : '⭐ Acompanhar'}</button>
      <button class="peq sec" data-a="proposta">${st.estado === 'proposta' ? 'Desmarcar proposta' : '📨 Já propus'}</button>
      <button class="peq sec" data-a="ignorar">${st.estado === 'ignorada' ? 'Voltar' : '🚫 Ignorar'}</button>
      ${o.linkPncp ? `<a href="${web(o.linkPncp)}" target="_blank" rel="noopener"><button class="peq sec">PNCP ↗</button></a>` : ''}
      ${o.linkOrigem ? `<a href="${web(o.linkOrigem)}" target="_blank" rel="noopener"><button class="peq sec">Sistema do órgão ↗</button></a>` : ''}
    </div>
    ${trab ? '<div class="num" style="margin-top:8px">⏳ A IA está trabalhando (pode levar até 1 minuto)…</div>' : ''}
    ${st.analiseItens ? tabelaItens(o, st.analiseItens) : ''}
    ${st.edital ? painelEdital(normalizarEdital(st.edital)) : ''}
    ${aberto ? painelUpload(o) : ''}
  </div>`;
}

function painelUpload(o) {
  return `<div class="painel"><strong>Edital para analisar</strong>
    <div class="ajuda">1) Tento baixar o edital direto do PNCP. Se o navegador não deixar, 2) baixe o PDF pelo botão "PNCP ↗" e escolha o arquivo abaixo.</div>
    <div class="linha" style="margin-top:8px"><button class="peq" data-a="baixar">Baixar do PNCP e analisar</button>
    <div><label>ou escolha o PDF do edital</label><input type="file" accept="application/pdf" data-a="arquivo"></div></div></div>`;
}

function render() {
  const lista = visiveis();
  $('contagem').textContent = dados ? `${lista.length} oportunidade(s) com os filtros atuais` : '';
  $('lista').innerHTML = lista.slice(0, 60).map(cartao).join('') || (dados ? '<div class="caixa num">Nenhuma oportunidade com esses filtros.</div>' : '');
  if (lista.length > 60) $('lista').insertAdjacentHTML('beforeend', `<div class="num">Mostrando as 60 primeiras de ${lista.length}. Use os filtros.</div>`);
}

// ── IA (Gemini) ────────────────────────────────────────────────
const RESERVA = ["gemini-2.5-flash", "gemini-flash-latest"];
async function gemini(parts) {
  const key = localStorage.getItem('ps_api_key');
  if (!key) throw new Error('Cadastre a chave do Gemini no Print Scout → Configurações.');
  let cache = []; try { cache = JSON.parse(localStorage.getItem('ps_model_cache') || 'null')?.lista || []; } catch { /* sem cache */ }
  const bom = localStorage.getItem('ps_model_ok');
  const ordem = [...new Set([...(bom ? [bom] : []), ...cache, ...RESERVA])];
  let ultimo;
  for (const modelo of ordem) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent?key=${key}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(90000),
        body: JSON.stringify({ contents: [{ parts }], generationConfig: { temperature: 0.2, maxOutputTokens: 8192, responseMimeType: 'application/json' } })
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(`${r.status}: ${e.error?.message || 'erro'}`); }
      const j = await r.json(), c = j.candidates?.[0];
      const texto = (c?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
      if (!texto) throw new Error(c?.finishReason === 'MAX_TOKENS' ? 'A resposta da IA foi cortada' : 'A IA não respondeu');
      localStorage.setItem('ps_model_ok', modelo);
      return JSON.parse(texto.replace(/^```json\s*|```\s*$/g, ''));
    } catch (e) {
      ultimo = e.name === 'TimeoutError' ? new Error(`${modelo}: sem resposta a tempo`) : e;
      if (/sem resposta a tempo|^(404|429|500|503)\b|not found|quota|overloaded|high demand/i.test(ultimo.message)) continue;
      throw ultimo;
    }
  }
  throw ultimo || new Error('Nenhum modelo Gemini disponível');
}

const salvarStatus = (id, parte) => setDoc(doc(db, 'compras_status', id), { ...parte, atualizadoEm: Date.now() }, { merge: true })
  .catch(e => aviso('Não consegui salvar: ' + e.message));

async function analisarItens(o) {
  const id = seguro(o.id);
  const lista = o.itens.slice(0, 10).map(i => `- item ${i.n}: ${i.desc} | qtd ${i.qtd} ${i.un} | valor unit. ${i.vu || 'sem'}`).join('\n');
  const r = await gemini([{ text: `Você estima a fabricação de itens de uma compra pública em impressão 3D FDM (impressora Bambu A1, mesa 256x256x256 mm, PLA ou PETG, peça única por vez).
Para cada item diga se dá para imprimir, e se sim, gramas e horas de impressão POR UNIDADE (estimativa honesta, com suportes e acabamento simples), material e uma observação curta (risco: norma, INMETRO, resistência, cor).
Compra: ${o.objeto}
Itens:
${lista}
Responda só JSON: {"resumo":"1 frase","itens":[{"n":1,"imprimivel":true,"nota":0-10,"gramas":0,"horas":0,"material":"PLA","obs":""}]}` }]);
  const itens = (r.itens || []).map(x => ({ n: Number(x.n), imprimivel: x.imprimivel !== false, nota: Number(x.nota) || 0,
    gramas: Math.max(0, Number(x.gramas) || 0), horas: Math.max(0, Number(x.horas) || 0), material: String(x.material || '').slice(0, 12), obs: String(x.obs || '').slice(0, 160) }));
  const analise = { em: Date.now(), resumo: String(r.resumo || '').slice(0, 300), itens };
  status[id] = { ...(status[id] || {}), analiseItens: analise };
  await salvarStatus(id, { analiseItens: analise });
}

const paraBase64 = blob => new Promise((ok, falha) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(',')[1]); f.onerror = () => falha(f.error); f.readAsDataURL(blob); });

async function analisarEdital(o, blob) {
  const id = seguro(o.id);
  if (blob.size > 18 * 1024 * 1024) throw new Error('O PDF passa de 18 MB. Envie só a parte principal do edital.');
  const r = await gemini([{ text: promptEdital(o) }, { inline_data: { mime_type: 'application/pdf', data: await paraBase64(blob) } }]);
  const edital = normalizarEdital(r);
  status[id] = { ...(status[id] || {}), edital };
  await salvarStatus(id, { edital });
}

async function baixarEditalPNCP(o) {
  const base = `${PNCP_API}/v1/orgaos/${o.cnpj}/compras/${o.ano}/${o.seq}/arquivos`;
  const lr = await fetch(base, { signal: AbortSignal.timeout(20000) });
  if (!lr.ok) throw new Error(`o PNCP respondeu ${lr.status}`);
  const lista = await lr.json();
  const arqs = Array.isArray(lista) ? lista : (lista.data || []);
  if (!arqs.length) throw new Error('a compra não tem arquivos no PNCP');
  const ed = arqs.find(a => /edital/i.test(`${a.tipoDocumentoNome || ''} ${a.titulo || ''}`)) || arqs[0];
  const url = soHttps(ed.url) || `${base}/${ed.sequencialDocumento}`;
  const fr = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!fr.ok) throw new Error(`o arquivo respondeu ${fr.status}`);
  const blob = await fr.blob();
  const cab = new Uint8Array(await blob.slice(0, 5).arrayBuffer());
  if (String.fromCharCode(...cab) !== '%PDF-') throw new Error('o arquivo principal não é PDF (pode ser ZIP ou DOC)');
  return blob;
}

// ── EVENTOS ────────────────────────────────────────────────────
async function trabalhar(id, fn) {
  ocupados.add(id); render();
  try { await fn(); }
  catch (e) { aviso('❌ ' + e.message, 9000); }
  finally { ocupados.delete(id); render(); }
}

$('lista').addEventListener('click', async ev => {
  const b = ev.target.closest('button[data-a]');
  if (!b) return;
  const cart = b.closest('.cartao'), id = cart.dataset.id;
  const o = dados.oportunidades.find(x => seguro(x.id) === id);
  const a = b.dataset.a;
  const marcar = novo => { const est = status[id]?.estado === novo ? '' : novo; status[id] = { ...(status[id] || {}), estado: est }; salvarStatus(id, { estado: est }); render(); };
  if (a === 'acompanhar') return marcar('acompanhando');
  if (a === 'proposta') return marcar('proposta');
  if (a === 'ignorar') return marcar('ignorada');
  if (a === 'itens') return trabalhar(id, () => analisarItens(o));
  if (a === 'edital') { abertos.has(id) ? abertos.delete(id) : abertos.add(id); return render(); }
  if (a === 'baixar') return trabalhar(id, async () => {
    let blob;
    try { blob = await baixarEditalPNCP(o); }
    catch (e) { throw new Error(`Não consegui baixar do PNCP (${e.message}). Baixe o PDF pelo botão "PNCP ↗" e escolha o arquivo.`); }
    await analisarEdital(o, blob);
  });
});
$('lista').addEventListener('change', ev => {
  const inp = ev.target.closest('input[data-a="arquivo"]');
  if (!inp || !inp.files[0]) return;
  const id = inp.closest('.cartao').dataset.id, o = dados.oportunidades.find(x => seguro(x.id) === id), f = inp.files[0];
  if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return aviso('Escolha um arquivo PDF.');
  trabalhar(id, () => analisarEdital(o, f));
});

for (const id of ['f-texto', 'f-uf', 'f-mod', 'f-dias', 'f-valor', 'f-ordem', 'f-ver']) $(id).addEventListener(id === 'f-texto' || id === 'f-valor' ? 'input' : 'change', render);

function iniciarPerfil() {
  const p = perfil();
  $('p-regime').value = p.regime; $('p-imposto').value = p.imposto; $('p-frete').value = p.frete; $('p-margem').value = p.margem;
  const guardar = () => {
    localStorage.setItem('cp_regime', $('p-regime').value);
    for (const [k, i] of [['imposto', 'p-imposto'], ['frete', 'p-frete'], ['margem', 'p-margem']]) localStorage.setItem('cp_' + k, $(i).value === '' ? '0' : $(i).value);
    avisoMEI(); render();
  };
  for (const i of ['p-regime', 'p-imposto', 'p-frete', 'p-margem']) $(i).addEventListener('change', guardar);
  avisoMEI();
}
function avisoMEI() {
  $('p-mei').textContent = $('p-regime').value === 'mei'
    ? 'MEI: o limite de faturamento anual é R$ 81 mil até 2026 e sobe para R$ 110 mil em 2027 (LC 238/2026). Some o que já vende na Shopee e na Amazon: vendas ao governo contam no mesmo limite. Confirme com seu contador se o seu CNAE permite vender esses produtos.'
    : '';
}

$('btn-entrar').onclick = () => signInWithPopup(auth, new GoogleAuthProvider()).catch(e => alert(e.message));
onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  $('entrar').classList.toggle('oculto', !!user);
  $('app').classList.toggle('oculto', !user);
  if (!user) return;
  parar = [
    onSnapshot(collection(db, 'compras_status'), s => { status = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); render(); }, e => aviso('Erro ao ler suas marcações: ' + e.message)),
    onSnapshot(doc(db, 'radar', 'custos'), s => { custosSalvos = s.data() || {}; render(); }, () => {}),
    onSnapshot(collection(db, 'filamentos'), s => { filamentos = s.docs.map(d => d.data()); render(); }, () => {})
  ];
  iniciarPerfil();
  carregar().then(d => { dados = d; renderFonte(); preencherUF(); render(); });
});
