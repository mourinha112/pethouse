// Monta o XML da NF-e (modelo 55) e da NFC-e (modelo 65), layout 4.00.

import crypto from 'crypto';
import {
  UF_CODIGO, dataHoraSefaz, so, txt, n2, n4, n10, r2, tag, montarChave, codigoNumerico, ErroFiscal,
} from './util.js';
import { regraEfetiva, impostosDoItem } from './tributos.js';
import { urlQrCode, urlConsultaChave } from './sefaz.js';
import { assinarTexto } from './certificado.js';

export const NS = 'http://www.portalfiscal.inf.br/nfe';
const HOMOLOG_NOME = 'NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';
const HOMOLOG_PROD = 'NOTA FISCAL EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL';

// Codigos de pagamento (tPag)
export const TPAG = { dinheiro: '01', cheque: '02', credito: '03', debito: '04', pix: '17', pix_estatico: '20', vale_alimentacao: '10', outros: '99' };

export function gtinValido(g) {
  const d = so(g);
  if (![8, 12, 13, 14].includes(d.length)) return false;
  const nums = d.split('').map(Number);
  const dv = nums.pop();
  let soma = 0;
  nums.reverse().forEach((n, i) => { soma += n * (i % 2 === 0 ? 3 : 1); });
  return (10 - (soma % 10)) % 10 === dv;
}

// Divide o desconto da venda entre os itens, proporcional ao valor.
function ratear(total, valores) {
  const soma = valores.reduce((a, b) => a + b, 0);
  if (!total || !soma) return valores.map(() => 0);
  const out = valores.map(v => r2(total * v / soma));
  const dif = r2(total - out.reduce((a, b) => a + b, 0));
  // sobra de arredondamento vai para o maior item
  const i = valores.indexOf(Math.max(...valores));
  out[i] = r2(out[i] + dif);
  return out;
}

function endereco(e, tagNome) {
  return `<${tagNome}>` +
    `<xLgr>${txt(e.logradouro, 60)}</xLgr><nro>${txt(e.numero || 'SN', 60)}</nro>` + tag('xCpl', txt(e.complemento, 60)) +
    `<xBairro>${txt(e.bairro, 60)}</xBairro><cMun>${so(e.cod_municipio)}</cMun><xMun>${txt(e.municipio, 60)}</xMun>` +
    `<UF>${e.uf}</UF>` + tag('CEP', so(e.cep)) + '<cPais>1058</cPais><xPais>BRASIL</xPais>' + tag('fone', so(e.telefone || e.fone).slice(0, 14)) +
    `</${tagNome}>`;
}

/*
 * dados = {
 *   cfg, modelo, serie, numero, ambiente, tpEmis, contingencia: { dh, motivo },
 *   itens: [{ codigo, descricao, unidade, quantidade, valorTotal, fiscalProduto, fiscalCategoria }],
 *   desconto, pagamentos: [{ tPag, valor }], troco,
 *   dest: { doc, nome, ie, indIEDest, email, endereco{...} } | null,
 *   consumidorFinal (bool), presenca (indPres), infCpl, difal: { aliqInterna, fcp },
 * }
 */
