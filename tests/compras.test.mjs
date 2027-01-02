import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync, spawn } from 'node:child_process';
import { mkdtempSync, copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sem, itemRelevante, cabecaDe, objetoSuspeito, normalizarData, diasRestantes, resumirCompra, resumirItem, pontuar, encerrada, soHttps, linkPncp } from '../compras/regras.js';

test('sem tira acento e caixa', () => assert.equal(sem('Troféu Ágil'), 'trofeu agil'));

test('itemRelevante: acha coisa imprimível e descarta ruído', () => {
  assert.ok(itemRelevante('Suporte de parede para TV, em plástico'));
  assert.ok(itemRelevante('TROFÉU em acrílico 25 cm'));
  assert.ok(itemRelevante('Placa de sinalização tátil em braille')?.forte);
  assert.equal(itemRelevante('Suporte técnico de software mensal'), null);
  assert.equal(itemRelevante('Dipirona 500 mg comprimido'), null);
  assert.equal(itemRelevante('Insuportável nome qualquer'), null);   // "suporte" no meio da palavra não vale
  assert.ok(itemRelevante('Serviço de impressão 3D de protótipos')?.forte); // termo forte vence o ruído
});

test('itemRelevante: o que apareceu de lixo na primeira coleta real agora cai fora', () => {
  assert.equal(itemRelevante('Adaptador quantidade pólos: 2 p + t, tensão nominal: 250, conexão: plug'), null);
  assert.equal(itemRelevante('Solução Tampão leitura: ph 7,0, aplicação: calibragem de peagâmetro'), null);
  assert.equal(itemRelevante('Sonda Trato Digestivo aplicação: nasoenteral, material: poliuretano, suporte: sim'), null); // "suporte" só nos atributos
  assert.equal(itemRelevante('ABERTURA DE PORTA COM FECHADURA COMUM COM CONFECCAO DE 2 COPIAS DE CHAVES'), null);
  assert.equal(itemRelevante('Suporte para tv', { servico: true }), null);              // serviço não é peça
  assert.equal(itemRelevante('Suporte articulado industrial', { vu: 4800 }), null);      // caro demais para imprimir
  assert.ok(itemRelevante('Suporte de parede para controle, em PLA', { vu: 35 }));
  assert.ok(itemRelevante('Troféu quantidade: 1, material: acrílico', { vu: 80 }));
  assert.equal(cabecaDe('Adaptador quantidade pólos: 2 p + t'), 'Adaptador quantidade');
});

test('objetoSuspeito: obra e remédio sim, impressão 3D nunca', () => {
  assert.equal(objetoSuspeito('Contratação de empresa para obra de pavimentação'), true);
  assert.equal(objetoSuspeito('Aquisição de material de consumo diverso'), false);
  assert.equal(objetoSuspeito('Serviço de engenharia com impressão 3D de maquete'), false);
});

test('datas: horário de Brasília sem fuso vira o mesmo instante em qualquer lugar', () => {
  assert.equal(normalizarData('2026-12-31T10:00:00'), '2026-12-31T13:00:00.000Z');
  assert.equal(normalizarData('2026-12-31'), '2027-01-01T02:59:59.000Z');
  assert.equal(normalizarData('2026-12-31T10:00:00Z'), '2026-12-31T10:00:00.000Z');
  assert.equal(normalizarData(''), null);
  const agora = Date.parse('2026-12-30T13:00:00Z');
  assert.equal(diasRestantes('2026-12-31T13:00:00.000Z', agora), 1);
  assert.equal(diasRestantes('2026-12-29T13:00:00.000Z', agora), -1);
});

const COMPRA = {
  numeroControlePNCP: '12345678000190-1-000042/2027', anoCompra: 2027, sequencialCompra: 42,
  orgaoEntidade: { cnpj: '12345678000190', razaoSocial: 'MUNICIPIO X' },
  unidadeOrgao: { nomeUnidade: 'Secretaria', ufSigla: 'MG', municipioNome: 'Belo' },
  modalidadeId: 8, modalidadeNome: 'Dispensa', situacaoCompraNome: 'Divulgada no PNCP',
  objetoCompra: 'Aquisição de suportes e placas', valorTotalEstimado: 12000,
  dataAberturaProposta: '2027-01-02T08:00:00', dataEncerramentoProposta: '2027-01-05T17:00:00',
  amparoLegal: { nome: 'Lei 14.133, Art. 75, II' }, linkSistemaOrigem: 'https://exemplo.gov.br/x'
};

test('resumirCompra monta id, links e prazo', () => {
  const r = resumirCompra(COMPRA, Date.parse('2027-01-01T12:00:00Z'));
  assert.equal(r.id, '12345678000190-2027-42');
  assert.equal(r.linkPncp, linkPncp('12345678000190', 2027, 42));
  assert.equal(r.linkOrigem, 'https://exemplo.gov.br/x');
  assert.equal(r.dias, 5);
  assert.equal(soHttps('javascript:alert(1)'), '');
  assert.equal(resumirCompra({ ...COMPRA, linkSistemaOrigem: 'http://x' }).linkOrigem, '');
});

