// Aba "Monitor": status ao vivo das impressoras, gravado pela ponte
import { getApp } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-app.js";
import { getFirestore, collection, addDoc, onSnapshot }
  from "https://www.gstatic.com/firebasejs/9.22.0/firebase-firestore.js";
import { getAuth, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/9.22.0/firebase-auth.js";

const app = getApp();
const db = getFirestore(app);
const auth = getAuth(app);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const aviso = (m,t) => window.toast ? window.toast(m,t) : console.log(m);

const ESTADOS = {
  IDLE:['Livre','badge-ok'], FINISH:['Terminou','badge-ok'], RUNNING:['Imprimindo','badge-producao'],
  PREPARE:['Preparando','badge-producao'], SLICING:['Preparando','badge-producao'],
  PAUSE:['Pausada','badge-low'], FAILED:['Falhou','badge-esgotado']
};
let impressoras = [], cameras = {}, parar = [];
const hora = ms => new Date(ms).toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit', second:'2-digit' });

const tempo = min => min >= 60 ? `${Math.floor(min/60)}h ${min%60}m` : `${min} min`;

function render(){
  const lista = [...impressoras].sort((a,b) => String(a.nome).localeCompare(String(b.nome)));
  let imprimindo = 0, livres = 0, atencao = 0;
  $('mf-grid').innerHTML = lista.map(p => {
    const semSinal = Date.now() - p.atualizadoEm > 180000;
    const fora = semSinal || !p.conectada;
    const [rotulo, classe] = fora ? [semSinal ? 'Sem sinal' : 'Desligada', 'badge-esgotado'] : (ESTADOS[p.estado] || ['Aguardando dados','badge-low']);
    const ativa = !fora && ['RUNNING','PREPARE','PAUSE'].includes(p.estado);
    const alerta = !fora && (p.erro || p.estado === 'FAILED' || p.estado === 'PAUSE');
    if(!fora && ['RUNNING','PREPARE'].includes(p.estado)) imprimindo++;
    if(!fora && ['IDLE','FINISH'].includes(p.estado)) livres++;
    if(alerta || fora) atencao++;
    const bandejas = (p.bandejas || []).map(b =>
      `<span class="receita-mini-tag" style="${b.ativa?'border-color:var(--neon)':''}"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;background:${/^#[0-9a-f]{6}$/i.test(b.cor)?b.cor:'transparent'};border:1px solid var(--bdr2)"></span>${esc(b.slot)} ${esc(b.tipo)}</span>`).join('');
    const btn = (acao, texto, cls='btn-edit', valor='') => `<button class="btn-sm ${cls}" data-id="${esc(p.id)}" data-acao="${acao}" data-valor="${valor}">${texto}</button>`;
    const botao = fora ? '' : [
      p.estado === 'RUNNING' ? btn('pause','⏸ Pausar') : '',
      p.estado === 'PAUSE' ? btn('resume','▶ Retomar','btn-calc') : '',
      ativa ? btn('stop','⏹ Parar','btn-del') : '',
      btn('foto','📷 Foto'),
      btn('light', p.luz ? '💡 Apagar' : '💡 Acender', 'btn-edit', p.luz ? 0 : 1),
      ativa ? `<select data-id="${esc(p.id)}" data-vel class="btn-sm btn-edit" style="width:auto">${['Silencioso','Padrão','Sport','Ludicrous'].map((n,i) => `<option value="${i+1}" ${p.velocidade===i+1?'selected':''}>${n}</option>`).join('')}</select>` : ''
    ].join('');
    const recente = p.aviso && Date.now() - p.aviso.em < 600000 ? `<div class="unit-hint">ℹ️ ${esc(p.aviso.texto)}</div>` : '';
    return `<div class="item-card${alerta||fora?' esgotado':''}" style="opacity:1">
      <div class="item-name">${esc(p.nome)} <span class="badge ${classe}">${rotulo}</span></div>
      <div class="item-sub">${esc(p.modelo)}${ativa && p.arquivo ? ' · ' + esc(p.arquivo) : ''}</div>
      ${!fora && /^[A-Za-z0-9+\/=]+$/.test(cameras[p.id]?.jpg || '') ? `<img alt="Câmera" src="data:image/jpeg;base64,${cameras[p.id].jpg}" style="width:100%;border-radius:8px;margin:6px 0"><div class="unit-hint">Foto das ${hora(cameras[p.id].em)}</div>` : ''}
      ${ativa ? `<div class="item-qty">${Number(p.progresso)||0}%</div>
        <div class="fil-bar-track" style="margin-bottom:8px"><div class="fil-bar-fill" style="width:${Math.min(100,Number(p.progresso)||0)}%"></div></div>` : ''}
      ${fora ? '' : `<div class="item-unit-info">
        ${ativa ? `<span>⏱️ Faltam <strong>${tempo(Number(p.restanteMin)||0)}</strong> · camada ${Number(p.camada)||0}/${Number(p.camadas)||0}</span>` : ''}
        <span>🌡️ Bico ${Number(p.bico)||0}° · Mesa ${Number(p.mesa)||0}°</span>
        ${p.erro ? `<span style="color:var(--red)">⚠️ Erro ${Number(p.erro).toString(16).toUpperCase()}: veja a impressora</span>` : ''}
      </div>`}
      <div class="receita-mini">${fora ? '' : bandejas}</div>
      ${recente}
      <div class="card-actions" style="flex-wrap:wrap">${botao}</div>
    </div>`;
  }).join('') || '<div class="empty-state"><div class="empty-icon">🖨️</div>Nenhuma impressora ainda. Inicie a ponte no computador da farm.</div>';
  $('mf-resumo').textContent = lista.length ? `${imprimindo} imprimindo · ${livres} livre(s) · ${atencao} precisando de atenção` : '';
  const badge = $('mf-badge');
  badge.textContent = atencao;
  badge.style.display = atencao ? 'inline-flex' : 'none';
}

async function mandar(dados, silencioso){
  await addDoc(collection(db,'comandos_farm'), { ...dados, por:auth.currentUser.email, criadoEm:Date.now() });
  if(!silencioso) aviso('Comando enviado. O status atualiza em alguns segundos.');
}

$('mf-grid').addEventListener('change', async e => {
  if(!e.target.matches('select[data-vel]')) return;
  try{ await mandar({ impressora:e.target.dataset.id, acao:'speed', valor:Number(e.target.value) }); }
  catch(err){ aviso('Erro: ' + err.message, 'err'); }
});

$('mf-grid').addEventListener('click', async e => {
  const b = e.target.closest('button[data-acao]');
  if(!b) return;
  const p = impressoras.find(x => x.id === b.dataset.id);
  const acao = b.dataset.acao;
  const perguntas = { pause:'Pausar a impressão', resume:'Retomar a impressão', stop:'PARAR DE VEZ (não dá para retomar) a impressão' };
  if(!p || (perguntas[acao] && !confirm(`${perguntas[acao]} em "${p.nome}"?`))) return;
  const extra = acao === 'light' ? { valor:b.dataset.valor === '1' } : {};
  b.disabled = true;
  try{
    await mandar({ impressora:p.id, acao, ...extra }, acao === 'foto');
    setTimeout(() => b.disabled = false, 3000);
  }catch(err){ aviso('Erro: ' + err.message, 'err'); b.disabled = false; }
});

onAuthStateChanged(auth, user => {
  parar.forEach(f => f()); parar = [];
  if(!user){ impressoras = []; cameras = {}; render(); return; }
  const erro = err => aviso(err.code === 'permission-denied' ? 'Monitor: ajuste as regras do Firestore' : 'Monitor: ' + err.message, 'err');
  parar = [
    onSnapshot(collection(db,'impressoras'), s => { impressoras = s.docs.map(d => ({ id:d.id, ...d.data() })); render(); }, erro),
    onSnapshot(collection(db,'cameras'), s => { cameras = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); render(); }, erro)
  ];
});
setInterval(render, 30000); // detecta a ponte parada

// Fotos automáticas: só com a aba Monitor na tela
setInterval(() => {
  if(!auth.currentUser || !$('mf-auto').checked || document.hidden || !$('monitor').offsetParent) return;
  impressoras.filter(p => p.conectada && Date.now() - p.atualizadoEm <= 180000)
    .forEach(p => mandar({ impressora:p.id, acao:'foto' }, true).catch(() => {}));
}, 60000);
