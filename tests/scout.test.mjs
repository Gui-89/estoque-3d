import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularCusto, veredictoDe, enriquecer, mediaScores } from '../analisador/scout-regras.js';
import { custoPeca, configurar } from '../custos-regras.js';

const dia = n => new Date(Date.parse('2026-12-01') + n*864e5).toISOString().slice(0,10);
const serie = por => { let v = 1000; return por.map((x,i) => ({ d:dia(i), v:(v += x) })); };
const itens = [
  { id:'1', nome:'Suporte Controle Video Game Parede Impressão 3D', preco:40, vendas:900, nota:4.9, loja:'A', h:serie(Array(10).fill(4)) },
  { id:'2', nome:'Suporte Parede Controle Video Game PS5', preco:30, vendas:400, nota:4.4, loja:'B', h:serie(Array(10).fill(2)) },
  { id:'3', nome:'Camiseta Video Game algodão', preco:60, vendas:900, nota:4.0, loja:'C', h:serie(Array(10).fill(9)) }
];
const ideia = { nome:'Suporte de parede para controle de video game', score_printabilidade:'9', tempo_impressao_h:'2', filamento_g:50, material:'PLA' };

test('mesmo custo que o Radar e a Calculadora', () => {
  const salvos = { precoKg:100, potenciaW:200 };
  const a = calcularCusto({ filamento_g:50, tempo_impressao_h:2, material:'PLA', preco_medio:40 }, salvos, []);
  const b = custoPeca({ gramas:50, horas:2 }, configurar(salvos), []);
  assert.equal(a.total, b.total);
  assert.ok(a.margem !== null && a.lucro < 40);
});
test('sem preço de mercado não inventa preço nem margem', () => {
  const a = calcularCusto({ filamento_g:50, tempo_impressao_h:2, material:'PLA' }, {}, []);
  assert.equal(a.preco, null); assert.equal(a.margem, null); assert.ok(a.total > 0);
});
test('com dados do Radar: números reais e veredicto pela nota', () => {
  const [p] = enriquecer([ideia], { itens, custos:{ precoKg:100 }, filamentos:[] });
  assert.equal(p.fonte_mercado, 'radar'); assert.equal(p.radar_n, 2);
  assert.ok(Math.abs(p.vendas_dia_est*30 - (4+2)*30) < 1);          // 4/dia + 2/dia = 180 por mês
  assert.equal(p.preco_medio, 35);                                    // mediana de 30 e 40
  assert.ok(p.margem_est !== null && p.score_mercado >= 0 && p.score_mercado <= 10);
  assert.equal(p.score_printabilidade, 9);                            // texto virou número
  assert.ok(['PRODUZIR','AVALIAR','EVITAR'].includes(p.veredicto));
  assert.match(p.motivo_veredicto, /Radar/);
});
test('sem dados no Radar: nada de números inventados', () => {
  const [p] = enriquecer([{ ...ideia, nome:'Porta escova de dente giratório' }], { itens });
  assert.equal(p.fonte_mercado, 'sem-dados');
  for(const k of ['vendas_dia_est','preco_medio','margem_est','score_mercado','score_concorrencia','radar_nota']) assert.equal(p[k], null, k);
  assert.equal(p.veredicto, 'AVALIAR');
});
test('peça difícil de imprimir vira EVITAR mesmo vendendo bem', () => {
  const [p] = enriquecer([{ ...ideia, score_printabilidade:3 }], { itens });
  assert.equal(p.veredicto, 'EVITAR');
});
test('veredicto: ritmo ainda sem medida não vira PRODUZIR', () => {
  assert.equal(veredictoDe({ notaTotal:90, printab:9, medido:false }).veredicto, 'AVALIAR');
  assert.equal(veredictoDe({ notaTotal:90, printab:9, medido:true }).veredicto, 'PRODUZIR');
  assert.equal(veredictoDe({ notaTotal:50, printab:9, medido:true }).veredicto, 'AVALIAR');
  assert.equal(veredictoDe({ notaTotal:20, printab:9, medido:true }).veredicto, 'EVITAR');
});
test('média ignora o que não tem dado', () => {
  assert.equal(mediaScores(null, 8), 8); assert.equal(mediaScores(6, 8), 7); assert.equal(mediaScores(null, undefined), 0);
});