export function montarNota(dados) {
  const { cfg } = dados;
  const modelo = Number(dados.modelo);
  const nfce = modelo === 65;
  const amb = Number(dados.ambiente);
  const tpEmis = Number(dados.tpEmis) || 1;
  const uf = cfg.uf;
  const cUF = UF_CODIGO[uf];
  if (!cUF) throw new ErroFiscal('UF do emitente invalida na configuracao fiscal');

  const agora = dados.dataEmissao ? new Date(dados.dataEmissao) : new Date();
  const dhEmi = dataHoraSefaz(uf, agora);
  const aamm = dhEmi.slice(2, 4) + dhEmi.slice(5, 7);
  const cNF = dados.cNF || codigoNumerico(dados.numero);
  const { chave, dv } = montarChave({ cUF, aamm, cnpj: cfg.cnpj, modelo, serie: dados.serie, numero: dados.numero, tpEmis, cNF });

  // ---- destinatario
  const dest = dados.dest && so(dados.dest.doc) ? dados.dest : null;
  const ufDest = dest?.endereco?.uf || uf;
  if (!nfce && !dest) throw new ErroFiscal('NF-e precisa do destinatario (CPF/CNPJ, nome e endereco)');
  if (!nfce && (!dest.endereco?.cod_municipio || !dest.endereco?.logradouro)) throw new ErroFiscal('Endereco do destinatario incompleto (falta rua ou codigo do municipio)');
  const idDest = nfce ? 1 : (ufDest === uf ? 1 : 2);
  const indIEDest = nfce ? 9 : Number(dest.indIEDest || (dest.ie ? 1 : 9));
  const consumidorFinal = nfce ? true : dados.consumidorFinal !== false;
  const indFinal = consumidorFinal ? 1 : 0;
  const indPres = nfce ? (Number(dados.presenca) === 4 ? 4 : 1) : (Number(dados.presenca) || 1);
  const temDifal = !nfce && idDest === 2 && indFinal === 1 && indIEDest === 9;

  // ---- itens
  const semNcm = [];
  const valores = dados.itens.map(i => r2(i.valorTotal));
  const descontos = ratear(r2(dados.desconto || 0), valores);
  const tot = { vBC: 0, vICMS: 0, vProd: 0, vDesc: 0, vPIS: 0, vCOFINS: 0, vTotTrib: 0, vICMSUFDest: 0, vFCPUFDest: 0 };
  let algumDifal = false;
  const resumoItens = [];

  const dets = dados.itens.map((it, idx) => {
    const regra = regraEfetiva(cfg, it.fiscalProduto, it.fiscalCategoria);
    if (regra.ncm.length !== 8 && regra.ncm !== '00') semNcm.push(it.descricao);
    const qtd = Number(it.quantidade) || 0;
    if (qtd <= 0) throw new ErroFiscal(`Quantidade invalida no item ${it.descricao}`);
    const vProd = r2(it.valorTotal);
    const vDesc = Math.min(descontos[idx], vProd);
    const vUn = vProd / qtd;
    const cfop = idDest === 2 ? regra.cfop_interestadual : regra.cfop_interno;
    if (nfce && !cfop.startsWith('5')) throw new ErroFiscal(`NFC-e so aceita CFOP 5xxx (item ${it.descricao} esta com ${cfop})`);
    const cEAN = regra.gtin && gtinValido(regra.gtin) ? regra.gtin : 'SEM GTIN';
    const un = txt(it.unidade || 'UN', 6);
    const descricao = (amb === 2 && nfce && idx === 0) ? HOMOLOG_PROD : txt(it.descricao, 120);

    const imp = impostosDoItem(regra, vProd, vDesc, {
      cfg, interestadual: idDest === 2, difal: temDifal, ufDest,
      aliqInternaDest: dados.difal?.aliqInterna, fcpDest: dados.difal?.fcp,
    });
    for (const k of ['vBC', 'vICMS', 'vPIS', 'vCOFINS', 'vTotTrib', 'vICMSUFDest', 'vFCPUFDest']) tot[k] = r2(tot[k] + imp[k]);
    tot.vProd = r2(tot.vProd + vProd);
    tot.vDesc = r2(tot.vDesc + vDesc);
    if (imp.temDifal) algumDifal = true;
    resumoItens.push({ codigo: it.codigo, descricao, ncm: regra.ncm, cfop, cst: imp.codigoTributacao, un, qtd, vUn, vProd, vDesc, vBC: imp.vBC, vICMS: imp.vICMS, pICMS: imp.aliqICMS });

    const prod = '<prod>' +
      `<cProd>${txt(it.codigo, 60)}</cProd><cEAN>${cEAN}</cEAN><xProd>${descricao}</xProd>` +
      `<NCM>${regra.ncm || '00000000'}</NCM>` + tag('CEST', regra.cest.length === 7 ? regra.cest : '') + tag('cBenef', txt(regra.cbenef, 10)) +
      `<CFOP>${cfop}</CFOP><uCom>${un}</uCom><qCom>${n4(qtd)}</qCom><vUnCom>${n10(vUn)}</vUnCom><vProd>${n2(vProd)}</vProd>` +
      `<cEANTrib>${cEAN}</cEANTrib><uTrib>${un}</uTrib><qTrib>${n4(qtd)}</qTrib><vUnTrib>${n10(vUn)}</vUnTrib>` +
      (vDesc > 0 ? `<vDesc>${n2(vDesc)}</vDesc>` : '') + '<indTot>1</indTot></prod>';
    return `<det nItem="${idx + 1}">${prod}${imp.xml}</det>`;
  });

  if (semNcm.length) {
    throw new ErroFiscal(`Produto sem NCM: ${semNcm.slice(0, 5).join(', ')}${semNcm.length > 5 ? ` e mais ${semNcm.length - 5}` : ''}. Cadastre em Notas fiscais > Produtos.`, { semNcm });
  }

  const vNF = r2(tot.vProd - tot.vDesc);

  // ---- pagamento
  let pags = (dados.pagamentos && dados.pagamentos.length) ? dados.pagamentos : [{ tPag: '01', valor: vNF }];
  const somaPag = r2(pags.reduce((a, p) => a + (Number(p.valor) || 0), 0));
  const troco = r2(Math.max(0, Number(dados.troco) || somaPag - vNF));
  if (r2(somaPag - troco) !== vNF) {
    // ajusta para o total exato quando a diferenca e so de arredondamento
    pags = pags.map((p, i) => i === 0 ? { ...p, valor: r2(Number(p.valor) + (vNF - (somaPag - troco))) } : p);
  }
  const pagXml = '<pag>' + pags.map(p => {
    const card = ['03', '04', '17'].includes(p.tPag) ? '<card><tpIntegra>2</tpIntegra></card>' : '';
    return `<detPag><tPag>${p.tPag}</tPag>${p.tPag === '99' ? '<xPag>Outros</xPag>' : ''}<vPag>${n2(p.valor)}</vPag>${card}</detPag>`;
  }).join('') + (troco > 0 ? `<vTroco>${n2(troco)}</vTroco>` : '') + '</pag>';

  // ---- partes fixas
  const ide = '<ide>' +
    `<cUF>${cUF}</cUF><cNF>${cNF}</cNF><natOp>${txt(dados.natOp || 'VENDA DE MERCADORIA', 60)}</natOp>` +
    `<mod>${modelo}</mod><serie>${Number(dados.serie)}</serie><nNF>${Number(dados.numero)}</nNF><dhEmi>${dhEmi}</dhEmi>` +
    `<tpNF>1</tpNF><idDest>${idDest}</idDest><cMunFG>${so(cfg.cod_municipio)}</cMunFG><tpImp>${nfce ? 4 : 1}</tpImp>` +
    `<tpEmis>${tpEmis}</tpEmis><cDV>${dv}</cDV><tpAmb>${amb}</tpAmb><finNFe>1</finNFe><indFinal>${indFinal}</indFinal>` +
    `<indPres>${indPres}</indPres>` + (indPres !== 1 ? '<indIntermed>0</indIntermed>' : '') +
    `<procEmi>0</procEmi><verProc>${txt(cfg.versao_sistema || 'PDV-1.0', 20)}</verProc>` +
    (tpEmis !== 1 ? `<dhCont>${dataHoraSefaz(uf, dados.contingencia?.dh ? new Date(dados.contingencia.dh) : agora)}</dhCont><xJust>${txt(dados.contingencia?.motivo || 'SEFAZ indisponivel no momento da emissao', 256)}</xJust>` : '') +
    '</ide>';

  const ie = so(cfg.ie) || 'ISENTO';
  const emit = '<emit>' +
    `<CNPJ>${so(cfg.cnpj)}</CNPJ><xNome>${txt(cfg.razao_social, 60)}</xNome>` + tag('xFant', txt(cfg.nome_fantasia, 60)) +
    endereco(cfg, 'enderEmit') +
    `<IE>${ie}</IE>` + (so(cfg.im) ? `<IM>${so(cfg.im)}</IM>` + tag('CNAE', so(cfg.cnae)) : '') +
    `<CRT>${Number(cfg.crt) || 1}</CRT></emit>`;

  let destXml = '';
  if (dest) {
    const doc = so(dest.doc);
    const nome = amb === 2 ? HOMOLOG_NOME : txt(dest.nome, 60);
    destXml = '<dest>' + (doc.length === 14 ? `<CNPJ>${doc}</CNPJ>` : `<CPF>${doc}</CPF>`) +
      (nome ? `<xNome>${nome}</xNome>` : '') +
      (dest.endereco?.cod_municipio ? endereco(dest.endereco, 'enderDest') : '') +
      `<indIEDest>${indIEDest}</indIEDest>` + (indIEDest === 1 ? `<IE>${so(dest.ie)}</IE>` : '') +
      tag('email', txt(dest.email, 60)) + '</dest>';
  }

  const total = '<total><ICMSTot>' +
    `<vBC>${n2(tot.vBC)}</vBC><vICMS>${n2(tot.vICMS)}</vICMS><vICMSDeson>0.00</vICMSDeson>` +
    (algumDifal ? `<vFCPUFDest>${n2(tot.vFCPUFDest)}</vFCPUFDest><vICMSUFDest>${n2(tot.vICMSUFDest)}</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet>` : '') +
    '<vFCP>0.00</vFCP><vBCST>0.00</vBCST><vST>0.00</vST><vFCPST>0.00</vFCPST><vFCPSTRet>0.00</vFCPSTRet>' +
    `<vProd>${n2(tot.vProd)}</vProd><vFrete>0.00</vFrete><vSeg>0.00</vSeg><vDesc>${n2(tot.vDesc)}</vDesc>` +
    '<vII>0.00</vII><vIPI>0.00</vIPI><vIPIDevol>0.00</vIPIDevol>' +
    `<vPIS>${n2(tot.vPIS)}</vPIS><vCOFINS>${n2(tot.vCOFINS)}</vCOFINS><vOutro>0.00</vOutro><vNF>${n2(vNF)}</vNF>` +
    (tot.vTotTrib > 0 ? `<vTotTrib>${n2(tot.vTotTrib)}</vTotTrib>` : '') +
    '</ICMSTot></total>';

  const transp = '<transp><modFrete>9</modFrete></transp>';

  const textos = [];
  if (cfg.info_complementar) textos.push(cfg.info_complementar);
  if (dados.infCpl) textos.push(dados.infCpl);
  if (tot.vTotTrib > 0) textos.push(`Trib aprox R$ ${n2(tot.vTotTrib)} (${n2(tot.vTotTrib / (vNF || 1) * 100)}%) Fonte: IBPT`);
  if (Number(cfg.crt) === 4) textos.push('Documento emitido por MEI - Microempreendedor Individual');
  else if ([1, 2].includes(Number(cfg.crt))) textos.push('Documento emitido por ME ou EPP optante pelo Simples Nacional');
  const infAdic = textos.length ? `<infAdic><infCpl>${txt(textos.join(' | '), 5000)}</infCpl></infAdic>` : '';

  let respTec = '';
  if (so(cfg.resp_cnpj).length === 14) {
    let csrt = '';
    if (cfg._csrt && cfg.resp_id_csrt) {
      const hash = sha1Base64(cfg._csrt + chave);
      csrt = `<idCSRT>${String(cfg.resp_id_csrt).padStart(2, '0')}</idCSRT><hashCSRT>${hash}</hashCSRT>`;
    }
    respTec = '<infRespTec>' + `<CNPJ>${so(cfg.resp_cnpj)}</CNPJ><xContato>${txt(cfg.resp_contato || 'Suporte', 60)}</xContato>` +
      `<email>${txt(cfg.resp_email, 60)}</email><fone>${so(cfg.resp_fone).slice(0, 14)}</fone>${csrt}</infRespTec>`;
  }

  const infNFe = `<infNFe versao="4.00" Id="NFe${chave}">` + ide + emit + destXml + dets.join('') + total + transp + pagXml + infAdic + respTec + '</infNFe>';
  const xml = `<NFe xmlns="${NS}">${infNFe}</NFe>`;

  return {
    xml, chave, dhEmi, vNF, tot, idDest, troco, pagamentos: pags,
    resumo: { itens: resumoItens, dest: dest ? { doc: so(dest.doc), nome: dest.nome } : null },
  };
}

