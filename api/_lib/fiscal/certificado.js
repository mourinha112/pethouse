// Certificado A1 (.pfx) e cofre dos segredos fiscais.
//
// O .pfx, a senha dele e os tokens (CSC, CSRT) ficam no banco CIFRADOS com
// AES-256-GCM. A chave vem da variavel de ambiente FISCAL_CHAVE, que fica so
// na Vercel: quem ler o banco sozinho nao consegue usar o certificado.
//
// O .pfx e aberto com node-forge (JS puro) porque muitos certificados A1
// vendidos no Brasil usam RC2/3DES, que o OpenSSL 3 do Node recusa abrir.

import crypto from 'crypto';
import forge from 'node-forge';
import { ErroFiscal, so } from './util.js';

function chaveCofre() {
  const segredo = process.env.FISCAL_CHAVE;
  if (!segredo || segredo.length < 16) {
    throw new ErroFiscal('Falta a variavel FISCAL_CHAVE no servidor (minimo 16 caracteres). Configure na Vercel e faca o redeploy.');
  }
  return crypto.createHash('sha256').update(segredo).digest();
}

export function cifrar(texto) {
  if (texto === null || texto === undefined || texto === '') return null;
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chaveCofre(), iv);
  const dados = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), dados.toString('base64')].join(':');
}

export function decifrar(guardado) {
  if (!guardado) return null;
  const [ver, iv, tagAuth, dados] = String(guardado).split(':');
  if (ver !== 'v1') throw new ErroFiscal('Segredo fiscal em formato desconhecido');
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', chaveCofre(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tagAuth, 'base64'));
    return Buffer.concat([d.update(Buffer.from(dados, 'base64')), d.final()]).toString('utf8');
  } catch (_) {
    throw new ErroFiscal('Nao consegui abrir os dados fiscais guardados. A FISCAL_CHAVE mudou? Envie o certificado de novo.');
  }
}

// Abre o .pfx (base64) e devolve chave, certificado e dados do titular.
export function abrirPfx(pfxBase64, senha) {
  let p12;
  try {
    const der = forge.util.decode64(String(pfxBase64).replace(/^data:[^,]*,/, ''));
    const asn1 = forge.asn1.fromDer(der);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha || '');
  } catch (e) {
    const msg = /password|MAC|Invalid/i.test(String(e.message)) ? 'Senha do certificado incorreta' : 'Arquivo nao parece um certificado A1 (.pfx/.p12)';
    throw new ErroFiscal(msg);
  }

  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const certs = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  if (!chaves.length || !certs.length) throw new ErroFiscal('O .pfx nao tem chave privada e certificado');

  const chave = chaves[0].key;
  // O certificado do titular e o que bate com a chave privada (o .pfx pode
  // trazer a cadeia da AC junto).
  const modulo = chave.n.toString(16);
  const certBag = certs.find(b => b.cert && b.cert.publicKey && b.cert.publicKey.n && b.cert.publicKey.n.toString(16) === modulo) || certs[0];
  const cert = certBag.cert;

  const cn = (cert.subject.getField('CN') || {}).value || '';
  // CN padrao ICP-Brasil: "RAZAO SOCIAL:12345678000199"
  const doc = (cn.match(/:(\d{11,14})$/) || [])[1] || so(cn).slice(-14);
  const cadeia = certs.filter(b => b !== certBag).map(b => forge.pki.certificateToPem(b.cert));

  return {
    keyPem: forge.pki.privateKeyToPem(chave),
    certPem: forge.pki.certificateToPem(cert),
    cadeiaPem: cadeia,
    certBase64: forge.util.encode64(forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes()),
    titular: cn.replace(/:\d+$/, ''),
    documento: doc,
    validoDe: cert.validity.notBefore.toISOString(),
    validoAte: cert.validity.notAfter.toISOString(),
  };
}

// Carrega o certificado guardado na configuracao.
export function certificadoDaConfig(cfg) {
  if (!cfg?.cert_pfx_enc) throw new ErroFiscal('Nenhum certificado digital enviado. Va em Notas fiscais > Configuracao.');
  const c = abrirPfx(decifrar(cfg.cert_pfx_enc), decifrar(cfg.cert_senha_enc) || '');
  if (new Date(c.validoAte) < new Date()) throw new ErroFiscal(`Certificado digital vencido em ${new Date(c.validoAte).toLocaleDateString('pt-BR')}`);
  return c;
}

// Assinatura RSA-SHA1 simples (usada no QR Code v3 off-line).
export function assinarTexto(texto, keyPem) {
  return crypto.createSign('RSA-SHA1').update(texto, 'utf8').sign(keyPem, 'base64');
}
