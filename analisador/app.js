// ═══════════════════════════════════════════════════════════════
//  PRINT SCOUT — app.js
//  Radar de Produtos 3D com IA (Claude API)
// ═══════════════════════════════════════════════════════════════

"use strict";

// ── ESTADO GLOBAL ──────────────────────────────────────────────
let currentUser   = null;
let allProdutos   = [];
let filteredProds = [];
let sortKey       = "data";
let selectedNiche = null;
let selectedPlat  = "Todas";
let selectedVol   = 0;
let config        = {};
let custos        = {};
let discoveryData = [];
let radarCfg = {}, filamentosGLM = [], radarItens = null, scoutMod = null, analiseAtual = null;
const scout = async () => scoutMod || (scoutMod = await import("./scout-regras.js"));

// ── AUTH ───────────────────────────────────────────────────────
psAuth.onAuthStateChanged(user => {
  if (user) {
    if (!EMAILS_PERMITIDOS.includes(user.email)) {
      showToast("❌ E-mail não autorizado", "error");
      psAuth.signOut();
      return;
    }
    currentUser = user;
    document.getElementById("login-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    document.getElementById("user-name-display").textContent = user.displayName || user.email;
    const photo = document.getElementById("user-photo-display");
    if (user.photoURL) { photo.src = user.photoURL; photo.style.display = "block"; }
    loadConfig();
    loadProdutos();
    checkApiStatus();
    carregarBaseGLM();
  } else {
    currentUser = null;
    document.getElementById("login-screen").classList.remove("hidden");
    document.getElementById("app-screen").classList.add("hidden");
  }
});

function loginGoogle() {
  const provider = new firebase.auth.GoogleAuthProvider();
  psAuth.signInWithPopup(provider).catch(err => {
    showToast("Erro ao entrar: " + err.message, "error");
  });
}

function logoutUser() {
  psAuth.signOut();
}

// ── TABS ───────────────────────────────────────────────────────
function switchTab(tab) {
  document.querySelectorAll(".tab-content").forEach(t => t.classList.remove("active"));
  document.querySelectorAll(".nav-item, .bnav-item").forEach(b => b.classList.remove("active"));
  document.getElementById("tab-" + tab).classList.add("active");
  document.querySelectorAll(`[data-tab="${tab}"]`).forEach(b => b.classList.add("active"));
  if (tab === "produtos") renderProdutos();
  if (tab === "dashboard") renderDashboard();
  closeSidebar();
}

// ── SIDEBAR MOBILE ─────────────────────────────────────────────
document.getElementById("menu-btn").addEventListener("click", () => {
  document.getElementById("sidebar").classList.toggle("open");
});
function closeSidebar() {
  document.getElementById("sidebar").classList.remove("open");
}

// ── CONFIG ─────────────────────────────────────────────────────
function loadConfig() {
  if (!currentUser) return;
  psDB.collection("users").doc(currentUser.uid).collection("config").doc("settings")
    .get().then(doc => {
      if (doc.exists) {
        const d = doc.data();
        config = d.filtros || {};
        custos = d.custos || {};
        preencherConfig();
      }
    });
}

function preencherConfig() {
  if (config.minVendas !== undefined) document.getElementById("cfg-min-vendas").value = config.minVendas;
  if (config.minScore  !== undefined) document.getElementById("cfg-min-score").value  = config.minScore;
  if (custos.margemMin !== undefined) document.getElementById("cfg-margem-min").value = custos.margemMin;
  // Carregar key salva
  const savedKey = localStorage.getItem("ps_api_key");
  if (savedKey) document.getElementById("cfg-api-key").value = savedKey;
}

function salvarConfig() {
  config.minVendas = parseFloat(document.getElementById("cfg-min-vendas").value) || 0;
  config.minScore  = parseFloat(document.getElementById("cfg-min-score").value)  || 0;
  saveConfigToFirestore();
  showToast("✅ Filtros salvos", "success");
}

function salvarCustos() {
  custos.margemMin = parseFloat(document.getElementById("cfg-margem-min").value) || 40;
  saveConfigToFirestore();
  showToast("✅ Margem mínima salva", "success");
}

function salvarApiKey() {
  const key = document.getElementById("cfg-api-key").value.trim();
  if (!key) { showToast("Cole a chave antes de salvar", "error"); return; }
  localStorage.setItem("ps_api_key", key);
  const el = document.getElementById("cfg-key-status");
  el.textContent = "✅ Chave salva localmente (não enviada ao servidor)";
  el.className = "cfg-status ok";
  el.classList.remove("hidden");
  showToast("✅ Chave API salva", "success");
  checkApiStatus();
}

function saveConfigToFirestore() {
  if (!currentUser) return;
  psDB.collection("users").doc(currentUser.uid).collection("config").doc("settings")
    .set({ filtros: config, custos: custos }, { merge: true });
}

// ── BASE COMPARTILHADA COM O GLM STUDIO ────────────────────────
// Custos e filamentos ficam no banco do estoque (glmDB) e são os mesmos do Radar e da Calculadora.
function carregarBaseGLM() {
  radarCfg = {}; filamentosGLM = []; radarItens = null;
  Promise.all([
    glmDB.collection("radar").doc("custos").get().then(d => { radarCfg = d.data() || {}; }),
    glmDB.collection("filamentos").get().then(s => { filamentosGLM = s.docs.map(d => d.data()); })
  ]).catch(e => console.warn("PrintScout: não li os custos do GLM Studio:", e.message))
    .finally(preencherCustosResumo);
}

async function itensDoRadar() {
  if (radarItens) return radarItens;
  const snap = await glmDB.collection("radar_nichos").get();
  radarItens = [...new Map(snap.docs.flatMap(d => d.data().itens || []).map(i => [i.id, i])).values()];
  return radarItens;
}

async function preencherCustosResumo() {
  const el = document.getElementById("custos-resumo");
  if (!el) return;
  try {
    const S = await scout();
    const { configurar, precoKgDe } = await import("../custos-regras.js");
    const c = configurar(radarCfg), kg = precoKgDe(c, filamentosGLM, "");
    el.innerHTML = `Filamento <strong>R$ ${kg.toFixed(2).replace(".", ",")}/kg</strong> ${c.precoKg > 0 ? "(digitado)" : "(média dos carretéis)"} · energia <strong>R$ ${c.kwh}/kWh</strong> a ${c.potenciaW} W · impressora R$ ${c.maquina} em ${c.vidaH} h · extras por peça R$ ${(c.embalagem + c.mao + c.outros + c.manut).toFixed(2).replace(".", ",")} · perda ${c.perdaPct}%`;
  } catch (e) {
    el.textContent = "Não consegui ler os custos do GLM Studio agora.";
  }
}

// ── API STATUS ─────────────────────────────────────────────────
function checkApiStatus() {
  const dot   = document.getElementById("status-dot");
  const label = document.getElementById("status-label");
  const key   = localStorage.getItem("ps_api_key");
  dot.className = "status-dot checking";
  label.textContent = "Verificando...";
  if (!key) {
    dot.className = "status-dot offline";
    label.textContent = "Sem chave API";
    return;
  }
  dot.className = "status-dot online";
  label.textContent = "API conectada";
}

async function testarChaveGemini() {
  const key = localStorage.getItem("ps_api_key");
  if (!key) { showToast("Salve a chave primeiro", "error"); return; }
  const el = document.getElementById("cfg-key-status");
  const linhas = [];
  const mostrar = (ok) => {
    el.textContent = linhas.join("\n");
    el.style.whiteSpace = "pre-line";
    el.className = "cfg-status " + (ok ? "ok" : "err");
    el.classList.remove("hidden");
  };
  showToast("🔍 Testando chave...");
  linhas.push("⏳ Testando cada modelo no Google (até 12 s cada)...");
  mostrar(true);
  let achou = false, melhor = null;
  try {
    for (const model of await listarModelos(key)) {
      const t0 = Date.now();
      let r;
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`, {
          method: "POST", signal: AbortSignal.timeout(12000), headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: "Responda apenas: OK" }] }], generationConfig: { maxOutputTokens: 256 } })
        });
        const seg = ((Date.now() - t0) / 1000).toFixed(1) + " s";
        if (res.ok) { r = "✅ funciona (" + seg + ")"; achou = true; const ms = Date.now() - t0; if (!melhor || ms < melhor.ms) melhor = { model, ms }; }
        else { const j = await res.json().catch(() => ({})); r = `❌ ${res.status}: ${(j.error?.message || "erro").slice(0, 110)} (${seg})`; }
      } catch (e) {
        r = (e.name === "TimeoutError" ? "⏱ sem resposta em 12 s" : "🚫 não consegui conectar (" + e.message + ")");
      }
      linhas.push(model + " → " + r);
      linhas[0] = achou ? "✅ A chave funciona. Resultado por modelo:" : "⏳ Testando...";
      mostrar(achou);
    }
    linhas[0] = achou ? "✅ A chave funciona. Resultado por modelo:" : "❌ Nenhum modelo respondeu. Resultado por modelo:";
    mostrar(achou);
    if (melhor) { localStorage.setItem("ps_model_ok", melhor.model); linhas.push("→ Vou usar o " + melhor.model + " nas análises."); mostrar(true); }
    if (achou) checkApiStatus();
  } catch (e) {
    linhas.push("❌ Erro: " + e.message);
    mostrar(false);
  }
}

function limparCacheModelos() {
  localStorage.removeItem("ps_model_cache");
  localStorage.removeItem("ps_model_ok");
  showToast("🗑 Cache limpo", "success");
}

// ── GEMINI API ─────────────────────────────────────────────────
const MODELOS_RESERVA = ["gemini-2.5-flash", "gemini-flash-latest"];

// Pergunta ao Google quais modelos Flash estáveis existem hoje (guarda por 24 h); se falhar, usa a lista de reserva
async function listarModelos(key) {
  try {
    const c = JSON.parse(localStorage.getItem("ps_model_cache") || "null");
    if (c && Date.now() - c.em < 864e5 && c.lista?.length) return c.lista;
  } catch { /* cache inválido: ignora */ }
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?pageSize=200&key=${key}`, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error("lista indisponível");
    const data = await res.json();
    const novos = (data.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => m.name.replace(/^models\//, ""))
      .filter(n => /^gemini-\d+(\.\d+)?-flash$/.test(n))          // Flash estável: sem preview, lite, imagem ou áudio
      .sort((a, b) => parseFloat(b.match(/\d+(\.\d+)?/)[0]) - parseFloat(a.match(/\d+(\.\d+)?/)[0]))
      .slice(0, 3);
    const lista = [...new Set([...novos, ...MODELOS_RESERVA])];
    localStorage.setItem("ps_model_cache", JSON.stringify({ em: Date.now(), lista }));
    return lista;
  } catch {
    return MODELOS_RESERVA;
  }
}

async function callGemini(prompt, apiKey, opts = {}) {
  const key = apiKey || localStorage.getItem("ps_api_key");
  if (!key) throw new Error("Chave de API Gemini não configurada. Vá em Configurações.");
  const json = opts.json !== false;

  // O último modelo que respondeu (guardado pelo "Testar chave" ou por uma análise) vai primeiro
  const bom = localStorage.getItem("ps_model_ok");
  const lista = await listarModelos(key);
  const ordem = [...new Set([...(bom ? [bom] : []), ...lista])];

  let lastErr;
  for (const model of ordem) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`,
        {
          method: "POST",
          signal: AbortSignal.timeout(json ? 45000 : 20000),
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            // Modelos novos gastam parte do limite "pensando": 8192 evita o JSON vir cortado
            generationConfig: { temperature: 0.4, maxOutputTokens: 8192, ...(json ? { responseMimeType: "application/json" } : {}) }
          })
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(`${res.status}: ${err.error?.message || "erro"}`);
      }
      const data = await res.json();
      const cand = data.candidates?.[0];
      const texto = (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || "").join("");
      if (!texto && cand?.finishReason === "MAX_TOKENS") throw new Error("A resposta da IA foi cortada. Tente de novo.");
      localStorage.setItem("ps_model_ok", model);
      return texto;
    } catch (e) {
      if (e.name === "TimeoutError" || e.name === "AbortError") e = new Error(`${model}: sem resposta a tempo`);
      else if (e instanceof TypeError) e = new Error("Não consegui falar com o Google (sem internet, bloqueador de anúncios ou firewall?)");
      lastErr = e;
      if (e.message.startsWith("Não consegui falar")) throw e;
      // Sem resposta, modelo que não existe, sem cota ou sobrecarregado: tenta o próximo
      if (/sem resposta a tempo|^(404|429|500|503)\b|not found|quota|overloaded|high demand/i.test(e.message)) {
        if (model === bom) localStorage.removeItem("ps_model_ok");
        continue;
      }
      throw e;
    }
  }
  localStorage.removeItem("ps_model_cache");
  throw lastErr || new Error("Nenhum modelo Gemini disponível");
}

// ── BUSCAR NICHO ───────────────────────────────────────────────
document.getElementById("niche-grid").addEventListener("click", e => {
  const card = e.target.closest(".niche-card");
  if (!card) return;
  document.querySelectorAll(".niche-card").forEach(c => c.classList.remove("selected"));
  card.classList.add("selected");
  selectedNiche = card.dataset.niche;
});

document.getElementById("plat-chips").addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  document.querySelectorAll("#plat-chips .chip").forEach(c => c.classList.remove("active"));
  chip.classList.add("active");
  selectedPlat = chip.dataset.plat;
});

document.getElementById("vol-chips").addEventListener("click", e => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  document.querySelectorAll("#vol-chips .chip").forEach(c => c.classList.remove("active"));
  chip.classList.add("active");
  selectedVol = parseInt(chip.dataset.vol) || 0;
});

async function buscarNicho() {
  if (!selectedNiche) {
    showToast("Selecione um nicho primeiro", "error");
    document.getElementById("niche-grid").style.animation = "shake .4s ease";
    setTimeout(() => document.getElementById("niche-grid").style.animation = "", 500);
    return;
  }

  const foco   = document.getElementById("s-foco").value.trim();
  const btnTxt = document.getElementById("search-btn-text");
  const loader = document.getElementById("search-loader");
  const btn    = document.getElementById("btn-search");

  btnTxt.classList.add("hidden");
  loader.classList.remove("hidden");
  btn.disabled = true;

  const focoExtra  = foco ? `Foco específico dentro do nicho: "${foco}".` : "";
  const ano = new Date().getFullYear();

  const prompt = `Você é um especialista em impressão 3D FDM e em e-commerce brasileiro (${ano}).
Liste 8 IDEIAS de produtos do nicho "${selectedNiche}" que os brasileiros costumam procurar em marketplaces e que dão para imprimir em 3D.
${focoExtra}

IMPORTANTE: não informe vendas, preços nem margens. Você não tem acesso a esses dados; eles são medidos por outra ferramenta (o Radar).
Seu papel é avaliar a viabilidade de imprimir: dificuldade, tempo e filamento estimados, e ajudar com título e palavras-chave.
O "nome" deve ser como o cliente procura (ex.: "Suporte de parede para controle de videogame").

Retorne APENAS um JSON válido, sem markdown, neste formato exato:
{
  "nicho": "${selectedNiche}",
  "produtos": [
    {
      "rank": 1,
      "nome": "Nome do produto",
      "descricao": "Descrição curta de 1 linha",
      "score_printabilidade": 9.0,
      "tempo_impressao_h": 2.5,
      "filamento_g": 45,
      "material": "PLA|PETG|ABS|TPU",
      "titulo_sugerido": "Título de anúncio com até 90 caracteres",
      "keywords": ["keyword1", "keyword2", "keyword3", "keyword4"],
      "pros": ["Pro 1", "Pro 2"],
      "contras": ["Contra 1", "Contra 2"]
    }
  ]
}

score_printabilidade (0 a 10) diz quão fácil é imprimir com boa qualidade para vender (sem suportes difíceis, sem partes finas, sem acabamento complicado).`;

  try {
    const raw  = await callGemini(prompt);
    const json = extractJSON(raw);
    discoveryData = await enriquecerComRadar(json.produtos || []);
    if (selectedVol > 0) {
      // O filtro de vendas só vale para quem tem medida; sem dados no Radar, continua na lista marcado como tal
      discoveryData = discoveryData.filter(p => p.vendas_dia_est === null || p.vendas_dia_est >= selectedVol);
    }
    json.produtos = discoveryData;

    renderDiscovery(json);
    document.getElementById("discovery-section").classList.remove("hidden");
    document.getElementById("discovery-section").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (e) {
    showToast("❌ " + e.message, "error");
    console.error(e);
  } finally {
    btnTxt.classList.remove("hidden");
    loader.classList.add("hidden");
    btn.disabled = false;
  }
}

async function enriquecerComRadar(produtos) {
  const S = await scout();
  let itens = [];
  try { itens = await itensDoRadar(); }
  catch (e) { showToast("Não consegui ler o Radar: os números de mercado ficam sem dados", "error"); console.warn(e); }
  return S.enriquecer(produtos, { itens, custos: radarCfg, filamentos: filamentosGLM });
}

function extractJSON(text) {
  // Tenta extrair JSON de dentro de blocos markdown ou texto puro
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("IA não retornou JSON válido. Tente novamente.");
  try {
    return JSON.parse(match[0]);
  } catch {
    throw new Error("JSON inválido da IA. Tente novamente.");
  }
}

function renderDiscovery(data) {
  const grid  = document.getElementById("discovery-grid");
  const title = document.getElementById("discovery-title");
  title.textContent = `${data.produtos.length} ideias em "${data.nicho}"`;
  const sc  = v => (v === null || v === undefined || isNaN(v)) ? "—" : Number(v).toFixed(1);
  const cor = v => (v === null || v === undefined || isNaN(v)) ? "var(--text3)" : v >= 8 ? "var(--green)" : v >= 6 ? "var(--yellow)" : "var(--red)";
  const radar = '<span class="fonte radar" title="Medido pelo Radar na Shopee">Radar</span>';
  const ia    = '<span class="fonte ia" title="Estimativa da IA, não é dado de mercado">IA</span>';

  grid.innerHTML = data.produtos.map((p, i) => `
    <div class="discovery-card ${p.veredicto}" onclick="abrirAnalise(${i})">
      <div class="dc-header">
        <span class="dc-rank">#${p.rank || i+1}</span>
        <span class="verdict-badge ${p.veredicto}">${verdictEmoji(p.veredicto)} ${p.veredicto}</span>
      </div>
      <div class="dc-nome">${p.nome}</div>
      <div class="dc-desc">${p.descricao || ""}</div>
      <div class="dc-scores">
        <div class="dc-score-item">
          <div class="dc-score-val" style="color:${cor(p.score_mercado)}">${sc(p.score_mercado)}</div>
          <div class="dc-score-lbl">Mercado ${radar}</div>
        </div>
        <div class="dc-score-item">
          <div class="dc-score-val" style="color:${cor(p.score_printabilidade)}">${sc(p.score_printabilidade)}</div>
          <div class="dc-score-lbl">Printab. ${ia}</div>
        </div>
        <div class="dc-score-item">
          <div class="dc-score-val" style="color:${cor(p.score_concorrencia)}">${sc(p.score_concorrencia)}</div>
          <div class="dc-score-lbl">Concorr. ${radar}</div>
        </div>
      </div>
      <div class="dc-stats">
        <span class="dc-stat">📦 ${p.vendas_dia_est === null ? "sem medida" : "~" + fmtNum(Math.round(p.vendas_dia_est)) + "/dia"} ${radar}</span>
        <span class="dc-stat">💰 ${p.preco_medio === null ? "—" : "R$ " + fmtMoney(p.preco_medio)} ${radar}</span>
        <span class="dc-stat">📊 ${p.margem_est === null ? "—" : p.margem_est.toFixed(0) + "% margem"}</span>
        <span class="dc-stat">⏱ ${p.tempo_impressao_h}h ${ia}</span>
        <span class="dc-stat">🧵 ${p.filamento_g}g ${p.material} ${ia}</span>
      </div>
      <div class="dc-motivo">${p.motivo_veredicto}</div>
      <button class="dc-btn-analise" onclick="event.stopPropagation(); abrirAnalise(${i})">
        🔬 Análise Profunda + Salvar
      </button>
    </div>`).join("");
}

// ── ANÁLISE PROFUNDA ───────────────────────────────────────────
async function abrirAnalise(idx) {
  const prod = discoveryData[idx];
  if (!prod) return;

  document.getElementById("analise-modal").classList.remove("hidden");
  document.getElementById("analise-loading").classList.remove("hidden");
  document.getElementById("analise-resultado").classList.add("hidden");

  const S = await scout();
  const custoProd = S.calcularCusto(prod, radarCfg, filamentosGLM);
  const dadosRadar = prod.fonte_mercado === "radar"
    ? `- Dados medidos pelo Radar na Shopee: ${prod.motivo_veredicto} Preço mediano dos parecidos: R$ ${prod.preco_medio.toFixed(2)}.`
    : "- O Radar ainda não tem dados de vendas desse produto.";

  const prompt = `Você é um especialista em impressão 3D FDM para e-commerce brasileiro.
Faça uma análise detalhada do produto: "${prod.nome}" no nicho "${selectedNiche}".

Dados disponíveis:
${dadosRadar}
- Material: ${prod.material}, tempo: ${prod.tempo_impressao_h}h, filamento: ${prod.filamento_g}g (estimativas)
- Custo de produção calculado: R$ ${custoProd.total.toFixed(2)}${custoProd.margem !== null ? `, margem estimada: ${custoProd.margem.toFixed(1)}%` : ""}

REGRAS: não invente números de vendas, preços ou participação de mercado. Fale de demanda e tendências de forma qualitativa e deixe claro o que é suposição.

Retorne APENAS um JSON válido sem markdown:
{
  "analise_mercado": "Parágrafo sobre demanda, sazonalidade e oportunidade (qualitativo, sem números inventados)",
  "analise_producao": "Parágrafo sobre complexidade de impressão, configurações recomendadas e acabamento",
  "estrategia_venda": "Parágrafo sobre como posicionar, precificar e diferenciar o produto",
  "riscos": "Parágrafo sobre principais riscos e como mitigá-los",
  "keywords_seo": ["kw1","kw2","kw3","kw4","kw5","kw6","kw7","kw8"],
  "titulo_sugerido": "Título de anúncio com até 90 caracteres",
  "configuracoes_impressao": {
    "infill": "20%",
    "layer_height": "0.2mm",
    "suporte": "Não|Sim",
    "temperatura": "200°C",
    "velocidade": "60mm/s",
    "acabamento": "Lixamento leve|Pintura|Nenhum"
  },
  "score_final": 8.2,
  "recomendacao_final": "Frase de 1 linha com a recomendação final objetiva"
}`;

  try {
    const raw  = await callGemini(prompt);
    const json = extractJSON(raw);
    renderAnalise(prod, json, custoProd);
  } catch (e) {
    document.getElementById("analise-loading").innerHTML =
      `<p style="color:var(--red)">❌ ${e.message}</p><button class="btn-ghost" style="margin-top:12px" onclick="fecharModal('analise-modal')">Fechar</button>`;
  }
}

function renderAnalise(prod, json, custo) {
  const loading   = document.getElementById("analise-loading");
  const resultado = document.getElementById("analise-resultado");

  const S = scoutMod;
  const scoreGeral = json.score_final || S.mediaScores(prod.score_mercado, prod.score_printabilidade);
  const cfg        = json.configuracoes_impressao || {};
  const margemOk   = custos.margemMin || 40;
  analiseAtual = { prod, json, custo };   // o botão Salvar usa isto (antes o atributo onclick quebrava)

  resultado.innerHTML = `
    <div class="analise-result-header">
      <div>
        <div class="analise-nome">${prod.nome}</div>
        <div style="font-size:13px;color:var(--text2);margin-top:4px">${prod.descricao}</div>
      </div>
      <span class="verdict-badge ${prod.veredicto}">${verdictEmoji(prod.veredicto)} ${prod.veredicto}</span>
    </div>

    <!-- Scores circulares -->
    <div class="scores-row">
      ${scoreCircle(scoreGeral, "Score Geral", "#22d3a5")}
      ${scoreCircle(prod.score_mercado, "Mercado (Radar)", "#38bdf8")}
      ${scoreCircle(prod.score_printabilidade, "Printab. (IA)", "#a78bfa")}
      ${scoreCircle(prod.score_concorrencia, "Concorr. (Radar)", "#f59e0b")}
    </div>

    <!-- Info grid financeiro -->
    <div class="info-grid">
      <div class="info-card info-highlight">
        <div class="info-icon">💰</div>
        <div class="info-label">Preço Venda</div>
        <div class="info-value">${custo.preco === null ? "—" : "R$ " + fmtMoney(custo.preco)}</div>
        <div class="info-sub">${custo.preco === null ? "sem dados no Radar" : "mediana no Radar"}</div>
      </div>
      <div class="info-card">
        <div class="info-icon">🏭</div>
        <div class="info-label">Custo Prod.</div>
        <div class="info-value">R$ ${custo.total.toFixed(2)}</div>
        <div class="info-sub">mesma conta da Calculadora</div>
      </div>
      <div class="info-card info-highlight">
        <div class="info-icon">📊</div>
        <div class="info-label">Margem Real</div>
        <div class="info-value" style="color:${custo.margem === null ? 'var(--text3)' : custo.margem >= margemOk ? 'var(--green)' : custo.margem >= margemOk*0.6 ? 'var(--yellow)' : 'var(--red)'}">${custo.margem === null ? "—" : custo.margem.toFixed(1) + "%"}</div>
        <div class="info-sub">depois das taxas da Shopee</div>
      </div>
      <div class="info-card">
        <div class="info-icon">📦</div>
        <div class="info-label">Vendas/dia</div>
        <div class="info-value">${prod.vendas_dia_est === null ? "—" : "~" + fmtNum(Math.round(prod.vendas_dia_est))}</div>
        <div class="info-sub">${prod.vendas_dia_est === null ? "sem medida no Radar" : "medido no Radar"}</div>
      </div>
    </div>

    <!-- Configuração de impressão -->
    <div class="print-config-box">
      <div class="print-config-title">⚙️ Configurações de Impressão Recomendadas <span class="fonte ia">IA</span></div>
      <div class="print-config-grid">
        ${Object.entries(cfg).map(([k,v]) => `<div class="cfg-chip"><strong>${k.replace(/_/g," ")}:</strong> ${v}</div>`).join("")}
        <div class="cfg-chip"><strong>Material:</strong> ${prod.material}</div>
        <div class="cfg-chip"><strong>Tempo:</strong> ${prod.tempo_impressao_h}h</div>
        <div class="cfg-chip"><strong>Filamento:</strong> ${prod.filamento_g}g</div>
      </div>
    </div>

    <!-- Análise de mercado -->
    <div class="analise-box">
      <div class="analise-title">📈 Análise de Mercado <span class="fonte ia">IA, qualitativa</span></div>
      <p>${json.analise_mercado || "Análise não disponível."}</p>
    </div>

    <!-- Análise de produção -->
    <div class="analise-box">
      <div class="analise-title">🖨️ Análise de Produção <span class="fonte ia">IA</span></div>
      <p>${json.analise_producao || "Análise não disponível."}</p>
    </div>

    <!-- Pros / Contras -->
    <div class="pros-cons-row">
      <div class="pros-box">
        <div class="pros-title">Pontos Fortes</div>
        <ul>${(prod.pros || []).map(p => `<li>${p}</li>`).join("")}</ul>
      </div>
      <div class="cons-box">
        <div class="cons-title">Pontos de Atenção</div>
        <ul>${(prod.contras || []).map(c => `<li>${c}</li>`).join("")}</ul>
      </div>
    </div>

    <!-- Estratégia -->
    <div class="analise-box">
      <div class="analise-title">🚀 Estratégia de Venda</div>
      <p>${json.estrategia_venda || "Análise não disponível."}</p>
    </div>

    <!-- Riscos -->
    <div class="analise-box">
      <div class="analise-title">⚠️ Riscos e Mitigação</div>
      <p>${json.riscos || "Análise não disponível."}</p>
    </div>

    <!-- Keywords -->
    <div class="keywords-box">
      <div class="keywords-title">🔍 Keywords SEO para Anúncios <span class="fonte ia">IA</span></div>
      ${json.titulo_sugerido || prod.titulo_sugerido ? `<div style="font-size:13px;color:var(--text2);margin-bottom:8px">Título sugerido: <strong>${json.titulo_sugerido || prod.titulo_sugerido}</strong></div>` : ""}
      <div class="keywords-list">
        ${(json.keywords_seo || prod.keywords || []).map(k => `<span class="kw-tag">${k}</span>`).join("")}
      </div>
    </div>

    <!-- Recomendação final -->
    <div class="analise-box" style="border:1px solid var(--accent);background:rgba(34,211,165,.05)">
      <div class="analise-title" style="color:var(--accent)">✅ Recomendação Final</div>
      <p style="font-weight:600;color:var(--text)">${json.recomendacao_final || prod.motivo_veredicto}</p>
    </div>

    <!-- Ações -->
    <div class="result-actions">
      <button class="btn-primary" onclick="salvarProduto()">
        💾 Salvar no Banco
      </button>
      <button class="btn-ghost" onclick="fecharModal('analise-modal')">Fechar</button>
    </div>
  `;

  loading.classList.add("hidden");
  resultado.classList.remove("hidden");
}

function scoreCircle(val, label, color) {
  const r    = 34;
  const circ = 2 * Math.PI * r;
  const semDado = val === null || val === undefined || isNaN(val);
  const pct  = semDado ? 0 : Math.max(0, Math.min(10, val)) / 10;
  const dash = circ * pct;
  return `
  <div style="text-align:center">
    <div class="score-circle-wrap">
      <svg class="score-circle" viewBox="0 0 80 80">
        <circle class="track" cx="40" cy="40" r="${r}"/>
        <circle class="fill" cx="40" cy="40" r="${r}" stroke="${color}"
          stroke-dasharray="${dash} ${circ}" />
      </svg>
      <div class="score-inner">
        <div class="score-num">${semDado ? "—" : val.toFixed(1)}</div>
        <div class="score-lbl">${label}</div>
      </div>
    </div>
  </div>`;
}

// ── SALVAR PRODUTO ─────────────────────────────────────────────
function salvarProduto() {
  if (!currentUser) return;
  if (!analiseAtual) { showToast("Abra a análise de um produto antes de salvar", "error"); return; }
  const { prod, json, custo } = analiseAtual;
  const nn = v => (v === undefined || v === null || Number.isNaN(v)) ? null : v;   // o Firestore não aceita undefined
  const doc = {
    nome:           prod.nome,
    descricao:      prod.descricao,
    nicho:          selectedNiche || "",
    plataforma:     prod.plataforma || "Shopee",
    vendas_dia:     nn(prod.vendas_dia_est),
    preco_medio:    nn(prod.preco_medio),
    margem:         nn(custo.margem),
    custo_total:    custo.total,
    score_mercado:  nn(prod.score_mercado),
    score_print:    prod.score_printabilidade,
    score_conc:     nn(prod.score_concorrencia),
    score_geral:    json.score_final || scoutMod.mediaScores(prod.score_mercado, prod.score_printabilidade),
    fonte_mercado:  prod.fonte_mercado || "sem-dados",
    radar_n:        prod.radar_n || 0,
    radar_nota:     nn(prod.radar_nota),
    titulo_sugerido: json.titulo_sugerido || prod.titulo_sugerido || "",
    veredicto:      prod.veredicto,
    material:       prod.material,
    filamento_g:    prod.filamento_g,
    tempo_h:        prod.tempo_impressao_h,
    keywords:       json.keywords_seo || prod.keywords || [],
    pros:           prod.pros || [],
    contras:        prod.contras || [],
    analise_mercado:  json.analise_mercado || "",
    analise_producao: json.analise_producao || "",
    estrategia:       json.estrategia_venda || "",
    riscos:           json.riscos || "",
    cfg_impressao:    json.configuracoes_impressao || {},
    recomendacao:     json.recomendacao_final || "",
    motivo_veredicto: prod.motivo_veredicto || "",
    salvo_em:         firebase.firestore.FieldValue.serverTimestamp(),
    uid:              currentUser.uid
  };

  psDB.collection("users").doc(currentUser.uid).collection("produtos").add(doc)
    .then(() => {
      showToast("✅ Produto salvo com sucesso!", "success");
      fecharModal("analise-modal");
      loadProdutos();
    })
    .catch(e => showToast("❌ " + e.message, "error"));
}

// ── CARREGAR PRODUTOS ──────────────────────────────────────────
function loadProdutos() {
  if (!currentUser) return;
  psDB.collection("users").doc(currentUser.uid).collection("produtos")
    .orderBy("salvo_em", "desc")
    .get()
    .then(snap => {
      allProdutos = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      filteredProds = [...allProdutos];
      renderProdutos();
      renderDashboard();
    })
    .catch(e => console.error("loadProdutos:", e));
}

// ── RENDER PRODUTOS ────────────────────────────────────────────
function renderProdutos() {
  aplicarFiltros();
}

function aplicarFiltros() {
  const veredicto = document.getElementById("filter-veredicto").value;
  const plat      = document.getElementById("filter-plataforma").value;
  const minVendas = parseFloat(document.getElementById("filter-vendas").value) || 0;
  const minScore  = parseFloat(document.getElementById("filter-score").value)  || 0;
  const busca     = document.getElementById("filter-busca").value.toLowerCase();

  filteredProds = allProdutos.filter(p => {
    if (veredicto && p.veredicto !== veredicto) return false;
    if (plat && plat !== "Todas" && p.plataforma !== plat && p.plataforma !== "Todas") return false;
    if (p.vendas_dia < minVendas) return false;
    if ((p.score_geral || 0) < minScore) return false;
    if (busca && !p.nome.toLowerCase().includes(busca)) return false;
    return true;
  });

  sortProdutosArr();
  const grid = document.getElementById("produtos-grid");
  const count = document.getElementById("filter-count");
  count.textContent = `${filteredProds.length} de ${allProdutos.length} produtos`;

  if (!filteredProds.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1"><div class="empty-icon">◎</div><p>Nenhum produto encontrado.</p><button class="btn-ghost" onclick="limparFiltros()">Limpar filtros</button></div>`;
    return;
  }
  grid.innerHTML = filteredProds.map(p => cardProduto(p)).join("");
}

function sortProdutos(key) {
  sortKey = key;
  document.querySelectorAll(".sort-btn").forEach(b => b.classList.remove("active"));
  document.querySelector(`.sort-btn[data-sort="${key}"]`)?.classList.add("active");
  sortProdutosArr();
  const grid = document.getElementById("produtos-grid");
  grid.innerHTML = filteredProds.map(p => cardProduto(p)).join("");
}

function sortProdutosArr() {
  filteredProds.sort((a, b) => {
    if (sortKey === "score")  return (b.score_geral || 0) - (a.score_geral || 0);
    if (sortKey === "vendas") return (b.vendas_dia  || 0) - (a.vendas_dia  || 0);
    if (sortKey === "margem") return (b.margem      || 0) - (a.margem      || 0);
    // data (default)
    const da = a.salvo_em?.toDate?.() || new Date(0);
    const db = b.salvo_em?.toDate?.() || new Date(0);
    return db - da;
  });
}

function limparFiltros() {
  document.getElementById("filter-veredicto").value = "";
  document.getElementById("filter-plataforma").value = "";
  document.getElementById("filter-vendas").value = "";
  document.getElementById("filter-score").value = "";
  document.getElementById("filter-busca").value = "";
  aplicarFiltros();
}

function cardProduto(p) {
  const date = p.salvo_em?.toDate?.()
    ? p.salvo_em.toDate().toLocaleDateString("pt-BR")
    : "—";
  return `
  <div class="produto-card ${p.veredicto || "pendente"}" onclick="abrirDetalhe('${p.id}')">
    <div class="pc-header">
      <div class="pc-nome">${p.nome}</div>
      <span class="pc-badge ${p.veredicto || "pendente"}">${verdictEmoji(p.veredicto)} ${p.veredicto || "Pendente"}</span>
    </div>
    <div class="pc-nicho-tag">${p.nicho || "—"}</div>
    <div class="pc-stats">
      <div class="pc-stat">
        <div class="pc-stat-val">${(p.score_geral||0).toFixed(1)}</div>
        <div class="pc-stat-lbl">Score IA</div>
      </div>
      <div class="pc-stat">
        <div class="pc-stat-val">${p.vendas_dia == null ? "—" : "~" + fmtNum(Math.round(p.vendas_dia))}</div>
        <div class="pc-stat-lbl">Vendas/dia (Radar)</div>
      </div>
      <div class="pc-stat">
        <div class="pc-stat-val" style="color:${p.margem == null ? 'var(--text3)' : p.margem>=50?'var(--green)':p.margem>=30?'var(--yellow)':'var(--red)'}">${p.margem == null ? "—" : p.margem.toFixed(0) + "%"}</div>
        <div class="pc-stat-lbl">Margem</div>
      </div>
    </div>
    <div class="pc-footer">
      <span class="pc-plat">${p.plataforma || "—"}</span>
      <span class="pc-date">${date}</span>
      <div class="pc-actions">
        <button class="pc-btn" title="Excluir" onclick="event.stopPropagation();excluirProduto('${p.id}')">🗑</button>
      </div>
    </div>
  </div>`;
}

// ── DETALHE PRODUTO SALVO ──────────────────────────────────────
function abrirDetalhe(id) {
  const p = allProdutos.find(x => x.id === id);
  if (!p) return;

  const modal = document.getElementById("produto-modal");
  const box   = document.getElementById("modal-content");

  const date = p.salvo_em?.toDate?.()
    ? p.salvo_em.toDate().toLocaleString("pt-BR")
    : "—";

  box.innerHTML = `
    <button class="modal-close" onclick="fecharModal('produto-modal')">✕</button>
    <div class="modal-title">${p.nome}</div>
    <div class="modal-sub">${p.descricao || ""}</div>

    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
      <span class="verdict-badge ${p.veredicto}">${verdictEmoji(p.veredicto)} ${p.veredicto}</span>
      <span class="pc-plat">${p.nicho}</span>
      <span class="pc-plat">${p.plataforma}</span>
      <span class="pc-plat">${p.material} · ${p.filamento_g}g · ${p.tempo_h}h</span>
    </div>

    <div class="modal-section">
      <div class="modal-section-title">Números</div>
      <div class="modal-grid">
        <div class="modal-stat"><div class="modal-stat-val">${(p.score_geral||0).toFixed(1)}</div><div class="modal-stat-lbl">Score Geral</div></div>
        <div class="modal-stat"><div class="modal-stat-val">${p.vendas_dia == null ? "—" : "~" + fmtNum(Math.round(p.vendas_dia))}</div><div class="modal-stat-lbl">Vendas/dia (Radar)</div></div>
        <div class="modal-stat"><div class="modal-stat-val">${p.preco_medio == null ? "—" : "R$ " + fmtMoney(p.preco_medio)}</div><div class="modal-stat-lbl">Preço mediano (Radar)</div></div>
        <div class="modal-stat"><div class="modal-stat-val">${p.margem == null ? "—" : p.margem.toFixed(1) + "%"}</div><div class="modal-stat-lbl">Margem real</div></div>
        <div class="modal-stat"><div class="modal-stat-val">R$ ${(p.custo_total||0).toFixed(2)}</div><div class="modal-stat-lbl">Custo produção</div></div>
        <div class="modal-stat"><div class="modal-stat-val">${(p.score_print||0).toFixed(1)}</div><div class="modal-stat-lbl">Printabilidade (IA)</div></div>
      </div>
    </div>

    ${p.analise_mercado ? `
    <div class="modal-section">
      <div class="modal-section-title">Análise de Mercado</div>
      <p style="font-size:13px;color:var(--text2);line-height:1.7">${p.analise_mercado}</p>
    </div>` : ""}

    ${p.titulo_sugerido ? `
    <div class="modal-section">
      <div class="modal-section-title">Título sugerido <span class="fonte ia">IA</span></div>
      <p style="font-size:13px;color:var(--text2)">${p.titulo_sugerido}</p>
    </div>` : ""}

    ${p.estrategia ? `
    <div class="modal-section">
      <div class="modal-section-title">Estratégia de Venda</div>
      <p style="font-size:13px;color:var(--text2);line-height:1.7">${p.estrategia}</p>
    </div>` : ""}

    ${(p.keywords||[]).length ? `
    <div class="modal-section">
      <div class="modal-section-title">Keywords SEO</div>
      <div class="keywords-list">${p.keywords.map(k=>`<span class="kw-tag">${k}</span>`).join("")}</div>
    </div>` : ""}

    ${p.recomendacao ? `
    <div class="analise-box" style="border:1px solid var(--accent);background:rgba(34,211,165,.05);margin-top:12px">
      <div class="analise-title" style="color:var(--accent)">✅ Recomendação</div>
      <p style="font-weight:600;color:var(--text)">${p.recomendacao}</p>
    </div>` : ""}

    <div style="display:flex;gap:10px;margin-top:20px;flex-wrap:wrap">
      <button class="btn-danger" onclick="excluirProduto('${p.id}');fecharModal('produto-modal')">🗑️ Excluir</button>
      <button class="btn-ghost" onclick="fecharModal('produto-modal')">Fechar</button>
    </div>
    <div style="font-size:11px;color:var(--text3);margin-top:12px">Salvo em: ${date}</div>
  `;
  modal.classList.remove("hidden");
}

function excluirProduto(id) {
  if (!currentUser) return;
  if (!confirm("Excluir este produto do banco?")) return;
  psDB.collection("users").doc(currentUser.uid).collection("produtos").doc(id)
    .delete()
    .then(() => {
      showToast("Produto excluído", "success");
      allProdutos = allProdutos.filter(p => p.id !== id);
      filteredProds = filteredProds.filter(p => p.id !== id);
      renderProdutos();
      renderDashboard();
    })
    .catch(e => showToast("❌ " + e.message, "error"));
}

function limparTodosDados() {
  if (!currentUser) return;
  if (!confirm("⚠️ Isso apagará TODOS os produtos do banco. Confirmar?")) return;
  const batch = psDB.batch();
  allProdutos.forEach(p => {
    batch.delete(psDB.collection("users").doc(currentUser.uid).collection("produtos").doc(p.id));
  });
  batch.commit().then(() => {
    showToast("🗑️ Todos os produtos apagados", "success");
    allProdutos = [];
    filteredProds = [];
    renderProdutos();
    renderDashboard();
  }).catch(e => showToast("❌ " + e.message, "error"));
}

// ── DASHBOARD ─────────────────────────────────────────────────
function renderDashboard() {
  const total     = allProdutos.length;
  const produzir  = allProdutos.filter(p => p.veredicto === "PRODUZIR").length;
  const avaliar   = allProdutos.filter(p => p.veredicto === "AVALIAR").length;
  const evitar    = allProdutos.filter(p => p.veredicto === "EVITAR").length;
  const medidos   = allProdutos.filter(p => p.vendas_dia != null);
  const avgVendas = medidos.length ? (medidos.reduce((s,p) => s+p.vendas_dia, 0)/medidos.length).toFixed(0) : "—";
  const avgScore  = total ? (allProdutos.reduce((s,p) => s+(p.score_geral||0), 0)/total).toFixed(1) : "—";

  document.getElementById("kpi-total").textContent    = total;
  document.getElementById("kpi-produzir").textContent = produzir;
  document.getElementById("kpi-vendas").textContent   = avgVendas;
  document.getElementById("kpi-score").textContent    = avgScore;

  // Verdict bars
  const mx = Math.max(produzir, avaliar, evitar, 1);
  document.getElementById("bar-produzir").style.width = (produzir/mx*100) + "%";
  document.getElementById("bar-avaliar").style.width  = (avaliar /mx*100) + "%";
  document.getElementById("bar-evitar").style.width   = (evitar  /mx*100) + "%";
  document.getElementById("count-produzir").textContent = produzir;
  document.getElementById("count-avaliar").textContent  = avaliar;
  document.getElementById("count-evitar").textContent   = evitar;

  // Top oportunidades
  const top    = [...allProdutos].sort((a,b) => (b.score_geral||0)-(a.score_geral||0)).slice(0,5);
  const topEl  = document.getElementById("top-oportunidades");
  if (!top.length) {
    topEl.innerHTML = `<div class="empty-state"><div class="empty-icon">◎</div><p>Nenhum produto salvo ainda.</p><button class="btn-ghost" onclick="switchTab('buscar')">Buscar primeiro nicho →</button></div>`;
  } else {
    topEl.innerHTML = top.map((p, i) => `
      <div class="top-item" onclick="abrirDetalhe('${p.id}')">
        <div class="top-rank ${i===0?'r1':i===1?'r2':i===2?'r3':''}">${i+1}</div>
        <div class="top-info">
          <div class="top-nome">${p.nome}</div>
          <div class="top-meta">${p.nicho} · ${verdictEmoji(p.veredicto)} ${p.veredicto}</div>
        </div>
        <div class="top-score">${(p.score_geral||0).toFixed(1)}</div>
      </div>`).join("");
  }

  // Recentes
  const rec   = [...allProdutos].slice(0, 5);
  const recEl = document.getElementById("recentes-list");
  if (!rec.length) {
    recEl.innerHTML = `<div class="empty-mini">Nenhum produto ainda</div>`;
  } else {
    recEl.innerHTML = rec.map(p => {
      const d = p.salvo_em?.toDate?.()
        ? p.salvo_em.toDate().toLocaleDateString("pt-BR")
        : "—";
      return `<div class="recente-item" onclick="abrirDetalhe('${p.id}')">
        <span class="recente-nome">${p.nome}</span>
        <span class="recente-data">${d}</span>
      </div>`;
    }).join("");
  }
}

// ── MODAL ──────────────────────────────────────────────────────
function fecharModal(id) {
  document.getElementById(id).classList.add("hidden");
}
// Fechar clicando no overlay
document.querySelectorAll(".modal-overlay").forEach(overlay => {
  overlay.addEventListener("click", e => {
    if (e.target === overlay) overlay.classList.add("hidden");
  });
});

// ── HELPERS ───────────────────────────────────────────────────
function verdictEmoji(v) {
  return v === "PRODUZIR" ? "✅" : v === "AVALIAR" ? "⚠️" : v === "EVITAR" ? "❌" : "⬜";
}
function fmtNum(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  if (!n) return "0";
  return n >= 1000 ? (n/1000).toFixed(1)+"k" : String(n);
}
function fmtMoney(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  if (!n) return "0,00";
  return parseFloat(n).toFixed(2).replace(".", ",");
}

// ── TOAST ─────────────────────────────────────────────────────
function showToast(msg, type = "") {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.className   = "toast " + type + " show";
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3200);
}
