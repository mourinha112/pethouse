// DANFE da NFC-e (bobina 80mm) e da NF-e (A4), montados a partir do XML.
// Funciona para reimpressao: basta ter o XML guardado.

import QRCode from 'qrcode';
import JsBarcode from 'jsbarcode';

const TPAG_NOME = {
  '01': 'Dinheiro', '02': 'Cheque', '03': 'Cartao de Credito', '04': 'Cartao de Debito', '05': 'Credito Loja',
  '10': 'Vale Alimentacao', '11': 'Vale Refeicao', '12': 'Vale Presente', '13': 'Vale Combustivel',
  '15': 'Boleto', '16': 'Deposito', '17': 'PIX', '18': 'Transferencia', '19': 'Fidelidade', '20': 'PIX',
  '90': 'Sem pagamento', '99': 'Outros',
};

const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qtd = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const chaveFmt = (c) => String(c || '').replace(/(\d{4})(?=\d)/g, '$1 ');
const docFmt = (d) => {
  d = String(d || '');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return d;
};
const dataHora = (s) => {
  if (!s) return '';
  const d = new Date(s);
  return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR');
};

export function lerNota(xml) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const um = (pai, nome) => (pai ? pai.getElementsByTagName(nome)[0] : null);
  const t = (pai, nome) => um(pai, nome)?.textContent ?? '';
  const inf = um(doc, 'infNFe');
  if (!inf) throw new Error('XML sem infNFe');
  const ide = um(inf, 'ide'), emit = um(inf, 'emit'), dest = um(inf, 'dest');
  const ender = um(emit, 'enderEmit');
  const tot = um(inf, 'ICMSTot');
  const prot = um(doc, 'infProt');
  const supl = um(doc, 'infNFeSupl');

  const itens = [...inf.getElementsByTagName('det')].map(det => {
    const p = um(det, 'prod');
    const icms = um(det, 'ICMS')?.firstElementChild;
    return {
      codigo: t(p, 'cProd'), descricao: t(p, 'xProd'), ncm: t(p, 'NCM'), cfop: t(p, 'CFOP'),
      un: t(p, 'uCom'), qtd: Number(t(p, 'qCom')), vUn: Number(t(p, 'vUnCom')), vProd: Number(t(p, 'vProd')),
      vDesc: Number(t(p, 'vDesc') || 0),
      cst: icms ? (t(icms, 'orig') + (t(icms, 'CSOSN') || t(icms, 'CST'))) : '',
      vBC: Number(t(icms, 'vBC') || 0), vICMS: Number(t(icms, 'vICMS') || 0), pICMS: Number(t(icms, 'pICMS') || 0),
    };
  });
  const pags = [...inf.getElementsByTagName('detPag')].map(p => ({ tPag: t(p, 'tPag'), vPag: Number(t(p, 'vPag')) }));
  const enderD = um(dest, 'enderDest');

  return {
    chave: inf.getAttribute('Id').slice(3),
    modelo: t(ide, 'mod'), serie: t(ide, 'serie'), numero: t(ide, 'nNF'), dhEmi: t(ide, 'dhEmi'), natOp: t(ide, 'natOp'),
    tpAmb: t(ide, 'tpAmb'), tpEmis: t(ide, 'tpEmis'), tpNF: t(ide, 'tpNF'),
    emit: {
      cnpj: t(emit, 'CNPJ'), nome: t(emit, 'xNome'), fantasia: t(emit, 'xFant'), ie: t(emit, 'IE'),
      endereco: `${t(ender, 'xLgr')}, ${t(ender, 'nro')}${t(ender, 'xCpl') ? ' ' + t(ender, 'xCpl') : ''} - ${t(ender, 'xBairro')}`,
      cidade: `${t(ender, 'xMun')} - ${t(ender, 'UF')}`, cep: t(ender, 'CEP'), fone: t(ender, 'fone'),
    },
    dest: dest ? {
      doc: t(dest, 'CNPJ') || t(dest, 'CPF'), nome: t(dest, 'xNome'), ie: t(dest, 'IE'),
      endereco: enderD ? `${t(enderD, 'xLgr')}, ${t(enderD, 'nro')}${t(enderD, 'xCpl') ? ' ' + t(enderD, 'xCpl') : ''}` : '',
      bairro: t(enderD, 'xBairro'), cidade: t(enderD, 'xMun'), uf: t(enderD, 'UF'), cep: t(enderD, 'CEP'), fone: t(enderD, 'fone'),
    } : null,
    itens,
    tot: {
      vProd: Number(t(tot, 'vProd')), vDesc: Number(t(tot, 'vDesc')), vNF: Number(t(tot, 'vNF')), vBC: Number(t(tot, 'vBC')),
      vICMS: Number(t(tot, 'vICMS')), vTotTrib: Number(t(tot, 'vTotTrib') || 0), vFrete: Number(t(tot, 'vFrete') || 0),
      vSeg: Number(t(tot, 'vSeg') || 0), vOutro: Number(t(tot, 'vOutro') || 0), vIPI: Number(t(tot, 'vIPI') || 0),
      vPIS: Number(t(tot, 'vPIS') || 0), vCOFINS: Number(t(tot, 'vCOFINS') || 0), vBCST: Number(t(tot, 'vBCST') || 0), vST: Number(t(tot, 'vST') || 0),
      vICMSUFDest: Number(t(tot, 'vICMSUFDest') || 0), vFCPUFDest: Number(t(tot, 'vFCPUFDest') || 0),
    },
    pags, troco: Number(t(inf, 'vTroco') || 0),
    protocolo: t(prot, 'nProt'), dhRecbto: t(prot, 'dhRecbto'),
    qrCode: t(supl, 'qrCode'), urlChave: t(supl, 'urlChave'),
    infCpl: t(inf, 'infCpl'),
  };
}

