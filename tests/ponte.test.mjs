// A cópia das regras na ponte tem de dar o mesmo resultado que a original, e os avisos não podem repetir.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as A from '../analisador/radar-regras.js';
import * as P from '../ponte/regras-radar.js';
import { decidir, iniciarAlertas } from '../ponte/alertas.js';

const dia = (n) => new Date(Date.parse('2026-12-01') + n*864e5).toISOString().slice(0,10);
const serie = (porDia) => { let v = 1000; return porDia.map((x,i) => ({ d:dia(i), v:(v += x) })); };
const casos = [
  { id:'a', nome:'Suporte controle 3D', vendas:300, h:serie(Array(16).fill(4)) },
  { id:'b', nome:'Camiseta algodão', vendas:300, h:serie(Array(16).fill(4)) },
  { id:'c', nome:'Vaso impressão 3d', vendas:500, h:serie([...Array(9).fill(0), ...Array(7).fill(3)]) },
  { id:'d', nome:'Chaveiro', vendas:200, h:serie([...Array(8).fill(6), ...Array(8).fill(2)]) },
  { id:'e', nome:'Sem histórico', vendas:150, h:[] },
  { id:'f', nome:'Curto', vendas:150, h:serie([3,3,3,3]) }
];
test('cópia da ponte = original (ritmo, classificação, tipo, tendência)', () => {
  for(const c of casos){
    assert.deepEqual(P.ritmo(c), A.ritmo(c), c.id);
    for(const cfg of [{}, { min:50, max:400, recentes:false }]) assert.equal(P.classificar(c, cfg), A.classificar(c, cfg), c.id);
    assert.equal(P.tipo3d(c.nome), A.tipo3d(c.nome));
    assert.deepEqual(P.tendencia(c), A.tendencia(c), c.id);
  }
});

const cfg = { min:100, max:150, recentes:true, quedaPct:30 };
const bom = { id:'x1', nome:'Suporte controle parede 3D', preco:40, nota:4.8, loja:'Loja A', link:'https://x/1', vendas:300, h:serie(Array(10).fill(4)) };   // 120/mês, 10 dias
test('decidir: entrou nos critérios, uma vez só', () => {
  const r1 = decidir({ itens:[bom], favoritos:[], avisados:new Map(), cfg });
  assert.equal(r1.length, 1); assert.equal(r1[0].tipo, 'entrou'); assert.match(r1[0].texto, /~120\/mês/);
  const r2 = decidir({ itens:[bom], favoritos:[], avisados:new Map([[r1[0].chave, { em:Date.now() }]]), cfg });
  assert.equal(r2.length, 0);
});
test('decidir: não avisa de produto que não é de impressão 3D nem de quem ainda está medindo', () => {
  assert.equal(decidir({ itens:[{ ...bom, id:'y', nome:'Camiseta algodão' }], favoritos:[], avisados:new Map(), cfg }).length, 0);
  assert.equal(decidir({ itens:[{ ...bom, id:'z', h:serie([4,4,4,4]) }], favoritos:[], avisados:new Map(), cfg }).length, 0);   // 3 a 6 dias: só "quase"
});
test('decidir: favorito esfriando avisa e espera 14 dias para repetir', () => {
  const fav = { id:'f1', nome:'Chaveiro 3D', preco:10, link:'https://x/f', h:serie([...Array(8).fill(6), ...Array(8).fill(2)]) };
  const r = decidir({ itens:[], favoritos:[fav], avisados:new Map(), cfg });
  assert.equal(r.length, 1); assert.equal(r[0].tipo, 'esfriou');
  const agora = Date.now();
  assert.equal(decidir({ itens:[], favoritos:[fav], avisados:new Map([[r[0].chave, { em:agora - 3*864e5 }]]), cfg, agora }).length, 0);
  assert.equal(decidir({ itens:[], favoritos:[fav], avisados:new Map([[r[0].chave, { em:agora - 20*864e5 }]]), cfg, agora }).length, 1);
  const estavel = { ...fav, h:serie(Array(16).fill(4)) };
  assert.equal(decidir({ itens:[], favoritos:[estavel], avisados:new Map(), cfg }).length, 0);
});

// Firestore e Telegram de mentira: confere a 1ª vez (só marca), o aviso novo e a ausência de repetição
function bancoFalso(){
  const dados = { radar_nichos:[], radar_favoritos:[], radar_alertas:new Map() };
  const ouvintes = {};
  const col = nome => ({
    onSnapshot(cb){ ouvintes[nome] = cb; cb({ docs: dados[nome].map((d,i) => ({ id:d.id || String(i), data:() => d })) }); },
    async get(){ return { docs:[...dados.radar_alertas].map(([id, d]) => ({ id, data:() => d })) }; },
    doc:id => ({ async set(v){ dados.radar_alertas.set(id, v); } })
  });
  return { dados, ouvintes, db:{ collection:col } };
}
test('iniciarAlertas: primeira vez só marca; depois avisa só o novo e não repete', async t => {
  const mensagens = [];
  const antes = globalThis.fetch;
  globalThis.fetch = async (url, o) => { mensagens.push(JSON.parse(o.body).text); return { ok:true, status:200 }; };
  const timers = [], setT = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => setT(fn, ms > 1000 ? 5 : ms, ...a);        // não espera os 30 s de verdade
  t.after(() => { globalThis.fetch = antes; globalThis.setTimeout = setT; });
  const { dados, ouvintes, db } = bancoFalso();
  dados.radar_nichos.push({ id:'n', itens:[bom] });
  iniciarAlertas({ db, config:{ telegram:{ token:'t', chatId:'1' } }, log:() => {} });
  await new Promise(r => setT(r, 120));
  assert.equal(mensagens.length, 1); assert.match(mensagens[0], /Avisos do Radar ligados/);
  assert.ok(dados.radar_alertas.has('_inicio')); assert.ok(dados.radar_alertas.get('entrou_x1').silencioso);
  // chega um anúncio novo no critério
  const novo = { ...bom, id:'x2', nome:'Porta controle 3D', link:'https://x/2' };
  dados.radar_nichos[0] = { id:'n', itens:[bom, novo] };
  ouvintes.radar_nichos({ docs: dados.radar_nichos.map(d => ({ id:d.id, data:() => d })) });
  await new Promise(r => setT(r, 120));
  assert.equal(mensagens.length, 2); assert.match(mensagens[1], /Porta controle 3D/);
  // mesma coleta de novo: não repete
  ouvintes.radar_nichos({ docs: dados.radar_nichos.map(d => ({ id:d.id, data:() => d })) });
  await new Promise(r => setT(r, 120));
  assert.equal(mensagens.length, 2);
});
test('iniciarAlertas: sem telegram no config fica desligado', () => {
  const log = []; iniciarAlertas({ db:{}, config:{}, log:(...a) => log.push(a.join(' ')) });
  assert.match(log[0], /desligados/);
});
