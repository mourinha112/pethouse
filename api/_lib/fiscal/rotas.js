// Rotas /api/fiscal/* - emissao, eventos e configuracao fiscal.
// Todas exigem usuario logado (token do PDV).

import { UF_CODIGO, dataHoraSefaz, so, txt, pegar, bloco, ErroFiscal } from './util.js';
import { cifrar, decifrar, abrirPfx, certificadoDaConfig } from './certificado.js';
import { assinarXml } from './assinatura.js';
import { chamar, svcDaUF } from './sefaz.js';
import { montarNota, colocarQrCode, NS, TPAG } from './nota.js';

const CAMPOS_CONFIG = [
  'ativo', 'ambiente', 'documento_padrao', 'crt', 'regime_normal_tipo',
  'cnpj', 'ie', 'im', 'cnae', 'razao_social', 'nome_fantasia',
  'logradouro', 'numero', 'complemento', 'bairro', 'cod_municipio', 'municipio', 'uf', 'cep', 'telefone', 'email',
  'csc_id_producao', 'csc_id_homologacao',
  'nfce_serie', 'nfce_ultimo_producao', 'nfce_ultimo_homologacao',
  'nfe_serie', 'nfe_ultimo_producao', 'nfe_ultimo_homologacao',
  'resp_cnpj', 'resp_contato', 'resp_email', 'resp_fone', 'resp_id_csrt',
  'cfop_padrao', 'csosn_padrao', 'cst_icms_padrao', 'aliq_icms_padrao',
  'cst_pis_padrao', 'aliq_pis_padrao', 'cst_cofins_padrao', 'aliq_cofins_padrao',
  'aliq_credito_sn', 'aliq_ibpt_padrao', 'pis_exclui_icms',
  'tpag_cartao', 'tpag_pix', 'contingencia_automatica', 'info_complementar',
];
const CAMPOS_TRIB = [
  'ncm', 'cest', 'cbenef', 'cfop_interno', 'cfop_interestadual', 'origem', 'csosn', 'cst_icms',
  'aliq_icms', 'reducao_bc', 'cst_pis', 'aliq_pis', 'cst_cofins', 'aliq_cofins', 'aliq_ibpt',
];
const NUMERICOS = new Set(['origem', 'aliq_icms', 'reducao_bc', 'aliq_pis', 'aliq_cofins', 'aliq_ibpt',
  'aliq_icms_padrao', 'aliq_pis_padrao', 'aliq_cofins_padrao', 'aliq_credito_sn', 'aliq_ibpt_padrao',
  'ambiente', 'crt', 'nfce_serie', 'nfce_ultimo_producao', 'nfce_ultimo_homologacao', 'nfe_serie',
  'nfe_ultimo_producao', 'nfe_ultimo_homologacao']);

const XCOND_USO = 'A Carta de Correcao e disciplinada pelo paragrafo 1o-A do art. 7o do Convenio S/N, de 15 de dezembro de 1970 e pode ser utilizada para regularizacao de erro ocorrido na emissao de documento fiscal, desde que o erro nao esteja relacionado com: I - as variaveis que determinam o valor do imposto tais como: base de calculo, aliquota, diferenca de preco, quantidade, valor da operacao ou da prestacao; II - a correcao de dados cadastrais que implique mudanca do remetente ou do destinatario; III - a data de emissao ou de saida.';

const espera = (ms) => new Promise(r => setTimeout(r, ms));
const corpo = (req) => (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}));
// Dia do filtro no horario de Brasilia (venda das 21h nao pode cair no dia seguinte).
const diaIni = (d) => new Date(`${d}T00:00:00-03:00`).toISOString();
const diaFim = (d) => new Date(`${d}T23:59:59.999-03:00`).toISOString();
const query = (rawUrl) => { try { return Object.fromEntries(new URLSearchParams((rawUrl || '').split('?')[1] || '')); } catch (_) { return {}; } };

