import test from 'node:test';
import assert from 'node:assert/strict';
import { PONTOS, promptEdital, normalizarEdital, pisoDeLance, lucroNoLote, plataformaDe } from '../compras/edital-regras.js';

test('normalizarEdital: sempre a mesma forma, mesmo com resposta incompleta ou lixo', () => {
  const vazio = normalizarEdital(null);
  assert.equal(Object.keys(vazio.pontos).length, PONTOS.length);
  assert.equal(vazio.veredito, 'AVALIAR');
  assert.equal(vazio.lacunas, PONTOS.length);
  const n = normalizarEdital({ veredito: 'propor', exclusivoMEI_ME_EPP: true, valorReferencia: '1500.5',
    pontos: { local: { valor: 'Belo Horizonte', status: 'ok', obs: 'frete por nossa conta' }, prazoEntrega: { status: 'xyz' } }, riscos: ['a', 'b'] });
  assert.equal(n.veredito, 'PROPOR');
  assert.equal(n.exclusivo, true);
  assert.equal(n.valorReferencia, 1500.5);
  assert.equal(n.pontos.local.status, 'ok');
  assert.equal(n.pontos.prazoEntrega.status, 'nao_encontrado');
  assert.equal(n.lacunas, PONTOS.length - 1);
});

test('promptEdital cita os pontos e os itens', () => {
  const p = promptEdital({ objeto: 'Suportes', orgao: 'Prefeitura', municipio: 'X', uf: 'MG', itens: [{ n: 1, desc: 'Suporte', qtd: 5, un: 'UN', vu: 10 }] });
  for (const x of PONTOS) assert.ok(p.includes(`"${x.id}"`), x.id);
  assert.ok(p.includes('item 1: Suporte'));
});

test('pisoDeLance: custo 10, frete 10%, margem 20%, imposto 10%', () => {
  // (10 + 1) * 1,2 / 0,9 = 14,6667
  const r = pisoDeLance({ custo: 10, vu: 20, impostoPct: 10, fretePct: 10, margemPct: 20 });
  assert.equal(r.piso, 14.67);
  assert.equal(r.cabe, true);
  assert.equal(r.folgaPct, 26.7);
  assert.equal(pisoDeLance({ custo: 10, vu: 12, impostoPct: 10, fretePct: 10, margemPct: 20 }).cabe, false);
  assert.equal(pisoDeLance({ custo: 0, vu: 5 }), null);
  assert.equal(pisoDeLance({ custo: 10, impostoPct: 99 }).piso > 0, true); // imposto limitado a 60%
});

test('lucroNoLote: no piso sobra a margem', () => {
  const piso = pisoDeLance({ custo: 10, vu: 20, impostoPct: 10, fretePct: 10, margemPct: 20 }).piso;
  const l = lucroNoLote({ custo: 10, piso, vu: 20, qtd: 100, impostoPct: 10, fretePct: 10 });
  assert.ok(Math.abs(l.noPiso - 100 * 2.2) < 1);   // margem de 20% sobre 11 = 2,20 por peça
  assert.ok(l.noReferencia > l.noPiso);
});

test('plataformaDe', () => {
  assert.equal(plataformaDe('https://www.gov.br/compras/x'), 'Compras.gov.br');
  assert.equal(plataformaDe('https://cnetmobile.estaleiro.serpro.gov.br/comprasnet-web/x'), 'Compras.gov.br');
  assert.equal(plataformaDe('https://bllcompras.com/Process/x'), 'BLL Compras');
  assert.equal(plataformaDe('https://exemplo.prefeitura.gov.br/x'), 'exemplo.prefeitura.gov.br');
  assert.equal(plataformaDe('https://www.bbmnet.com.br/x'), 'BBMNET');
  assert.equal(plataformaDe('https://bnc.org.br/x'), 'BNC');
  assert.equal(plataformaDe('https://www.portaldecompraspublicas.com.br/x'), 'Portal de Compras Públicas');
  assert.equal(plataformaDe('lixo'), '');
});
