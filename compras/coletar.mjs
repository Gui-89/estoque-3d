// Coleta as compras públicas abertas no PNCP e guarda as que parecem imprimíveis em 3D.
// Roda no GitHub Actions (veja .github/workflows/compras.yml) ou à mão: node compras/coletar.mjs
// Só leitura: a API de consulta do PNCP é pública e não pede login.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { itemRelevante, objetoSuspeito, termosDe, resumirCompra, resumirItem, pontuar, encerrada } from './regras.js';

const AQUI = dirname(fileURLToPath(import.meta.url));
const SAIDA = join(AQUI, 'oportunidades.json');
const env = (k, d) => process.env[k] || d;

const CONSULTA = env('PNCP_CONSULTA', 'https://pncp.gov.br/api/consulta');
const PNCP = env('PNCP_API', 'https://pncp.gov.br/api/pncp');
// 8 = Dispensa, 6 = Pregão eletrônico (tabela de domínio "Modalidade da Contratação" do PNCP)
const MODALIDADES = env('MODALIDADES', '8,6').split(',').map(x => Number(x.trim())).filter(Boolean);
const DIAS_A_FRENTE = Number(env('DIAS_A_FRENTE', '45'));
const MAX_PAGINAS = Number(env('MAX_PAGINAS', '300'));
const TAMANHO = Number(env('TAMANHO_PAGINA', '50'));     // o PNCP pede muito tempo com páginas grandes
const TEMPO_MAX = Number(env('TEMPO_MAX_MIN', '16')) * 60000; // para antes do limite do GitHub Actions
const FIM_DO_TEMPO = Date.now() + TEMPO_MAX;
const MAX_BUSCAS_ITENS = Number(env('MAX_BUSCAS_ITENS', '1500'));
const VALOR_MAX = { dispensa: Number(env('VALOR_MAX_DISPENSA', '150000')), outras: Number(env('VALOR_MAX_OUTRAS', '250000')) };
const LIMITE_DISPENSA = Number(env('LIMITE_DISPENSA', '65492.11')); // art. 75, II — confira o decreto do ano
const MAX_OPORTUNIDADES = 1500;

