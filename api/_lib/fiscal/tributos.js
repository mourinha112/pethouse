// Calculo dos impostos de cada item, por regime tributario (CRT):
//   1 = Simples Nacional, 2 = Simples com excesso de sublimite,
//   3 = Regime Normal (Lucro Presumido ou Real), 4 = MEI.
//
// O que NAO e calculado aqui (o sistema recusa com mensagem clara):
// ICMS-ST como substituto (CSOSN 201/202/203, CST 10/30/70) e PIS/COFINS
// por quantidade. Sao operacoes de industria/distribuidor, nao de varejo.

import { ErroFiscal, n2, n4, r2, tag } from './util.js';

const SUL_SUDESTE = ['SP', 'RJ', 'MG', 'PR', 'SC', 'RS'];

// Aliquota interestadual: 4% importado; 7% saindo do S/SE (menos ES) para
// N/NE/CO/ES; 12% no resto.
export function aliquotaInterestadual(ufOrigem, ufDestino, origemMercadoria) {
  if ([1, 2, 3, 8].includes(Number(origemMercadoria))) return 4;
  if (SUL_SUDESTE.includes(ufOrigem) && !SUL_SUDESTE.includes(ufDestino)) return 7;
  return 12;
}

// Aliquota modal interna de cada UF (referencia 2026, sem FCP).
// E so o valor sugerido para o DIFAL; o contador pode trocar na emissao.
export const ALIQ_INTERNA = {
  AC: 19, AL: 20.5, AM: 20, AP: 18, BA: 20.5, CE: 20, DF: 20, ES: 17, GO: 19,
  MA: 23, MG: 18, MS: 17, MT: 17, PA: 19, PB: 20, PE: 20.5, PI: 22.5, PR: 19.5,
  RJ: 20, RN: 20, RO: 19.5, RR: 20, RS: 17, SC: 17, SE: 20, SP: 18, TO: 20,
};

export const usaCSOSN = (crt) => [1, 4].includes(Number(crt));
export const pisDoSimples = (crt) => [1, 2, 4].includes(Number(crt));