function limparValor(campo, v) {
  if (v === '' || v === undefined) return null;
  if (NUMERICOS.has(campo)) { const n = Number(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; }
  if (typeof v === 'boolean') return v;
  return String(v).trim();
}

async function autenticado(req, supabase) {
  const bruto = (req.headers?.authorization || '').replace(/^Bearer\s+/i, '');
  let partes = [];
  try { partes = Buffer.from(bruto, 'base64').toString('utf8').split(':'); } catch (_) { partes = []; }
  const [id, , impressao] = partes;
  if (!id || !impressao) return null;
  const { data } = await supabase.from('users').select('id, nome, role, senha_hash').eq('id', id).maybeSingle();
  if (!data || String(data.senha_hash).slice(0, 12) !== impressao) return null;
  return data;
}

async function lerConfig(supabase) {
  const { data, error } = await supabase.from('fiscal_config').select('*').eq('id', 1).maybeSingle();
  if (error) {
    if (/fiscal_config|does not exist|schema cache/i.test(error.message)) throw new ErroFiscal('Modulo fiscal nao instalado: rode supabase/migrations/006_fiscal.sql no Supabase', { naoInstalado: true });
    throw error;
  }
  return data || {};
}

function configPublica(cfg) {
  const out = {};
  for (const [k, v] of Object.entries(cfg)) if (!k.endsWith('_enc')) out[k] = v;
  out.tem_certificado = !!cfg.cert_pfx_enc;
  out.tem_csc_producao = !!cfg.csc_producao_enc;
  out.tem_csc_homologacao = !!cfg.csc_homologacao_enc;
  out.tem_csrt = !!cfg.resp_csrt_enc;
  out.cofre_ok = !!(process.env.FISCAL_CHAVE && process.env.FISCAL_CHAVE.length >= 16);
  return out;
}

function validarEmitente(cfg) {
  const falta = [];
  if (so(cfg.cnpj).length !== 14) falta.push('CNPJ');
  if (!cfg.razao_social) falta.push('razao social');
  if (!cfg.logradouro) falta.push('endereco');
  if (!cfg.bairro) falta.push('bairro');
  if (so(cfg.cod_municipio).length !== 7) falta.push('codigo IBGE do municipio');
  if (!cfg.municipio) falta.push('municipio');
  if (!UF_CODIGO[cfg.uf]) falta.push('UF');
  if (falta.length) throw new ErroFiscal(`Configuracao fiscal incompleta: falta ${falta.join(', ')}`);
}

function cfgComSegredos(cfg) {
  return { ...cfg, _csrt: cfg.resp_csrt_enc ? decifrar(cfg.resp_csrt_enc) : null };
}

// ------------------------------------------------------------------ SEFAZ

async function enviarLote({ cfg, modelo, ambiente, xmlNFe, cert, tpEmis }) {
  const idLote = String(Date.now()).slice(-15);
  const envio = `<enviNFe xmlns="${NS}" versao="4.00"><idLote>${idLote}</idLote><indSinc>1</indSinc>${xmlNFe}</enviNFe>`;
  const svcTp = [6, 7].includes(tpEmis) ? tpEmis : 1;
  const ret = await chamar({ modelo, uf: cfg.uf, ambiente, nome: 'NfeAutorizacao', xml: envio, cert, tpEmis: svcTp });
  const cStatLote = Number(pegar(ret, 'cStat'));
  if (cStatLote === 104) {
    const prot = bloco(ret, 'protNFe');
    return { prot, cStat: Number(pegar(prot, 'cStat')), motivo: pegar(prot, 'xMotivo'), protocolo: pegar(prot, 'nProt'), dhRecbto: pegar(prot, 'dhRecbto') };
  }
  if (cStatLote === 103) {
    const nRec = pegar(ret, 'nRec');
    for (let i = 0; i < 4; i++) {
      await espera(i === 0 ? 1500 : 2500);
      const cons = `<consReciNFe xmlns="${NS}" versao="4.00"><tpAmb>${ambiente}</tpAmb><nRec>${nRec}</nRec></consReciNFe>`;
      const r = await chamar({ modelo, uf: cfg.uf, ambiente, nome: 'NfeRetAutorizacao', xml: cons, cert, tpEmis: svcTp });
      const c = Number(pegar(r, 'cStat'));
      if (c === 105) continue; // em processamento
      if (c === 104) {
        const prot = bloco(r, 'protNFe');
        return { prot, cStat: Number(pegar(prot, 'cStat')), motivo: pegar(prot, 'xMotivo'), protocolo: pegar(prot, 'nProt'), dhRecbto: pegar(prot, 'dhRecbto'), recibo: nRec };
      }
      return { cStat: c, motivo: pegar(r, 'xMotivo'), recibo: nRec };
    }
    return { cStat: 105, motivo: 'Lote ainda em processamento na SEFAZ. Use "Consultar" daqui a pouco.', recibo: nRec, pendente: true };
  }
  return { cStat: cStatLote, motivo: pegar(ret, 'xMotivo') };
}

async function consultarChave({ cfg, modelo, ambiente, chave, cert }) {
  const xml = `<consSitNFe xmlns="${NS}" versao="4.00"><tpAmb>${ambiente}</tpAmb><xServ>CONSULTAR</xServ><chNFe>${chave}</chNFe></consSitNFe>`;
  const r = await chamar({ modelo, uf: cfg.uf, ambiente, nome: 'NfeConsultaProtocolo', xml, cert });
  const prot = bloco(r, 'protNFe');
  return {
    cStat: Number(pegar(r, 'cStat')), motivo: pegar(r, 'xMotivo'), prot,
    protocolo: prot ? pegar(prot, 'nProt') : null, dhRecbto: prot ? pegar(prot, 'dhRecbto') : null,
    cStatProt: prot ? Number(pegar(prot, 'cStat')) : null,
  };
}

function nfeProc(xmlNFe, prot) {
  return `<?xml version="1.0" encoding="UTF-8"?><nfeProc xmlns="${NS}" versao="4.00">${xmlNFe.replace(/^<\?xml[^>]*\?>/, '')}${prot}</nfeProc>`;
}

function statusPorCodigo(c) {
  if (c === 100 || c === 150) return 'autorizada';
  if ([110, 301, 302, 303].includes(c)) return 'denegada';
  return 'rejeitada';
}

// ------------------------------------------------------------------ emissao

function tpagDaVenda(forma, cfg) {
  if (forma === 'dinheiro') return TPAG.dinheiro;
  if (forma === 'pix') return cfg.tpag_pix || '17';
  if (forma === 'cartao') return cfg.tpag_cartao || '03';
  if (forma === 'credito') return '03';
  if (forma === 'debito') return '04';
  return '99';
}

async function itensDaVenda(supabase, saleId) {
  const { data: sale, error: e1 } = await supabase.from('sales').select('*').eq('id', saleId).maybeSingle();
  if (e1) throw e1;
  if (!sale) throw new ErroFiscal(`Venda #${saleId} nao encontrada`);
  const { data: itens, error: e2 } = await supabase.from('sale_items').select('*').eq('sale_id', saleId);
  if (e2) throw e2;
  if (!itens?.length) throw new ErroFiscal('Venda sem itens');

  const ids = [...new Set(itens.map(i => i.product_id))];
  const [{ data: prods }, { data: fiscProd }, { data: fiscCat }] = await Promise.all([
    supabase.from('products').select('id, nome, marca, categoria, peso_saco_kg').in('id', ids),
    supabase.from('fiscal_produtos').select('*').in('product_id', ids),
    supabase.from('fiscal_categorias').select('*'),
  ]);
  const P = Object.fromEntries((prods || []).map(p => [p.id, p]));
  const FP = Object.fromEntries((fiscProd || []).map(p => [p.product_id, p]));
  const FC = Object.fromEntries((fiscCat || []).map(c => [c.categoria, c]));

  const linhas = itens.map(it => {
    const p = P[it.product_id] || { nome: `Produto ${it.product_id}`, categoria: 'outros' };
    const cat = p.categoria || 'racao';
    let quantidade, unidade;
    if (it.tipo_venda === 'saco') {
      quantidade = Math.max(1, Math.round((Number(it.quantidade_kg) || 0) / (Number(p.peso_saco_kg) || 1)));
      unidade = 'UN';
    } else if (it.tipo_venda === 'kg') {
      quantidade = Number(it.quantidade_kg) || 0;
      unidade = 'KG';
    } else {
      quantidade = Number(it.quantidade_kg) || 0;
      unidade = 'UN';
    }
    const nome = [p.nome, p.marca && !String(p.nome).toLowerCase().includes(String(p.marca).toLowerCase()) ? p.marca : '']
      .filter(Boolean).join(' - ') + (it.tipo_venda === 'saco' && p.peso_saco_kg ? ` ${p.peso_saco_kg}KG` : '');
    return {
      codigo: String(it.product_id), descricao: nome, unidade, quantidade,
      valorTotal: Number(it.subtotal) || 0,
      fiscalProduto: FP[it.product_id], fiscalCategoria: FC[cat],
    };
  });
  return { sale, linhas };
}

async function reservarNumero(supabase, modelo, ambiente) {
  const { data, error } = await supabase.rpc('fiscal_proximo_numero', { p_modelo: modelo, p_ambiente: ambiente });
  if (error) throw error;
  const r = Array.isArray(data) ? data[0] : data;
  if (!r?.numero) throw new ErroFiscal('Nao consegui reservar o numero da nota');
  return { serie: r.serie, numero: r.numero };
}

async function atualizarDoc(supabase, id, campos) {
  const { data, error } = await supabase.from('fiscal_documentos').update({ ...campos, updated_at: new Date().toISOString() }).eq('id', id).select().single();
  if (error) throw error;
  return data;
}

function semXml(doc) {
  if (!doc) return doc;
  const { xml, dados, ...resto } = doc;
  return resto;
}

// Gera, assina e (NFC-e) poe o QR Code.
export function gerarXmlAssinado({ cfg, modelo, ambiente, serie, numero, tpEmis, pedido, linhas, sale, cert, cNF, contingencia, dataEmissao }) {
  const nota = montarNota({
    cfg, modelo, ambiente, serie, numero, tpEmis, cNF, contingencia, dataEmissao,
    itens: linhas,
    desconto: Number(sale.desconto) || 0,
    pagamentos: pedido.pagamentos,
    troco: pedido.troco,
    dest: pedido.dest,
    consumidorFinal: pedido.consumidorFinal,
    presenca: pedido.presenca,
    natOp: pedido.natOp,
    infCpl: pedido.infCpl,
    difal: pedido.difal,
  });
  let xml = assinarXml(nota.xml, 'infNFe', cert);
  let qrCode = null;
  if (Number(modelo) === 65) {
    const amb = Number(ambiente);
    const csc = amb === 1 ? decifrar(cfg.csc_producao_enc) : decifrar(cfg.csc_homologacao_enc);
    const cscId = amb === 1 ? cfg.csc_id_producao : cfg.csc_id_homologacao;
    const q = colocarQrCode(xml, { cfg, chave: nota.chave, ambiente, tpEmis, dhEmi: nota.dhEmi, vNF: nota.vNF, dest: pedido.dest, csc, cscId, cert });
    xml = q.xml; qrCode = q.qrCode;
  }
  return { ...nota, xml, qrCode };
}

async function emitir(supabase, b) {
  const modelo = Number(b.modelo) === 55 ? 55 : 65;
  const saleId = Number(b.sale_id);
  if (!saleId) throw new ErroFiscal('Informe a venda (sale_id)');

  const cfgBruta = await lerConfig(supabase);
  if (!cfgBruta.ativo) throw new ErroFiscal('Emissao fiscal desligada. Ligue em Notas fiscais > Configuracao.');
  validarEmitente(cfgBruta);
  const cfg = cfgComSegredos(cfgBruta);
  const cert = certificadoDaConfig(cfg);
  const ambiente = Number(cfg.ambiente) === 1 ? 1 : 2;

  // Ja existe nota para essa venda?
  const { data: anteriores } = await supabase.from('fiscal_documentos').select('*')
    .eq('sale_id', saleId).eq('ambiente', ambiente).order('id', { ascending: false });
  const viva = (anteriores || []).find(d => ['autorizada', 'contingencia', 'processando'].includes(d.status));
  if (viva) {
    if (viva.status === 'processando') return consultar(supabase, viva.id);
    return { documento: semXml(viva), xml: viva.xml, jaExistia: true };
  }

  const { sale, linhas } = await itensDaVenda(supabase, saleId);

  // Pagamento: forma da venda; dinheiro pode trazer o valor recebido (troco).
  const total = Number(sale.total) || 0;
  const tPag = tpagDaVenda(b.forma_pagamento || sale.forma_pagamento, cfg);
  const recebido = Number(b.valor_recebido) || 0;
  const pedido = {
    dest: b.dest || (b.cpf ? { doc: b.cpf, nome: b.nome_consumidor || '' } : null),
    pagamentos: b.pagamentos?.length ? b.pagamentos : [{ tPag, valor: tPag === '01' && recebido > total ? recebido : total }],
    troco: tPag === '01' && recebido > total ? recebido - total : 0,
    consumidorFinal: b.consumidorFinal, presenca: b.presenca, natOp: b.natOp, infCpl: b.infCpl, difal: b.difal,
  };

  // Reaproveita o numero de uma tentativa rejeitada da mesma venda.
  const rejeitada = (anteriores || []).find(d => d.modelo === modelo && ['rejeitada', 'erro'].includes(d.status) && d.cstat !== 204 && d.cstat !== 539);
  let doc;
  if (rejeitada) {
    doc = await atualizarDoc(supabase, rejeitada.id, { status: 'processando', dados: pedido, cstat: null, motivo: null });
  } else {
    const { serie, numero } = await reservarNumero(supabase, modelo, ambiente);
    const { data, error } = await supabase.from('fiscal_documentos').insert([{
      sale_id: saleId, modelo, serie, numero, ambiente, status: 'processando', valor: total, dados: pedido,
      dest_doc: so(pedido.dest?.doc) || null, dest_nome: pedido.dest?.nome || null,
    }]).select().single();
    if (error) throw error;
    doc = data;
  }

  return transmitir(supabase, { doc, cfg, cert, ambiente, modelo, pedido, linhas, sale });
}

async function transmitir(supabase, { doc, cfg, cert, ambiente, modelo, pedido, linhas, sale }) {
  let tpEmis = 1;
  let nota;
  try {
    nota = gerarXmlAssinado({ cfg, modelo, ambiente, serie: doc.serie, numero: doc.numero, tpEmis, pedido, linhas, sale, cert });
  } catch (e) {
    await atualizarDoc(supabase, doc.id, { status: 'erro', motivo: e.message });
    throw e;
  }
  await atualizarDoc(supabase, doc.id, { chave: nota.chave, xml: nota.xml, dh_emissao: new Date().toISOString(), tp_emis: 1, valor: nota.vNF });

  let r;
  try {
    r = await enviarLote({ cfg, modelo, ambiente, xmlNFe: nota.xml, cert, tpEmis });
  } catch (e) {
    if (!e.extra?.rede) { await atualizarDoc(supabase, doc.id, { status: 'erro', motivo: e.message }); throw e; }

    // SEFAZ fora do ar
    if (modelo === 65 && cfg.contingencia_automatica !== false) {
      const off = gerarXmlAssinado({
        cfg, modelo, ambiente, serie: doc.serie, numero: doc.numero, tpEmis: 9, pedido, linhas, sale, cert,
        contingencia: { dh: new Date().toISOString(), motivo: 'Falha de comunicacao com a SEFAZ no momento da venda' },
      });
      const d = await atualizarDoc(supabase, doc.id, { status: 'contingencia', tp_emis: 9, chave: off.chave, xml: off.xml, motivo: 'Emitida off-line. Transmita em ate 24 horas.' });
      return { documento: semXml(d), xml: off.xml, contingencia: true, aviso: 'SEFAZ sem resposta: NFC-e emitida em contingencia off-line. O sistema transmite depois.' };
    }
    if (modelo === 55) {
      // tenta a SEFAZ virtual de contingencia (so funciona quando ela estiver ativada)
      const svc = svcDaUF(cfg.uf) === 'SVCRS' ? 7 : 6;
      try {
        const n2 = gerarXmlAssinado({
          cfg, modelo, ambiente, serie: doc.serie, numero: doc.numero, tpEmis: svc, pedido, linhas, sale, cert,
          contingencia: { dh: new Date().toISOString(), motivo: 'SEFAZ de origem indisponivel - contingencia SVC' },
        });
        r = await enviarLote({ cfg, modelo, ambiente, xmlNFe: n2.xml, cert, tpEmis: svc });
        nota = n2; tpEmis = svc;
        await atualizarDoc(supabase, doc.id, { chave: n2.chave, xml: n2.xml, tp_emis: svc });
      } catch (e2) {
        await atualizarDoc(supabase, doc.id, { status: 'erro', motivo: e.message });
        throw new ErroFiscal(`${e.message}. Contingencia SVC tambem falhou. Tente de novo em alguns minutos.`);
      }
    } else {
      await atualizarDoc(supabase, doc.id, { status: 'erro', motivo: e.message });
      throw e;
    }
  }

  return gravarRetorno(supabase, doc, nota.xml, r, { cfg, cert, ambiente, modelo, chave: nota.chave });
}

async function gravarRetorno(supabase, doc, xmlAssinado, r, { cfg, cert, ambiente, modelo, chave }) {
  // Duplicidade: a nota ja foi autorizada numa tentativa anterior.
  if ((r.cStat === 204 || r.cStat === 539) && chave) {
    const c = await consultarChave({ cfg, modelo, ambiente, chave, cert });
    if (c.prot && [100, 150].includes(c.cStatProt)) r = { prot: c.prot, cStat: c.cStatProt, motivo: pegar(c.prot, 'xMotivo'), protocolo: c.protocolo, dhRecbto: c.dhRecbto };
  }
  if (r.pendente) {
    const d = await atualizarDoc(supabase, doc.id, { status: 'processando', recibo: r.recibo, cstat: r.cStat, motivo: r.motivo });
    return { documento: semXml(d), pendente: true, aviso: r.motivo };
  }
  const status = r.prot ? statusPorCodigo(r.cStat) : 'rejeitada';
  const campos = { status, cstat: r.cStat, motivo: r.motivo, recibo: r.recibo || null };
  if (status === 'autorizada' || status === 'denegada') {
    campos.protocolo = r.protocolo;
    campos.dh_autorizacao = r.dhRecbto ? new Date(r.dhRecbto).toISOString() : new Date().toISOString();
    campos.xml = nfeProc(xmlAssinado, r.prot);
  }
  const d = await atualizarDoc(supabase, doc.id, campos);
  if (status !== 'autorizada') {
    throw new ErroFiscal(`SEFAZ ${status === 'denegada' ? 'denegou' : 'rejeitou'} a nota: ${r.cStat} - ${r.motivo}`, { documento: semXml(d), cStat: r.cStat });
  }
  return { documento: semXml(d), xml: d.xml };
}

// Consulta a situacao na SEFAZ e acerta o status local.
async function consultar(supabase, id) {
  const { data: doc } = await supabase.from('fiscal_documentos').select('*').eq('id', id).maybeSingle();
  if (!doc) throw new ErroFiscal('Nota nao encontrada');
  if (!doc.chave) throw new ErroFiscal('Essa tentativa nao chegou a gerar chave de acesso');
  const cfg = await lerConfig(supabase);
  const cert = certificadoDaConfig(cfg);
  const c = await consultarChave({ cfg, modelo: doc.modelo, ambiente: doc.ambiente, chave: doc.chave, cert });
  const campos = { cstat: c.cStat, motivo: c.motivo };
  if (c.prot && [100, 150].includes(c.cStatProt)) {
    const xmlNFe = (doc.xml || '').includes('<nfeProc') ? bloco(doc.xml, 'NFe') : doc.xml;
    Object.assign(campos, { status: 'autorizada', protocolo: c.protocolo, dh_autorizacao: c.dhRecbto ? new Date(c.dhRecbto).toISOString() : null, xml: nfeProc(xmlNFe, c.prot) });
  }
  if (c.cStat === 101 || c.cStat === 151 || c.cStat === 155) campos.status = 'cancelada';
  if (c.cStat === 217 && doc.status === 'processando') { campos.status = 'erro'; }
  const d = await atualizarDoc(supabase, id, campos);
  return { documento: semXml(d), xml: d.xml, consulta: { cStat: c.cStat, motivo: c.motivo } };
}

// Transmite as NFC-e emitidas off-line.
async function transmitirContingencias(supabase) {
  const { data: docs } = await supabase.from('fiscal_documentos').select('*').eq('status', 'contingencia').order('id');
  if (!docs?.length) return { enviadas: 0, resultados: [] };
  const cfg = await lerConfig(supabase);
  const cert = certificadoDaConfig(cfg);
  const resultados = [];
  for (const doc of docs) {
    try {
      const r = await enviarLote({ cfg, modelo: doc.modelo, ambiente: doc.ambiente, xmlNFe: doc.xml, cert, tpEmis: 1 });
      const out = await gravarRetorno(supabase, doc, doc.xml, r, { cfg, cert, ambiente: doc.ambiente, modelo: doc.modelo, chave: doc.chave });
      resultados.push({ id: doc.id, numero: doc.numero, ok: true, status: out.documento.status });
    } catch (e) {
      resultados.push({ id: doc.id, numero: doc.numero, ok: false, erro: e.message });
      if (e.extra?.rede) break; // SEFAZ ainda fora, tenta depois
    }
  }
  return { enviadas: resultados.filter(r => r.ok).length, resultados };
}

// ------------------------------------------------------------------ eventos

export function montarEvento({ cfg, doc, cert, tpEvento, descEvento, detalhe, sequencia }) {
  const cUF = UF_CODIGO[cfg.uf];
  const seq = Number(sequencia) || 1;
  const id = `ID${tpEvento}${doc.chave}${String(seq).padStart(2, '0')}`;
  const evento = `<evento xmlns="${NS}" versao="1.00"><infEvento Id="${id}">` +
    `<cOrgao>${cUF}</cOrgao><tpAmb>${doc.ambiente}</tpAmb><CNPJ>${so(cfg.cnpj)}</CNPJ><chNFe>${doc.chave}</chNFe>` +
    `<dhEvento>${dataHoraSefaz(cfg.uf)}</dhEvento><tpEvento>${tpEvento}</tpEvento><nSeqEvento>${seq}</nSeqEvento><verEvento>1.00</verEvento>` +
    `<detEvento versao="1.00"><descEvento>${descEvento}</descEvento>${detalhe}</detEvento></infEvento></evento>`;
  const assinado = assinarXml(evento, 'infEvento', cert);
  const envio = `<envEvento xmlns="${NS}" versao="1.00"><idLote>${String(Date.now()).slice(-15)}</idLote>${assinado}</envEvento>`;
  return { assinado, envio };
}

export const detalheCancelamento = (protocolo, just) => `<nProt>${protocolo}</nProt><xJust>${just}</xJust>`;
export const detalheCCe = (correcao) => `<xCorrecao>${correcao}</xCorrecao><xCondUso>${XCOND_USO}</xCondUso>`;

export function montarInutilizacao({ cfg, cert, modelo, serie, ini, fim, ambiente, just }) {
  const cUF = UF_CODIGO[cfg.uf];
  const ano = dataHoraSefaz(cfg.uf).slice(2, 4);
  const cnpj = so(cfg.cnpj);
  const id = `ID${cUF}${ano}${cnpj}${modelo}${String(serie).padStart(3, '0')}${String(ini).padStart(9, '0')}${String(fim).padStart(9, '0')}`;
  const xml = `<inutNFe xmlns="${NS}" versao="4.00"><infInut Id="${id}"><tpAmb>${ambiente}</tpAmb><xServ>INUTILIZAR</xServ>` +
    `<cUF>${cUF}</cUF><ano>${ano}</ano><CNPJ>${cnpj}</CNPJ><mod>${modelo}</mod><serie>${serie}</serie>` +
    `<nNFIni>${ini}</nNFIni><nNFFin>${fim}</nNFFin><xJust>${just}</xJust></infInut></inutNFe>`;
  return assinarXml(xml, 'infInut', cert);
}

async function enviarEvento(supabase, doc, { tpEvento, descEvento, detalhe, sequencia }) {
  const cfg = await lerConfig(supabase);
  const cert = certificadoDaConfig(cfg);
  const { assinado, envio } = montarEvento({ cfg, doc, cert, tpEvento, descEvento, detalhe, sequencia });
  const r = await chamar({ modelo: doc.modelo, uf: cfg.uf, ambiente: doc.ambiente, nome: 'RecepcaoEvento', xml: envio, cert });
  const ret = bloco(r, 'retEvento');
  const cStat = Number(pegar(ret || r, 'cStat'));
  const motivo = pegar(ret || r, 'xMotivo');
  const protocolo = ret ? pegar(ret, 'nProt') : null;
  const ok = [135, 136, 155].includes(cStat);
  const xml = ok ? `<?xml version="1.0" encoding="UTF-8"?><procEventoNFe xmlns="${NS}" versao="1.00">${assinado}${ret}</procEventoNFe>` : null;
  return { ok, cStat, motivo, protocolo, xml };
}

async function cancelar(supabase, id, justificativa) {
  const just = txt(justificativa, 255);
  if (just.length < 15) throw new ErroFiscal('Justificativa do cancelamento precisa ter pelo menos 15 caracteres');
  const { data: doc } = await supabase.from('fiscal_documentos').select('*').eq('id', id).maybeSingle();
  if (!doc) throw new ErroFiscal('Nota nao encontrada');
  if (doc.status !== 'autorizada') throw new ErroFiscal('So da para cancelar nota autorizada');
  const r = await enviarEvento(supabase, doc, {
    tpEvento: '110111', descEvento: 'Cancelamento', detalhe: detalheCancelamento(doc.protocolo, just),
  });
  await supabase.from('fiscal_eventos').insert([{ documento_id: id, tipo: 'cancelamento', tp_evento: '110111', sequencia: 1, texto: just, cstat: r.cStat, motivo: r.motivo, protocolo: r.protocolo, xml: r.xml }]);
  if (!r.ok) throw new ErroFiscal(`SEFAZ recusou o cancelamento: ${r.cStat} - ${r.motivo}`);
  const d = await atualizarDoc(supabase, id, { status: 'cancelada', cancel_protocolo: r.protocolo, cancel_justificativa: just, dh_cancelamento: new Date().toISOString() });
  return { documento: semXml(d), evento: r };
}

async function cartaCorrecao(supabase, id, texto) {
  const correcao = txt(texto, 1000);
  if (correcao.length < 15) throw new ErroFiscal('A correcao precisa ter pelo menos 15 caracteres');
  const { data: doc } = await supabase.from('fiscal_documentos').select('*').eq('id', id).maybeSingle();
  if (!doc) throw new ErroFiscal('Nota nao encontrada');
  if (doc.modelo !== 55) throw new ErroFiscal('Carta de correcao so existe para NF-e (modelo 55)');
  if (doc.status !== 'autorizada') throw new ErroFiscal('So da para corrigir nota autorizada');
  const { data: anteriores } = await supabase.from('fiscal_eventos').select('sequencia, cstat').eq('documento_id', id).eq('tipo', 'cce');
  const seq = (anteriores || []).filter(e => [135, 136].includes(e.cstat)).length + 1;
  if (seq > 20) throw new ErroFiscal('Limite de 20 cartas de correcao atingido');
  const r = await enviarEvento(supabase, doc, {
    tpEvento: '110110', descEvento: 'Carta de Correcao', sequencia: seq,
    detalhe: detalheCCe(correcao),
  });
  await supabase.from('fiscal_eventos').insert([{ documento_id: id, tipo: 'cce', tp_evento: '110110', sequencia: seq, texto: correcao, cstat: r.cStat, motivo: r.motivo, protocolo: r.protocolo, xml: r.xml }]);
  if (!r.ok) throw new ErroFiscal(`SEFAZ recusou a carta de correcao: ${r.cStat} - ${r.motivo}`);
  return { evento: r, sequencia: seq };
}

async function inutilizar(supabase, b) {
  const modelo = Number(b.modelo) === 55 ? 55 : 65;
  const ini = Number(b.numero_inicial), fim = Number(b.numero_final || b.numero_inicial);
  const just = txt(b.justificativa, 255);
  if (!ini || fim < ini) throw new ErroFiscal('Faixa de numeros invalida');
  if (just.length < 15) throw new ErroFiscal('Justificativa precisa ter pelo menos 15 caracteres');
  const cfg = await lerConfig(supabase);
  const cert = certificadoDaConfig(cfg);
  const ambiente = Number(b.ambiente || cfg.ambiente) === 1 ? 1 : 2;
  const serie = Number(b.serie ?? (modelo === 65 ? cfg.nfce_serie : cfg.nfe_serie)) || 1;
  const assinado = montarInutilizacao({ cfg, cert, modelo, serie, ini, fim, ambiente, just });
  const r = await chamar({ modelo, uf: cfg.uf, ambiente, nome: 'NfeInutilizacao', xml: assinado, cert });
  const cStat = Number(pegar(r, 'cStat'));
  const motivo = pegar(r, 'xMotivo');
  const protocolo = pegar(r, 'nProt');
  const ok = cStat === 102;
  const ret = bloco(r, 'retInutNFe');
  const proc = ok ? `<?xml version="1.0" encoding="UTF-8"?><ProcInutNFe xmlns="${NS}" versao="4.00">${assinado}${ret}</ProcInutNFe>` : null;
  await supabase.from('fiscal_inutilizacoes').insert([{ modelo, serie, numero_inicial: ini, numero_final: fim, ambiente, justificativa: just, cstat: cStat, motivo, protocolo, xml: proc }]);
  if (!ok) throw new ErroFiscal(`SEFAZ recusou a inutilizacao: ${cStat} - ${motivo}`);
  return { ok, cStat, motivo, protocolo };
}

async function statusServico(supabase, modelo) {
  const cfg = await lerConfig(supabase);
  validarEmitente(cfg);
  const cert = certificadoDaConfig(cfg);
  const ambiente = Number(cfg.ambiente) === 1 ? 1 : 2;
  const xml = `<consStatServ xmlns="${NS}" versao="4.00"><tpAmb>${ambiente}</tpAmb><cUF>${UF_CODIGO[cfg.uf]}</cUF><xServ>STATUS</xServ></consStatServ>`;
  const inicio = Date.now();
  const r = await chamar({ modelo, uf: cfg.uf, ambiente, nome: 'NfeStatusServico', xml, cert, timeoutMs: 15000 });
  return { modelo, ambiente, cStat: Number(pegar(r, 'cStat')), motivo: pegar(r, 'xMotivo'), tempoMs: Date.now() - inicio, tMed: pegar(r, 'tMed') };
}

// ------------------------------------------------------------------ roteador

export async function rotasFiscais(req, res, { url, rawUrl, method, supabase }) {
  try {
    const usuario = await autenticado(req, supabase);
    if (!usuario) return res.status(401).json({ error: 'Entre no sistema de novo para usar a parte fiscal' });
    const b = method === 'GET' ? {} : corpo(req);
    const q = query(rawUrl);
    let m;

    // Configuracao
    if (url === '/api/fiscal/config' && method === 'GET') {
      try { return res.json({ instalado: true, ...configPublica(await lerConfig(supabase)) }); }
      catch (e) { if (e.extra?.naoInstalado) return res.json({ instalado: false, ativo: false, erro: e.message }); throw e; }
    }
    if (url === '/api/fiscal/config' && method === 'PUT') {
      const up = {};
      for (const c of CAMPOS_CONFIG) if (c in b) up[c] = limparValor(c, b[c]);
      // colunas NOT NULL: valor vazio nao apaga o que ja existe
      for (const c of ['ativo', 'ambiente', 'documento_padrao', 'crt', 'nfce_serie', 'nfce_ultimo_producao', 'nfce_ultimo_homologacao', 'nfe_serie', 'nfe_ultimo_producao', 'nfe_ultimo_homologacao']) {
        if (up[c] === null) delete up[c];
      }
      if ('cnpj' in up && up.cnpj) up.cnpj = so(up.cnpj);
      if ('uf' in up && up.uf) up.uf = String(up.uf).toUpperCase();
      for (const [campo, destino] of [['csc_producao', 'csc_producao_enc'], ['csc_homologacao', 'csc_homologacao_enc'], ['resp_csrt', 'resp_csrt_enc']]) {
        if (b[campo]) up[destino] = cifrar(String(b[campo]).trim());
      }
      up.updated_at = new Date().toISOString();
      const { data, error } = await supabase.from('fiscal_config').update(up).eq('id', 1).select().single();
      if (error) throw error;
      return res.json({ instalado: true, ...configPublica(data) });
    }
    if (url === '/api/fiscal/certificado' && method === 'POST') {
      if (!b.pfx) throw new ErroFiscal('Envie o arquivo .pfx');
      const c = abrirPfx(b.pfx, b.senha || '');
      const cfg = await lerConfig(supabase);
      const aviso = cfg.cnpj && c.documento && so(cfg.cnpj).slice(0, 8) !== so(c.documento).slice(0, 8)
        ? `Atencao: o certificado e do documento ${c.documento}, diferente do CNPJ configurado (${cfg.cnpj}).` : null;
      const up = {
        cert_pfx_enc: cifrar(String(b.pfx).replace(/^data:[^,]*,/, '')), cert_senha_enc: cifrar(b.senha || ''),
        cert_titular: c.titular, cert_documento: c.documento, cert_validade: c.validoAte, updated_at: new Date().toISOString(),
      };
      if (!cfg.cnpj && so(c.documento).length === 14) up.cnpj = so(c.documento);
      if (!cfg.razao_social && c.titular) up.razao_social = c.titular;
      const { data, error } = await supabase.from('fiscal_config').update(up).eq('id', 1).select().single();
      if (error) throw error;
      return res.json({ ok: true, aviso, titular: c.titular, documento: c.documento, validade: c.validoAte, config: configPublica(data) });
    }
    if (url === '/api/fiscal/status' && method === 'GET') {
      return res.json(await statusServico(supabase, Number(q.modelo) === 55 ? 55 : 65));
    }

    // Tributacao por categoria e por produto
    if (url === '/api/fiscal/categorias' && method === 'GET') {
      const { data, error } = await supabase.from('fiscal_categorias').select('*');
      if (error) throw error;
      return res.json(data || []);
    }
    if ((m = url.match(/^\/api\/fiscal\/categorias\/([\w-]+)$/)) && method === 'PUT') {
      const up = { categoria: m[1], updated_at: new Date().toISOString() };
      for (const c of CAMPOS_TRIB) if (c in b) up[c] = limparValor(c, b[c]);
      const { data, error } = await supabase.from('fiscal_categorias').upsert(up, { onConflict: 'categoria' }).select().single();
      if (error) throw error;
      return res.json(data);
    }
    if (url === '/api/fiscal/produtos' && method === 'GET') {
      const { data, error } = await supabase.from('fiscal_produtos').select('*');
      if (error) throw error;
      return res.json(data || []);
    }
    if ((m = url.match(/^\/api\/fiscal\/produtos\/(\d+)$/)) && method === 'PUT') {
      const up = { product_id: Number(m[1]), updated_at: new Date().toISOString() };
      for (const c of [...CAMPOS_TRIB, 'gtin']) if (c in b) up[c] = limparValor(c, b[c]);
      const { data, error } = await supabase.from('fiscal_produtos').upsert(up, { onConflict: 'product_id' }).select().single();
      if (error) throw error;
      return res.json(data);
    }
    if (url === '/api/fiscal/produtos/lote' && method === 'POST') {
      const ids = (b.ids || []).map(Number).filter(Boolean);
      if (!ids.length) throw new ErroFiscal('Nenhum produto selecionado');
      const campos = {};
      for (const c of [...CAMPOS_TRIB, 'gtin']) if (b.campos && c in b.campos && b.campos[c] !== '') campos[c] = limparValor(c, b.campos[c]);
      const linhas = ids.map(id => ({ product_id: id, ...campos, updated_at: new Date().toISOString() }));
      const { error } = await supabase.from('fiscal_produtos').upsert(linhas, { onConflict: 'product_id' });
      if (error) throw error;
      return res.json({ ok: true, atualizados: ids.length });
    }

    // Emissao e consulta
    if (url === '/api/fiscal/emitir' && method === 'POST') {
      return res.json(await emitir(supabase, b));
    }
    if (url === '/api/fiscal/contingencia/transmitir' && method === 'POST') {
      return res.json(await transmitirContingencias(supabase));
    }
    if (url === '/api/fiscal/inutilizar' && method === 'POST') {
      return res.json(await inutilizar(supabase, b));
    }
    if (url === '/api/fiscal/inutilizacoes' && method === 'GET') {
      const { data } = await supabase.from('fiscal_inutilizacoes').select('id, modelo, serie, numero_inicial, numero_final, ambiente, justificativa, cstat, motivo, protocolo, created_at').order('id', { ascending: false }).limit(100);
      return res.json(data || []);
    }
    if (url === '/api/fiscal/documentos' && method === 'GET') {
      let sel = supabase.from('fiscal_documentos')
        .select('id, sale_id, modelo, serie, numero, ambiente, tp_emis, chave, status, cstat, motivo, protocolo, dh_emissao, dh_autorizacao, valor, dest_doc, dest_nome, dh_cancelamento, created_at')
        .order('id', { ascending: false }).limit(Number(q.limite) || 300);
      if (q.inicio) sel = sel.gte('created_at', diaIni(q.inicio));
      if (q.fim) sel = sel.lte('created_at', diaFim(q.fim));
      if (q.modelo) sel = sel.eq('modelo', Number(q.modelo));
      if (q.status) sel = sel.eq('status', q.status);
      if (q.vendas) sel = sel.in('sale_id', q.vendas.split(',').map(Number).filter(Boolean));
      const { data, error } = await sel;
      if (error) throw error;
      return res.json(data || []);
    }
    if ((m = url.match(/^\/api\/fiscal\/documentos\/(\d+)$/)) && method === 'GET') {
      const { data } = await supabase.from('fiscal_documentos').select('*').eq('id', m[1]).maybeSingle();
      if (!data) return res.status(404).json({ error: 'Nota nao encontrada' });
      const { data: eventos } = await supabase.from('fiscal_eventos').select('id, tipo, sequencia, texto, cstat, motivo, protocolo, created_at').eq('documento_id', m[1]).order('id');
      return res.json({ ...data, eventos: eventos || [] });
    }
    if ((m = url.match(/^\/api\/fiscal\/documentos\/(\d+)\/consultar$/)) && method === 'POST') {
      return res.json(await consultar(supabase, Number(m[1])));
    }
    if ((m = url.match(/^\/api\/fiscal\/documentos\/(\d+)\/cancelar$/)) && method === 'POST') {
      return res.json(await cancelar(supabase, Number(m[1]), b.justificativa));
    }
    if ((m = url.match(/^\/api\/fiscal\/documentos\/(\d+)\/cce$/)) && method === 'POST') {
      return res.json(await cartaCorrecao(supabase, Number(m[1]), b.correcao));
    }
    if ((m = url.match(/^\/api\/fiscal\/documentos\/(\d+)\/reenviar$/)) && method === 'POST') {
      const { data: doc } = await supabase.from('fiscal_documentos').select('sale_id, modelo, dados').eq('id', m[1]).maybeSingle();
      if (!doc) throw new ErroFiscal('Nota nao encontrada');
      return res.json(await emitir(supabase, { ...(doc.dados || {}), ...b, sale_id: doc.sale_id, modelo: doc.modelo }));
    }
    if (url === '/api/fiscal/xmls' && method === 'GET') {
      // Pacote do contador: XMLs autorizados/cancelados, eventos e inutilizacoes do periodo.
      if (!q.inicio || !q.fim) throw new ErroFiscal('Informe inicio e fim');
      const ini = diaIni(q.inicio);
      const fim = diaFim(q.fim);
      const { data: docs } = await supabase.from('fiscal_documentos').select('id, modelo, numero, serie, chave, status, xml, ambiente')
        .in('status', ['autorizada', 'cancelada', 'denegada']).gte('created_at', ini).lte('created_at', fim);
      const ids = (docs || []).map(d => d.id);
      const { data: evs } = ids.length ? await supabase.from('fiscal_eventos').select('documento_id, tipo, sequencia, xml').in('documento_id', ids).not('xml', 'is', null) : { data: [] };
      const { data: inuts } = await supabase.from('fiscal_inutilizacoes').select('modelo, serie, numero_inicial, numero_final, xml').gte('created_at', ini).lte('created_at', fim).not('xml', 'is', null);
      const porId = Object.fromEntries((docs || []).map(d => [d.id, d]));
      const arquivos = [
        ...(docs || []).filter(d => d.xml).map(d => ({ nome: `${d.modelo === 65 ? 'NFCe' : 'NFe'}/${d.chave}-procNFe.xml`, xml: d.xml, ambiente: d.ambiente })),
        ...(evs || []).map(e => ({ nome: `${porId[e.documento_id]?.modelo === 65 ? 'NFCe' : 'NFe'}/eventos/${porId[e.documento_id]?.chave}-${e.tipo}-${e.sequencia}.xml`, xml: e.xml })),
        ...(inuts || []).map(i => ({ nome: `inutilizacoes/${i.modelo}-serie${i.serie}-${i.numero_inicial}-${i.numero_final}.xml`, xml: i.xml })),
      ];
      return res.json({ arquivos, resumo: { notas: (docs || []).length, eventos: (evs || []).length, inutilizacoes: (inuts || []).length } });
    }

    return res.status(404).json({ error: 'Rota fiscal nao encontrada' });
  } catch (e) {
    if (e.fiscal) return res.status(e.extra?.naoInstalado ? 503 : 422).json({ error: e.message, ...e.extra });
    console.error('Fiscal error:', e);
    return res.status(500).json({ error: e.message || 'Erro no modulo fiscal' });
  }
}
