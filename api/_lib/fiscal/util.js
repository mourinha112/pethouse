// Utilitarios do modulo fiscal: codigos de UF, fuso, numeros e texto no
// formato que a SEFAZ aceita.

export const UF_CODIGO = {
  RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22,
  CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32,
  RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53,
};

// Fuso de cada UF (sem horario de verao desde 2019).
const FUSO = { AC: '-05:00', AM: '-04:00', RR: '-04:00', RO: '-04:00', MT: '-04:00', MS: '-04:00' };
export function fusoDaUF(uf) { return FUSO[uf] || '-03:00'; }

// Data/hora no formato AAAA-MM-DDThh:mm:ssTZD, no fuso da UF do emitente.
export function dataHoraSefaz(uf, quando = new Date()) {
  const fuso = fusoDaUF(uf);
  const sinal = fuso[0] === '-' ? -1 : 1;
  const [h, m] = fuso.slice(1).split(':').map(Number);
  const local = new Date(quando.getTime() + sinal * (h * 60 + m) * 60000);
  return local.toISOString().slice(0, 19) + fuso;
}

export const so = (v) => String(v ?? '').replace(/\D/g, '');

// Tira acento e caracteres que a SEFAZ costuma rejeitar.
export function limpo(v, max) {
  let s = String(v ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (max) s = s.slice(0, max);
  return s;
}

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// Texto limpo e escapado, pronto para entrar numa tag.
export const txt = (v, max) => esc(limpo(v, max));

export const r2 = (n) => Math.round((Number(n) || 0) * 100 + Number.EPSILON) / 100;
export const n2 = (n) => r2(n).toFixed(2);
export const n4 = (n) => (Math.round((Number(n) || 0) * 10000) / 10000).toFixed(4);

// Valor unitario com ate 10 casas (minimo 2).
export function n10(n) {
  let s = (Number(n) || 0).toFixed(10).replace(/0+$/, '');
  if (s.endsWith('.')) s += '00';
  const dec = s.split('.')[1] || '';
  if (dec.length < 2) s = s.split('.')[0] + '.' + dec.padEnd(2, '0');
  return s;
}

// Monta uma tag so se tiver valor.
export function tag(nome, valor) {
  if (valor === undefined || valor === null || valor === '') return '';
  return `<${nome}>${valor}</${nome}>`;
}

// Digito verificador da chave de acesso (modulo 11).
export function dvChave(chave43) {
  let peso = 2, soma = 0;
  for (let i = chave43.length - 1; i >= 0; i--) {
    soma += Number(chave43[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

export function montarChave({ cUF, aamm, cnpj, modelo, serie, numero, tpEmis, cNF }) {
  const base = String(cUF).padStart(2, '0') + aamm + so(cnpj).padStart(14, '0') +
    String(modelo).padStart(2, '0') + String(serie).padStart(3, '0') +
    String(numero).padStart(9, '0') + String(tpEmis) + String(cNF).padStart(8, '0');
  const dv = dvChave(base);
  return { chave: base + dv, dv };
}

// Codigo numerico da chave: 8 digitos aleatorios, diferente do numero da nota.
export function codigoNumerico(numero) {
  let c;
  do { c = String(Math.floor(Math.random() * 1e8)).padStart(8, '0'); }
  while (Number(c) === Number(numero) || /^(\d)\1{7}$/.test(c));
  return c;
}

// Pega o texto da primeira ocorrencia de uma tag.
export function pegar(xml, nome) {
  const m = String(xml || '').match(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${nome}>`));
  return m ? m[1] : null;
}

// Pega o bloco inteiro (com a tag) da primeira ocorrencia.
export function bloco(xml, nome) {
  const m = String(xml || '').match(new RegExp(`<(?:\\w+:)?${nome}[\\s>][\\s\\S]*?</(?:\\w+:)?${nome}>`));
  return m ? m[0] : null;
}

export function blocos(xml, nome) {
  return String(xml || '').match(new RegExp(`<(?:\\w+:)?${nome}[\\s>][\\s\\S]*?</(?:\\w+:)?${nome}>`, 'g')) || [];
}

export class ErroFiscal extends Error {
  constructor(msg, extra = {}) { super(msg); this.extra = extra; this.fiscal = true; }
}