const dorme = ms => new Promise(r => setTimeout(r, ms));
const aaaammdd = d => `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
const erros = [];

async function pegar(url, tentativas = 5) {
  let ultimo;
  for (let i = 1; i <= tentativas; i++) {
    let espera = 1500 * i;
    try {
      const r = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'glm-compras/1.0' }, signal: AbortSignal.timeout(40000) });
      if (r.status === 204) return { status: 204, json: null };
      if (r.ok) return { status: r.status, json: await r.json() };
      ultimo = `HTTP ${r.status}`;
      if (r.status === 429) espera = Math.min(60000, 8000 * i);   // pediram calma: espera mais a cada vez
      else if (r.status >= 400 && r.status < 500) return { status: r.status, json: null, erro: ultimo };
    } catch (e) { ultimo = e.name === 'TimeoutError' ? 'sem resposta em 40 s' : e.message; }
    if (i < tentativas) await dorme(espera);
  }
  return { status: 0, json: null, erro: ultimo };
}

// Todas as compras com propostas abertas de uma modalidade
async function listar(modalidade, dataFinal) {
  const todas = [];
  for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
    if (Date.now() > FIM_DO_TEMPO) { erros.push(`lista ${modalidade}: parei na pág ${pagina} por tempo`); break; }
    const url = `${CONSULTA}/v1/contratacoes/proposta?dataFinal=${dataFinal}&codigoModalidadeContratacao=${modalidade}&pagina=${pagina}&tamanhoPagina=${TAMANHO}`;
    const r = await pegar(url);
    if (r.erro && r.status !== 204) { erros.push(`lista ${modalidade} pág ${pagina}: ${r.erro}`); break; }
    const dados = r.json?.data || [];
    todas.push(...dados);
    if (!dados.length || r.json?.paginasRestantes === 0 || (r.json?.totalPaginas && pagina >= r.json.totalPaginas)) break;
    await dorme(500);
  }
  return todas;
}

async function itensDe(c) {
  const base = `${PNCP}/v1/orgaos/${c.cnpj}/compras/${c.ano}/${c.seq}/itens`;
  let r = await pegar(base, 3);
  if (r.erro && r.status !== 404) r = await pegar(`${base}?pagina=1&tamanhoPagina=100`, 3);
  const lista = Array.isArray(r.json) ? r.json : (r.json?.data || []);
  return lista.map(resumirItem);
}

async function emLotes(lista, paralelo, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: paralelo }, async () => {
    while (i < lista.length) { const k = i++; await fn(lista[k], k); }
  }));
}

async function avisarTelegram(novas) {
  const token = process.env.TELEGRAM_TOKEN, chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat || !novas.length) return;
  const linhas = novas.slice(0, 6).map(o =>
    `• ${o.municipio}/${o.uf} — ${o.objeto.slice(0, 110)}\n  R$ ${o.valor.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · encerra em ${o.dias} dia(s)\n  ${o.linkPncp}`);
  const texto = `🏛 ${novas.length} compra(s) pública(s) nova(s) para imprimir em 3D:\n\n${linhas.join('\n\n')}`;
  const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: texto, disable_web_page_preview: true })
  }).catch(e => ({ ok: false, status: e.message }));
  if (!r.ok) console.log('Telegram não aceitou o aviso:', r.status);
}

async function main() {
  const agora = Date.now();
  const fim = new Date(agora + DIAS_A_FRENTE * 864e5);
  console.log(`Coletando modalidades ${MODALIDADES.join(', ')} com propostas até ${aaaammdd(fim)}…`);

  const brutas = [];
  for (const m of MODALIDADES) {
    const lista = await listar(m, aaaammdd(fim));
    console.log(`  modalidade ${m}: ${lista.length} compra(s) abertas`);
    brutas.push(...lista);
  }
  if (!brutas.length) {
    console.error('Nenhuma compra veio do PNCP. Erros:', erros.slice(0, 5).join(' | ') || '(sem erro: lista vazia)');
    process.exit(1); // não sobrescreve o arquivo bom
  }

  // Resumo, prazo aberto e sem cancelamento; sem repetidas
  const vistas = new Set();
  const compras = [];
  for (const c of brutas) {
    const s = resumirCompra(c, agora);
    if (!s.cnpj || !s.ano || !s.seq || vistas.has(s.id)) continue;
    if (s.dias === null || s.dias < 0 || encerrada(s.situacao)) continue;
    vistas.add(s.id);
    compras.push(s);
  }

  // Quais vale olhar por dentro (os itens)
  const candidatas = compras
    .filter(s => {
      if (objetoSuspeito(s.objeto)) return false;
      const teto = /dispensa/i.test(s.modalidade) ? VALOR_MAX.dispensa : VALOR_MAX.outras;
      return !s.valor || s.valor <= teto;
    })
    .sort((a, b) => (/dispensa/i.test(b.modalidade) - /dispensa/i.test(a.modalidade)) || (a.dias - b.dias))
    .slice(0, MAX_BUSCAS_ITENS);
  console.log(`  ${compras.length} abertas e válidas; ${candidatas.length} para ver os itens`);

  const achadas = [];
  await emLotes(candidatas, 4, async s => {
    if (Date.now() > FIM_DO_TEMPO) return;
    const fortesObjeto = termosDe(`${s.objeto} ${s.info}`).fortes.length;
    const itens = await itensDe(s);
    const relevantes = [];
    for (const it of itens) {
      const rel = itemRelevante(it.desc, { servico: it.servico, vu: it.vu });
      if (rel) relevantes.push({ ...it, termos: rel.termos.slice(0, 4), forte: rel.forte });
    }
    if (!relevantes.length && !fortesObjeto) return;
    const op = { ...s, totalItens: itens.length, itens: relevantes.slice(0, 12), fortes: relevantes.filter(x => x.forte).length + fortesObjeto };
    op.pontos = pontuar(op, { limiteDispensa: LIMITE_DISPENSA });
    achadas.push(op);
  });

  achadas.sort((a, b) => b.pontos - a.pontos || a.dias - b.dias);
  const saida = achadas.slice(0, MAX_OPORTUNIDADES);

  // Novas desde a última coleta (para o aviso)
  let antes = new Set();
  if (existsSync(SAIDA)) { try { antes = new Set(JSON.parse(readFileSync(SAIDA, 'utf8')).oportunidades.map(o => o.id)); } catch { /* arquivo antigo inválido */ } }
  const novas = saida.filter(o => !antes.has(o.id) && o.pontos >= 4 && o.dias >= 1);

  writeFileSync(SAIDA, JSON.stringify({
    geradoEm: new Date().toISOString(),
    fonte: 'PNCP',
    modalidades: MODALIDADES,
    diasAFrente: DIAS_A_FRENTE,
    limiteDispensa: LIMITE_DISPENSA,
    totais: { listadas: brutas.length, abertas: compras.length, examinadas: candidatas.length, oportunidades: saida.length },
    avisos: erros.slice(0, 10),
    oportunidades: saida
  }));
  console.log(`Pronto: ${saida.length} oportunidade(s); ${novas.length} nova(s). ${erros.length ? 'Avisos: ' + erros.length : ''}`);
  await avisarTelegram(novas);
}

main().catch(e => { console.error('Falha na coleta:', e); process.exit(1); });
