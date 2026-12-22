// Arquivos fatiados (.gcode.3mf): listar, conferir e enviar para a impressora
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { Client } from 'basic-ftp';

const cache = new Map();

export function inspecionar(caminho){
  const zip = unzipSync(readFileSync(caminho), { filter: f => /^Metadata\/(plate_\d+\.gcode|slice_info\.config|project_settings\.config)$/.test(f.name) });
  const placas = Object.keys(zip).map(n => n.match(/plate_(\d+)\.gcode$/)?.[1]).filter(Boolean).map(Number).sort((a,b) => a-b);
  let modelo = '';
  try{ modelo = String(JSON.parse(strFromU8(zip['Metadata/project_settings.config'])).printer_model || '').replace('Bambu Lab ',''); }catch{ /* sem essa informação */ }
  const info = zip['Metadata/slice_info.config'] ? strFromU8(zip['Metadata/slice_info.config']) : '';
  const blocos = info.match(/<plate>[\s\S]*?<\/plate>/g) || [];
  return placas.map(placa => {
    const bloco = blocos.find(b => new RegExp(`key="index" value="${placa}"`).test(b)) || '';
    const filamentos = (bloco.match(/<filament [^>]*>/g) || []).map(f => {
      const a = nome => f.match(new RegExp(`\\b${nome}="([^"]*)"`))?.[1] || '';
      return { id:Number(a('id')), tipo:a('type'), cor:a('color').slice(0,7) };
    });
    return { placa, modelo, filamentos };
  });
}

export function listarArquivos(pasta){
  return readdirSync(pasta).filter(n => n.toLowerCase().endsWith('.gcode.3mf')).sort().slice(0,100).flatMap(nome => {
    try{
      const caminho = join(pasta, nome), { mtimeMs, size } = statSync(caminho), chave = `${nome}|${mtimeMs}|${size}`;
      if(!cache.has(chave)) cache.set(chave, inspecionar(caminho));
      return cache.get(chave).map(p => ({ nome, ...p }));
    }catch{ return []; } // arquivo ainda sendo salvo ou corrompido
  });
}

// Envia por FTPS e devolve o comando MQTT que inicia a impressão
export async function enviarEImprimir(pasta, cfg, { arquivo, placa, ams }){
  if(!readdirSync(pasta).includes(arquivo)) throw new Error('arquivo não encontrado na pasta');
  const caminho = join(pasta, arquivo);
  const dados = inspecionar(caminho).find(p => p.placa === placa);
  if(!dados) throw new Error('mesa não encontrada no arquivo');
  const meu = String(cfg.modelo || 'A1').toLowerCase();
  if(dados.modelo && dados.modelo.toLowerCase() !== meu) throw new Error(`arquivo fatiado para ${dados.modelo}, impressora é ${cfg.modelo || 'A1'}`);
  if(ams && !(Array.isArray(ams) && ams.every(n => Number.isInteger(n) && n >= -1 && n <= 15))) throw new Error('mapeamento de filamento inválido');

  const remoto = arquivo.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w.-]+/g,'_');
  const ftp = new Client(60000);
  try{
    await ftp.access({ host:cfg.ip, port:990, user:'bblp', password:String(cfg.codigo), secure:'implicit', secureOptions:{ rejectUnauthorized:false } });
    await ftp.uploadFrom(caminho, remoto);
  }finally{ ftp.close(); }

  return { print:{
    sequence_id:'0', command:'project_file', param:`Metadata/plate_${placa}.gcode`,
    url:(cfg.urlBase || 'ftp:///') + remoto, subtask_name:remoto.replace(/\.gcode\.3mf$/i,''),
    project_id:'0', profile_id:'0', task_id:'0', subtask_id:'0',
    bed_type:'auto', bed_leveling:true, flow_cali:false, vibration_cali:true, layer_inspect:false, timelapse:false,
    use_ams:!!ams, ...(ams ? { ams_mapping:ams } : {})
  } };
}