// Depois de assinar: coloca o infNFeSupl (QR Code) da NFC-e antes da Signature.
export function colocarQrCode(xmlAssinado, { cfg, chave, ambiente, tpEmis, dhEmi, vNF, dest, csc, cscId, cert }) {
  const uf = cfg.uf;
  const q = urlQrCode(uf, ambiente);
  let url = q.url.includes('?p=') ? q.url : q.url + '?p=';
  const versao = Number(q.versao) >= 300 ? 3 : 2;
  const amb = Number(ambiente);
  const dia = dhEmi.slice(8, 10);
  let qr;

  if (versao === 2) {
    if (!csc || !cscId) throw new ErroFiscal('Falta o CSC (codigo de seguranca do contribuinte) da NFC-e na configuracao fiscal');
    const id = String(Number(cscId));
    if (Number(tpEmis) !== 9) {
      const seq = `${chave}|2|${amb}|${id}`;
      qr = `${url}${seq}|${sha1Hex(seq + csc).toUpperCase()}`;
    } else {
      const digVal = (xmlAssinado.match(/<DigestValue>([^<]+)<\/DigestValue>/) || [])[1] || '';
      const digHex = Buffer.from(digVal, 'utf8').toString('hex');
      const seq = `${chave}|2|${amb}|${dia}|${n2(vNF)}|${digHex}|${id}`;
      qr = `${url}${seq}|${sha1Hex(seq + csc).toUpperCase()}`;
    }
  } else {
    if (Number(tpEmis) !== 9) {
      qr = `${url}${chave}|3|${amb}`;
    } else {
      const doc = so(dest?.doc);
      const tpId = doc.length === 14 ? 1 : doc.length === 11 ? 2 : '';
      const seq = `${chave}|3|${amb}|${dia}|${n2(vNF)}|${tpId}|${doc}`;
      qr = `${url}${seq}|${assinarTexto(seq, cert.keyPem)}`;
    }
  }

  const urlChave = urlConsultaChave(uf, ambiente);
  const supl = `<infNFeSupl><qrCode>${qr.replace(/&/g, '&amp;')}</qrCode><urlChave>${urlChave}</urlChave></infNFeSupl>`;
  return { xml: xmlAssinado.replace('<Signature', supl + '<Signature'), qrCode: qr, urlChave };
}

export function sha1Hex(s) { return crypto.createHash('sha1').update(s, 'utf8').digest('hex'); }
export function sha1Base64(s) { return crypto.createHash('sha1').update(s, 'utf8').digest('base64'); }
