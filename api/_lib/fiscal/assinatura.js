// Assinatura XML (XMLDSig) no padrao da SEFAZ: RSA-SHA1, C14N, enveloped,
// referencia ao Id da tag assinada e o certificado dentro de X509Data.

import { SignedXml } from 'xml-crypto';
import { ErroFiscal } from './util.js';

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';

// tag = nome do elemento com atributo Id (infNFe, infEvento, infInut).
// A assinatura entra logo depois dele, como irma.
export function assinarXml(xml, tag, cert) {
  try {
    const sig = new SignedXml({
      privateKey: cert.keyPem,
      publicCert: cert.certPem,
      signatureAlgorithm: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
      canonicalizationAlgorithm: C14N,
      getKeyInfoContent: () => `<X509Data><X509Certificate>${cert.certBase64}</X509Certificate></X509Data>`,
    });
    sig.addReference({
      xpath: `//*[local-name(.)='${tag}']`,
      transforms: [ENVELOPED, C14N],
      digestAlgorithm: 'http://www.w3.org/2000/09/xmldsig#sha1',
    });
    sig.computeSignature(xml, {
      location: { reference: `//*[local-name(.)='${tag}']`, action: 'after' },
    });
    return sig.getSignedXml();
  } catch (e) {
    throw new ErroFiscal('Falha ao assinar o XML: ' + e.message);
  }
}