function abrirJanela(html, largura) {
  const win = window.open('', '_blank', `width=${largura},height=800`);
  if (!win) throw new Error('O navegador bloqueou a janela de impressao. Libere pop-ups para este site.');
  win.document.write(html.replace('</body>', '<script>window.onload=function(){setTimeout(function(){window.focus();window.print();},200)}<\/script></body>'));
  win.document.close();
  return win;
}

// ------------------------------------------------------------ NFC-e 80mm

export async function htmlNFCe(xml, { cancelada = false } = {}) {
  const n = lerNota(xml);
  const qr = n.qrCode ? await QRCode.toDataURL(n.qrCode, { margin: 0, width: 220, errorCorrectionLevel: 'M' }) : '';
  const homolog = n.tpAmb === '2';
  const offline = n.tpEmis === '9';
  const itens = n.itens.map((i, k) => `
    <tr><td colspan="4" class="desc">${k + 1} ${esc(i.codigo)} ${esc(i.descricao)}</td></tr>
    <tr class="sub"><td>${qtd(i.qtd)} ${esc(i.un)}</td><td>x ${moeda(i.vUn)}</td><td></td><td class="r">${moeda(i.vProd)}</td></tr>`).join('');
  const pags = n.pags.map(p => `<div class="row"><span>${TPAG_NOME[p.tPag] || 'Outros'}</span><span>${moeda(p.vPag)}</span></div>`).join('');

  return `<!doctype html><html><head><meta charset="utf-8"><title>NFC-e ${n.numero}</title>
<style>
  @page { size: 80mm auto; margin: 2mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10px; width: 72mm; margin: 0 auto; color: #000; }
  .c { text-align: center; } .r { text-align: right; } .b { font-weight: bold; }
  .line { border-top: 1px dashed #000; margin: 4px 0; }
  .row { display: flex; justify-content: space-between; }
  table { width: 100%; border-collapse: collapse; } td { padding: 0; vertical-align: top; }
  .desc { padding-top: 2px; } .sub td { font-size: 9.5px; }
  .aviso { border: 1px solid #000; padding: 3px; margin: 4px 0; font-weight: bold; text-align: center; }
  .qr { display: block; margin: 4px auto; width: 34mm; height: 34mm; }
  .chave { font-family: 'Courier New', monospace; font-size: 9.5px; word-break: break-all; }
  .cancel { font-size: 16px; font-weight: bold; text-align: center; border: 2px solid #000; padding: 4px; margin: 4px 0; }
</style></head><body>
  <div class="c b">${esc(n.emit.fantasia || n.emit.nome)}</div>
  <div class="c">${esc(n.emit.nome)}</div>
  <div class="c">CNPJ: ${docFmt(n.emit.cnpj)} &nbsp; IE: ${esc(n.emit.ie)}</div>
  <div class="c">${esc(n.emit.endereco)}<br>${esc(n.emit.cidade)}</div>
  <div class="line"></div>
  <div class="c b">Documento Auxiliar da Nota Fiscal de Consumidor Eletronica</div>
  ${cancelada ? '<div class="cancel">NFC-e CANCELADA</div>' : ''}
  ${homolog ? '<div class="aviso">EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL</div>' : ''}
  ${offline ? '<div class="aviso">EMITIDA EM CONTINGENCIA<br>Pendente de autorizacao</div>' : ''}
  <div class="line"></div>
  <table>
    <tr class="sub b"><td>Qtde Un</td><td>Vl Unit</td><td></td><td class="r">Vl Total</td></tr>
    ${itens}
  </table>
  <div class="line"></div>
  <div class="row"><span>Qtde. total de itens</span><span>${n.itens.length}</span></div>
  <div class="row"><span>Valor total R$</span><span>${moeda(n.tot.vProd)}</span></div>
  ${n.tot.vDesc > 0 ? `<div class="row"><span>Descontos R$</span><span>-${moeda(n.tot.vDesc)}</span></div>` : ''}
  <div class="row b" style="font-size:12px"><span>Valor a Pagar R$</span><span>${moeda(n.tot.vNF)}</span></div>
  <div class="row b"><span>FORMA PAGAMENTO</span><span>VALOR PAGO R$</span></div>
  ${pags}
  ${n.troco > 0 ? `<div class="row"><span>Troco R$</span><span>${moeda(n.troco)}</span></div>` : ''}
  <div class="line"></div>
  <div class="c b">Consulte pela Chave de Acesso em</div>
  <div class="c">${esc(n.urlChave)}</div>
  <div class="c chave">${chaveFmt(n.chave)}</div>
  <div class="line"></div>
  <div class="c">${n.dest?.doc ? `CONSUMIDOR - ${n.dest.doc.length === 14 ? 'CNPJ' : 'CPF'} ${docFmt(n.dest.doc)}${n.dest.nome && !homolog ? ' - ' + esc(n.dest.nome) : ''}` : 'CONSUMIDOR NAO IDENTIFICADO'}</div>
  <div class="line"></div>
  <div class="c b">NFC-e n. ${n.numero} Serie ${n.serie} ${dataHora(n.dhEmi)}</div>
  ${n.protocolo ? `<div class="c">Protocolo de autorizacao: ${n.protocolo}<br>Data de autorizacao: ${dataHora(n.dhRecbto)}</div>` : ''}
  ${qr ? `<img class="qr" src="${qr}" alt="QR Code">` : ''}
  ${n.tot.vTotTrib > 0 ? `<div class="c">Tributos Totais Incidentes (Lei Federal 12.741/2012): R$ ${moeda(n.tot.vTotTrib)}</div>` : ''}
  ${n.infCpl ? `<div class="line"></div><div class="c">${esc(n.infCpl)}</div>` : ''}
</body></html>`;
}

