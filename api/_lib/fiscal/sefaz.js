// Conversa com os webservices da SEFAZ (SOAP 1.2 + TLS com o certificado A1).
//
// As URLs de todos os estados estao em sefaz-urls.json, gerado a partir das
// tabelas do projeto open source sped-nfe (nfephp-org). Para atualizar:
// baixe storage/wsnfe_4.00_mod55.xml, wsnfe_4.00_mod65.xml,
// autorizadores.json e uri_consulta_nfce.json e rode o conversor de novo.

import https from 'https';
import { createRequire } from 'module';
import { ErroFiscal } from './util.js';

const require = createRequire(import.meta.url);
const TABELA = require('./sefaz-urls.json');

// Contingencia SVC de cada UF para NF-e (modelo 55).
const SVC = {
  AM: 'SVCRS', BA: 'SVCRS', GO: 'SVCRS', MA: 'SVCRS', MS: 'SVCRS', MT: 'SVCRS',
  PE: 'SVCRS', PR: 'SVCRS',
};
export function svcDaUF(uf) { return SVC[uf] || 'SVCAN'; }

// Quem autoriza a nota daquela UF (o proprio estado ou um sefaz virtual).
export function autorizador(modelo, uf, tpEmis = 1) {
  if (String(modelo) === '55' && (tpEmis === 6 || tpEmis === 7)) return tpEmis === 6 ? 'SVCAN' : 'SVCRS';
  return TABELA.autorizadores[String(modelo)][uf] || 'SVRS';
}

export function servico(modelo, uf, ambiente, nome, tpEmis = 1) {
  const aut = autorizador(modelo, uf, tpEmis);
  const s = TABELA.ws[String(modelo)]?.[aut]?.[String(ambiente)]?.[nome];
  if (!s || !s.url) throw new ErroFiscal(`Servico ${nome} nao encontrado para ${uf} (modelo ${modelo}, autorizador ${aut})`);
  return s;
}

export function urlQrCode(uf, ambiente) {
  const q = TABELA.qr[uf]?.[String(ambiente)];
  if (!q) throw new ErroFiscal(`URL do QR Code da NFC-e nao encontrada para ${uf}`);
  return q;
}

export function urlConsultaChave(uf, ambiente) {
  return TABELA.urlChave[String(ambiente)]?.[uf] || TABELA.urlChave['1']?.[uf] || '';
}

function postar(url, corpo, cert, acao, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      method: 'POST',
      key: cert.keyPem,
      cert: [cert.certPem, ...(cert.cadeiaPem || [])].join('\n'),
      // Os servidores da SEFAZ usam a cadeia ICP-Brasil, que nao vem no Node.
      // A autenticacao que importa aqui e a do NOSSO certificado (TLS mutuo).
      rejectUnauthorized: false,
      headers: {
        'Content-Type': `application/soap+xml; charset=utf-8; action="${acao}"`,
        'Content-Length': Buffer.byteLength(corpo),
      },
      timeout: timeoutMs,
    }, (res) => {
      const partes = [];
      res.on('data', (c) => partes.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(partes).toString('utf8') }));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('Tempo esgotado esperando a SEFAZ'), { code: 'ETIMEDOUT' })));
    req.on('error', reject);
    req.write(corpo);
    req.end();
  });
}

// Envia o XML (ja assinado quando precisa) e devolve o conteudo de
// nfeResultMsg. Erro de rede vira ErroFiscal com rede=true, para o chamador
// decidir se entra em contingencia.
export async function chamar({ modelo, uf, ambiente, nome, xml, cert, tpEmis = 1, timeoutMs = 30000 }) {
  const s = servico(modelo, uf, ambiente, nome, tpEmis);
  const ns = `http://www.portalfiscal.inf.br/nfe/wsdl/${s.operation}`;
  const corpoXml = String(xml).replace(/^<\?xml[^>]*\?>/, '');
  const envelope = '<?xml version="1.0" encoding="utf-8"?>' +
    '<soap12:Envelope xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">' +
    `<soap12:Body><nfeDadosMsg xmlns="${ns}">${corpoXml}</nfeDadosMsg></soap12:Body></soap12:Envelope>`;

  let r;
  try {
    r = await postar(s.url, envelope, cert, `${ns}/${s.method}`, timeoutMs);
  } catch (e) {
    // Handshake recusado = problema no certificado, nao queda de rede.
    if (e.code === 'EPROTO' || /alert|handshake|certificate/i.test(e.message)) {
      throw new ErroFiscal('A SEFAZ recusou a conexao com este certificado. Confira se e um e-CNPJ A1 ICP-Brasil valido.', { rede: false });
    }
    throw new ErroFiscal(`Sem resposta da SEFAZ (${e.code || e.message})`, { rede: true });
  }
  if (r.status === 403) {
    throw new ErroFiscal('A SEFAZ recusou o certificado digital (HTTP 403). Precisa ser e-CNPJ A1 ICP-Brasil valido e do mesmo CNPJ do emitente.', { rede: false, http: 403 });
  }
  const m = r.body.match(/<(?:\w+:)?nfeResultMsg[^>]*>([\s\S]*)<\/(?:\w+:)?nfeResultMsg>/);
  if (!m) {
    const falha = (r.body.match(/<(?:\w+:)?(?:Text|faultstring)[^>]*>([^<]*)</) || [])[1];
    throw new ErroFiscal(`SEFAZ respondeu HTTP ${r.status}${falha ? ': ' + falha : ''}`, { rede: r.status >= 500, http: r.status });
  }
  return m[1];
}