test('encerrada reconhece cancelamentos', () => {
  assert.equal(encerrada('Revogada'), true);
  assert.equal(encerrada('Divulgada no PNCP'), false);
});

test('pontuar: mais itens imprimíveis e prazo folgado pontuam mais', () => {
  const base = { modalidade: 'Dispensa', valor: 10000, dias: 3, fortes: 0, itens: [1] };
  assert.ok(pontuar({ ...base, itens: [1, 2, 3] }) > pontuar(base));
  assert.ok(pontuar({ ...base, fortes: 1 }) > pontuar(base));
  assert.ok(pontuar({ ...base, dias: 1 }) < pontuar(base));
});

// Coletor de ponta a ponta contra um PNCP de mentira
test('coletar.mjs: lista, busca itens, filtra e grava', async () => {
  const servidor = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    res.setHeader('content-type', 'application/json');
    if (u.pathname.endsWith('/v1/contratacoes/proposta')) {
      const mod = Number(u.searchParams.get('codigoModalidadeContratacao'));
      if (mod !== 8) { res.statusCode = 204; return res.end(); }
      const amanha = new Date(Date.now() + 4 * 864e5).toISOString().slice(0, 19);
      const compras = [
        { ...COMPRA, dataEncerramentoProposta: amanha },
        { ...COMPRA, sequencialCompra: 43, numeroControlePNCP: 'x', objetoCompra: 'Obra de pavimentação', dataEncerramentoProposta: amanha },
        { ...COMPRA, sequencialCompra: 44, objetoCompra: 'Material de consumo', dataEncerramentoProposta: amanha },
        { ...COMPRA, sequencialCompra: 45, situacaoCompraNome: 'Revogada', dataEncerramentoProposta: amanha }
      ];
      return res.end(JSON.stringify({ data: compras, totalRegistros: 4, totalPaginas: 1, numeroPagina: 1, paginasRestantes: 0 }));
    }
    const m = u.pathname.match(/compras\/(\d+)\/(\d+)\/itens/);
    if (m) {
      const itens = m[2] === '44'
        ? [{ numeroItem: 1, descricao: 'Caneta azul', quantidade: 10 }, { numeroItem: 2, descricao: 'Chaveiro personalizado', quantidade: 200, valorUnitarioEstimado: 4.5, valorTotal: 900, unidadeMedida: 'UN' }]
        : [{ numeroItem: 1, descricao: 'Suporte de parede em PLA', quantidade: 20, valorUnitarioEstimado: 30, valorTotal: 600, materialOuServicoNome: 'Material' }];
      return res.end(JSON.stringify(itens));
    }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => servidor.listen(0, r));
  const porta = servidor.address().port;
  const pasta = mkdtempSync(join(tmpdir(), 'compras-'));
  mkdirSync(join(pasta, 'compras'));
  for (const f of ['coletar.mjs', 'regras.js']) copyFileSync(new URL(`../compras/${f}`, import.meta.url), join(pasta, 'compras', f));
  const filho = spawn(process.execPath, [join(pasta, 'compras', 'coletar.mjs')], {
    env: { ...process.env, PNCP_CONSULTA: `http://127.0.0.1:${porta}`, PNCP_API: `http://127.0.0.1:${porta}` }
  });
  let log = ''; filho.stdout.on('data', d => log += d); filho.stderr.on('data', d => log += d);
  const codigo = await new Promise(r => filho.on('close', r));
  servidor.close();
  assert.equal(codigo, 0, log);
  const saida = JSON.parse(readFileSync(join(pasta, 'compras', 'oportunidades.json'), 'utf8'));
  const ids = saida.oportunidades.map(o => o.id).sort();
  assert.deepEqual(ids, ['12345678000190-2027-42', '12345678000190-2027-44']); // sem a obra e sem a revogada
  const chav = saida.oportunidades.find(o => o.seq === 44);
  assert.equal(chav.itens.length, 1);
  assert.equal(chav.itens[0].desc, 'Chaveiro personalizado');
  assert.equal(chav.totalItens, 2);
});

test('coletar.mjs: sem resposta do PNCP sai com erro e não cria arquivo', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'compras-'));
  mkdirSync(join(pasta, 'compras'));
  for (const f of ['coletar.mjs', 'regras.js']) copyFileSync(new URL(`../compras/${f}`, import.meta.url), join(pasta, 'compras', f));
  const r = spawnSync(process.execPath, [join(pasta, 'compras', 'coletar.mjs')], {
    env: { ...process.env, PNCP_CONSULTA: 'http://127.0.0.1:1', PNCP_API: 'http://127.0.0.1:1' }, encoding: 'utf8', timeout: 60000
  });
  assert.equal(r.status, 1);
  assert.throws(() => readFileSync(join(pasta, 'compras', 'oportunidades.json')));
});