// Junta produto > categoria > padrao da configuracao.
export function regraEfetiva(cfg, porProduto, porCategoria) {
  const crt = Number(cfg.crt) || 1;
  const pega = (campo, padrao) => {
    for (const fonte of [porProduto, porCategoria]) {
      const v = fonte?.[campo];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return padrao;
  };
  const normal = !pisDoSimples(crt);
  const presumido = cfg.regime_normal_tipo !== 'real';
  return {
    ncm: String(pega('ncm', '')).replace(/\D/g, ''),
    cest: String(pega('cest', '')).replace(/\D/g, ''),
    cbenef: String(pega('cbenef', '')).trim(),
    cfop_interno: String(pega('cfop_interno', cfg.cfop_padrao || '5102')),
    cfop_interestadual: String(pega('cfop_interestadual', '6102')),
    origem: Number(pega('origem', 0)) || 0,
    csosn: String(pega('csosn', cfg.csosn_padrao || '102')),
    cst_icms: String(pega('cst_icms', cfg.cst_icms_padrao || '00')).padStart(2, '0'),
    aliq_icms: Number(pega('aliq_icms', cfg.aliq_icms_padrao ?? 0)) || 0,
    reducao_bc: Number(pega('reducao_bc', 0)) || 0,
    cst_pis: String(pega('cst_pis', cfg.cst_pis_padrao || (normal ? '01' : '49'))).padStart(2, '0'),
    aliq_pis: Number(pega('aliq_pis', cfg.aliq_pis_padrao ?? (normal ? (presumido ? 0.65 : 1.65) : 0))) || 0,
    cst_cofins: String(pega('cst_cofins', cfg.cst_cofins_padrao || (normal ? '01' : '49'))).padStart(2, '0'),
    aliq_cofins: Number(pega('aliq_cofins', cfg.aliq_cofins_padrao ?? (normal ? (presumido ? 3 : 7.6) : 0))) || 0,
    aliq_ibpt: Number(pega('aliq_ibpt', cfg.aliq_ibpt_padrao ?? 0)) || 0,
    gtin: String(pega('gtin', '')).replace(/\D/g, ''),
  };
}

function grupoICMSSN(regra, base, cfg) {
  const orig = `<orig>${regra.origem}</orig>`;
  const c = regra.csosn;
  if (c === '101') {
    const p = Number(cfg.aliq_credito_sn) || 0;
    return { xml: `<ICMSSN101>${orig}<CSOSN>101</CSOSN><pCredSN>${n2(p)}</pCredSN><vCredICMSSN>${n2(base * p / 100)}</vCredICMSSN></ICMSSN101>`, vBC: 0, vICMS: 0 };
  }
  if (['102', '103', '300', '400'].includes(c)) return { xml: `<ICMSSN102>${orig}<CSOSN>${c}</CSOSN></ICMSSN102>`, vBC: 0, vICMS: 0 };
  if (c === '500') return { xml: `<ICMSSN500>${orig}<CSOSN>500</CSOSN></ICMSSN500>`, vBC: 0, vICMS: 0 };
  if (c === '900') {
    if (regra.aliq_icms > 0) {
      const vBC = r2(base * (1 - regra.reducao_bc / 100));
      const vICMS = r2(vBC * regra.aliq_icms / 100);
      return {
        xml: `<ICMSSN900>${orig}<CSOSN>900</CSOSN><modBC>3</modBC><vBC>${n2(vBC)}</vBC>${regra.reducao_bc > 0 ? `<pRedBC>${n2(regra.reducao_bc)}</pRedBC>` : ''}<pICMS>${n2(regra.aliq_icms)}</pICMS><vICMS>${n2(vICMS)}</vICMS></ICMSSN900>`,
        vBC, vICMS,
      };
    }
    return { xml: `<ICMSSN900>${orig}<CSOSN>900</CSOSN></ICMSSN900>`, vBC: 0, vICMS: 0 };
  }
  throw new ErroFiscal(`CSOSN ${c} nao e suportado (exige calculo de ICMS-ST como substituto). Use 500 se o ICMS ja veio retido do fornecedor.`);
}

function grupoICMSNormal(regra, base, aliq) {
  const orig = `<orig>${regra.origem}</orig>`;
  const cst = regra.cst_icms;
  if (cst === '00') {
    const vICMS = r2(base * aliq / 100);
    return { xml: `<ICMS00>${orig}<CST>00</CST><modBC>3</modBC><vBC>${n2(base)}</vBC><pICMS>${n2(aliq)}</pICMS><vICMS>${n2(vICMS)}</vICMS></ICMS00>`, vBC: r2(base), vICMS };
  }
  if (cst === '20') {
    const vBC = r2(base * (1 - regra.reducao_bc / 100));
    const vICMS = r2(vBC * aliq / 100);
    return { xml: `<ICMS20>${orig}<CST>20</CST><modBC>3</modBC><pRedBC>${n2(regra.reducao_bc)}</pRedBC><vBC>${n2(vBC)}</vBC><pICMS>${n2(aliq)}</pICMS><vICMS>${n2(vICMS)}</vICMS></ICMS20>`, vBC, vICMS };
  }
  if (['40', '41', '50'].includes(cst)) return { xml: `<ICMS40>${orig}<CST>${cst}</CST></ICMS40>`, vBC: 0, vICMS: 0 };
  if (cst === '51') return { xml: `<ICMS51>${orig}<CST>51</CST></ICMS51>`, vBC: 0, vICMS: 0 };
  if (cst === '60') return { xml: `<ICMS60>${orig}<CST>60</CST></ICMS60>`, vBC: 0, vICMS: 0 };
  if (cst === '90') {
    if (aliq > 0) {
      const vBC = r2(base * (1 - regra.reducao_bc / 100));
      const vICMS = r2(vBC * aliq / 100);
      return { xml: `<ICMS90>${orig}<CST>90</CST><modBC>3</modBC><vBC>${n2(vBC)}</vBC>${regra.reducao_bc > 0 ? `<pRedBC>${n2(regra.reducao_bc)}</pRedBC>` : ''}<pICMS>${n2(aliq)}</pICMS><vICMS>${n2(vICMS)}</vICMS></ICMS90>`, vBC, vICMS };
    }
    return { xml: `<ICMS90>${orig}<CST>90</CST></ICMS90>`, vBC: 0, vICMS: 0 };
  }
  throw new ErroFiscal(`CST de ICMS ${cst} nao e suportado (exige calculo de ICMS-ST como substituto). Use 60 se o ICMS ja veio retido.`);
}

function grupoPisCofins(tipo, cst, base, aliq) {
  const T = tipo; // 'PIS' ou 'COFINS'
  const p = `p${T}`, v = `v${T}`;
  if (['01', '02'].includes(cst)) {
    const val = r2(base * aliq / 100);
    return { xml: `<${T}><${T}Aliq><CST>${cst}</CST><vBC>${n2(base)}</vBC><${p}>${n4(aliq)}</${p}><${v}>${n2(val)}</${v}></${T}Aliq></${T}>`, valor: val };
  }
  if (['04', '05', '06', '07', '08', '09'].includes(cst)) return { xml: `<${T}><${T}NT><CST>${cst}</CST></${T}NT></${T}>`, valor: 0 };
  if (cst === '03') throw new ErroFiscal(`${T} por quantidade (CST 03) nao e suportado`);
  const n = Number(cst);
  if (n >= 49 && n <= 99) {
    const val = aliq > 0 ? r2(base * aliq / 100) : 0;
    return { xml: `<${T}><${T}Outr><CST>${cst}</CST><vBC>${n2(aliq > 0 ? base : 0)}</vBC><${p}>${n4(aliq)}</${p}><${v}>${n2(val)}</${v}></${T}Outr></${T}>`, valor: val };
  }
  throw new ErroFiscal(`CST de ${T} ${cst} invalido`);
}

// Impostos de um item. ctx: { cfg, interestadual, difal, ufDest, aliqInternaDest, fcpDest }
export function impostosDoItem(regra, vProd, vDesc, ctx) {
  const { cfg } = ctx;
  const crt = Number(cfg.crt) || 1;
  const base = r2(vProd - vDesc);

  let icms;
  let aliqUsada = regra.aliq_icms;
  if (usaCSOSN(crt)) {
    icms = grupoICMSSN(regra, base, cfg);
  } else {
    if (ctx.interestadual && ['00', '20', '90'].includes(regra.cst_icms)) {
      aliqUsada = aliquotaInterestadual(cfg.uf, ctx.ufDest, regra.origem);
    }
    icms = grupoICMSNormal(regra, base, aliqUsada);
  }

  // PIS/COFINS: no regime normal a base exclui o ICMS (STF, Tema 69),
  // a menos que a configuracao mande manter.
  const basePis = (!pisDoSimples(crt) && cfg.pis_exclui_icms !== false) ? r2(base - icms.vICMS) : base;
  const pis = grupoPisCofins('PIS', regra.cst_pis, basePis, regra.aliq_pis);
  const cofins = grupoPisCofins('COFINS', regra.cst_cofins, basePis, regra.aliq_cofins);

  // DIFAL (EC 87/2015): venda interestadual para consumidor final nao
  // contribuinte, so para quem nao e do Simples.
  let difal = null;
  if (ctx.difal && !pisDoSimples(crt)) {
    const pInter = aliquotaInterestadual(cfg.uf, ctx.ufDest, regra.origem);
    const pInterna = Number(ctx.aliqInternaDest) || ALIQ_INTERNA[ctx.ufDest] || 18;
    const pFcp = Number(ctx.fcpDest) || 0;
    const vICMSUFDest = r2(Math.max(0, base * (pInterna - pInter) / 100));
    const vFCPUFDest = r2(base * pFcp / 100);
    difal = {
      vICMSUFDest, vFCPUFDest,
      xml: `<ICMSUFDest><vBCUFDest>${n2(base)}</vBCUFDest>${pFcp > 0 ? `<vBCFCPUFDest>${n2(base)}</vBCFCPUFDest>` : ''}<pFCPUFDest>${n4(pFcp)}</pFCPUFDest><pICMSUFDest>${n4(pInterna)}</pICMSUFDest><pICMSInter>${n2(pInter)}</pICMSInter><pICMSInterPart>100.0000</pICMSInterPart><vFCPUFDest>${n2(vFCPUFDest)}</vFCPUFDest><vICMSUFDest>${n2(vICMSUFDest)}</vICMSUFDest><vICMSUFRemet>0.00</vICMSUFRemet></ICMSUFDest>`,
    };
  }

  const vTotTrib = regra.aliq_ibpt > 0 ? r2(base * regra.aliq_ibpt / 100) : 0;
  const xml = '<imposto>' + (vTotTrib > 0 ? tag('vTotTrib', n2(vTotTrib)) : '') +
    `<ICMS>${icms.xml}</ICMS>` + pis.xml + cofins.xml + (difal ? difal.xml : '') + '</imposto>';

  return {
    xml, vBC: icms.vBC, vICMS: icms.vICMS, vPIS: pis.valor, vCOFINS: cofins.valor, vTotTrib,
    vICMSUFDest: difal?.vICMSUFDest || 0, vFCPUFDest: difal?.vFCPUFDest || 0, temDifal: !!difal,
    codigoTributacao: usaCSOSN(crt) ? regra.csosn : regra.cst_icms, aliqICMS: icms.vICMS > 0 ? aliqUsada : 0,
  };
}