export async function imprimirNFCe(xml, opcoes) {
  return abrirJanela(await htmlNFCe(xml, opcoes), 340);
}

// ------------------------------------------------------------ NF-e A4

function barras(chave) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, chave, { format: 'CODE128C', displayValue: false, height: 42, width: 1.1, margin: 0 });
  return svg.outerHTML;
}

export function htmlNFe(xml, { cancelada = false } = {}) {
  const n = lerNota(xml);
  const homolog = n.tpAmb === '2';
  const cont = ['6', '7'].includes(n.tpEmis);
  const linhas = n.itens.map(i => `<tr>
    <td>${esc(i.codigo)}</td><td class="l">${esc(i.descricao)}</td><td>${esc(i.ncm)}</td><td>${esc(i.cst)}</td><td>${esc(i.cfop)}</td>
    <td>${esc(i.un)}</td><td class="r">${qtd(i.qtd)}</td><td class="r">${moeda(i.vUn)}</td><td class="r">${moeda(i.vDesc)}</td>
    <td class="r">${moeda(i.vProd - i.vDesc)}</td><td class="r">${moeda(i.vBC)}</td><td class="r">${moeda(i.vICMS)}</td><td class="r">${i.pICMS ? moeda(i.pICMS) : ''}</td></tr>`).join('');
  const campo = (rot, val, cls = '') => `<div class="cp ${cls}"><span>${rot}</span><b>${val ?? ''}</b></div>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>DANFE ${n.numero}</title>
<style>
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 8px; color: #000; margin: 0; }
  .box { border: 1px solid #000; }
  .grid { display: flex; } .grid > * { border-right: 1px solid #000; } .grid > *:last-child { border-right: 0; }
  .cp { padding: 2px 3px; min-height: 22px; border-bottom: 1px solid #000; flex: 1; }
  .cp span { display: block; font-size: 6.5px; text-transform: uppercase; }
  .cp b { font-size: 9px; font-weight: normal; }
  .tit { font-size: 7.5px; font-weight: bold; margin: 5px 0 1px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; } th, td { border: 1px solid #000; padding: 1px 2px; text-align: center; }
  th { font-size: 6.5px; } td.l { text-align: left; } td.r { text-align: right; }
  .danfe { text-align: center; padding: 4px; width: 32mm; }
  .danfe h1 { font-size: 15px; margin: 0; }
  .marca { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 46px; color: rgba(0,0,0,.12); transform: rotate(-25deg); font-weight: bold; }
</style></head><body>
  ${homolog ? '<div class="marca">SEM VALOR FISCAL<br>HOMOLOGACAO</div>' : ''}
  ${cancelada ? '<div class="marca" style="top:55%">CANCELADA</div>' : ''}
  <div class="box grid" style="margin-bottom:4px">
    <div class="cp" style="flex:4">RECEBEMOS DE ${esc(n.emit.nome)} OS PRODUTOS CONSTANTES DA NOTA FISCAL INDICADA AO LADO</div>
    <div class="cp" style="flex:1"><span>NF-e</span><b>N. ${n.numero}<br>Serie ${n.serie}</b></div>
  </div>
  <div class="box grid">
    <div style="flex:3;padding:4px"><div style="font-size:12px;font-weight:bold">${esc(n.emit.nome)}</div>
      <div>${esc(n.emit.endereco)}</div><div>${esc(n.emit.cidade)} - CEP ${esc(n.emit.cep)}</div><div>Fone: ${esc(n.emit.fone)}</div></div>
    <div class="danfe"><h1>DANFE</h1><div>Documento Auxiliar da Nota Fiscal Eletronica</div>
      <div style="margin:3px 0">0 - Entrada<br>1 - Saida &nbsp;<b style="border:1px solid #000;padding:0 4px">${n.tpNF}</b></div>
      <div><b>N. ${n.numero}</b><br>Serie ${n.serie}<br>Folha 1/1</div></div>
    <div style="flex:3;padding:4px">${barras(n.chave)}
      <div class="cp" style="border:0"><span>Chave de acesso</span><b>${chaveFmt(n.chave)}</b></div>
      <div style="text-align:center">Consulta de autenticidade no portal nacional da NF-e www.nfe.fazenda.gov.br/portal ou no site da Sefaz Autorizadora</div></div>
  </div>
  <div class="box grid">
    ${campo('Natureza da operacao', esc(n.natOp), '')}
    ${campo(cont ? 'Emitida em contingencia SVC' : 'Protocolo de autorizacao de uso', n.protocolo ? `${n.protocolo} - ${dataHora(n.dhRecbto)}` : 'Pendente')}
  </div>
  <div class="box grid">${campo('Inscricao estadual', esc(n.emit.ie))}${campo('CNPJ', docFmt(n.emit.cnpj))}</div>

  <div class="tit">Destinatario / Remetente</div>
  <div class="box">
    <div class="grid">${campo('Nome / Razao social', esc(n.dest?.nome))}${campo('CNPJ / CPF', docFmt(n.dest?.doc))}${campo('Data da emissao', new Date(n.dhEmi).toLocaleDateString('pt-BR'))}</div>
    <div class="grid">${campo('Endereco', esc(n.dest?.endereco))}${campo('Bairro', esc(n.dest?.bairro))}${campo('CEP', esc(n.dest?.cep))}</div>
    <div class="grid">${campo('Municipio', esc(n.dest?.cidade))}${campo('UF', esc(n.dest?.uf))}${campo('Fone', esc(n.dest?.fone))}${campo('Inscricao estadual', esc(n.dest?.ie))}</div>
  </div>

  <div class="tit">Calculo do imposto</div>
  <div class="box">
    <div class="grid">${campo('Base de calc. ICMS', moeda(n.tot.vBC))}${campo('Valor do ICMS', moeda(n.tot.vICMS))}${campo('Base calc. ICMS ST', moeda(n.tot.vBCST))}${campo('Valor ICMS ST', moeda(n.tot.vST))}${campo('ICMS UF destino', moeda(n.tot.vICMSUFDest))}${campo('Valor total dos produtos', moeda(n.tot.vProd))}</div>
    <div class="grid">${campo('Valor do frete', moeda(n.tot.vFrete))}${campo('Valor do seguro', moeda(n.tot.vSeg))}${campo('Desconto', moeda(n.tot.vDesc))}${campo('Outras despesas', moeda(n.tot.vOutro))}${campo('Valor do IPI', moeda(n.tot.vIPI))}${campo('Valor total da nota', `<b style="font-size:11px;font-weight:bold">${moeda(n.tot.vNF)}</b>`)}</div>
  </div>

  <div class="tit">Transportador / Volumes transportados</div>
  <div class="box grid">${campo('Modalidade do frete', '9 - Sem ocorrencia de transporte')}${campo('Razao social', '')}${campo('Placa', '')}</div>

  <div class="tit">Dados dos produtos / servicos</div>
  <table>
    <thead><tr><th>Codigo</th><th>Descricao</th><th>NCM</th><th>CST/CSOSN</th><th>CFOP</th><th>Un</th><th>Qtd</th><th>Vl unit</th><th>Desc</th><th>Vl liquido</th><th>BC ICMS</th><th>Vl ICMS</th><th>Aliq</th></tr></thead>
    <tbody>${linhas}</tbody>
  </table>

  <div class="tit">Dados adicionais</div>
  <div class="box" style="min-height:60px;padding:3px">
    ${n.tot.vTotTrib > 0 ? `Valor aproximado dos tributos: R$ ${moeda(n.tot.vTotTrib)} (Lei 12.741/2012). ` : ''}${esc(n.infCpl)}
  </div>
</body></html>`;
}

export function imprimirNFe(xml, opcoes) {
  return abrirJanela(htmlNFe(xml, opcoes), 900);
}

export async function imprimirDanfe(xml, opcoes) {
  const modelo = (xml.match(/<mod>(\d+)<\/mod>/) || [])[1];
  return modelo === '65' ? imprimirNFCe(xml, opcoes) : imprimirNFe(xml, opcoes);
}

export function baixarArquivo(nome, conteudo, tipo = 'application/xml') {
  const blob = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
