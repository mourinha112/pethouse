// Tabelas fiscais usadas nas telas (listas de escolha e sugestoes).

export const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO'];

export const CRTS = [
  { value: 4, label: 'MEI - Microempreendedor Individual' },
  { value: 1, label: 'Simples Nacional' },
  { value: 2, label: 'Simples Nacional - excesso de sublimite' },
  { value: 3, label: 'Regime Normal (Lucro Presumido ou Real)' },
];

export const usaCSOSN = (crt) => [1, 4].includes(Number(crt));

export const CSOSN = [
  { value: '102', label: '102 - Tributada pelo Simples sem credito (mais comum)' },
  { value: '101', label: '101 - Tributada pelo Simples com credito' },
  { value: '103', label: '103 - Isencao do ICMS no Simples (faixa de receita)' },
  { value: '300', label: '300 - Imune' },
  { value: '400', label: '400 - Nao tributada' },
  { value: '500', label: '500 - ICMS ja cobrado por substituicao (ST)' },
  { value: '900', label: '900 - Outros' },
];

export const CST_ICMS = [
  { value: '00', label: '00 - Tributada integralmente' },
  { value: '20', label: '20 - Com reducao de base de calculo' },
  { value: '40', label: '40 - Isenta' },
  { value: '41', label: '41 - Nao tributada' },
  { value: '50', label: '50 - Suspensao' },
  { value: '51', label: '51 - Diferimento' },
  { value: '60', label: '60 - ICMS ja cobrado por substituicao (ST)' },
  { value: '90', label: '90 - Outras' },
];

export const CST_PIS = [
  { value: '01', label: '01 - Tributavel (aliquota basica)' },
  { value: '02', label: '02 - Tributavel (aliquota diferenciada)' },
  { value: '04', label: '04 - Monofasica (revenda a aliquota zero)' },
  { value: '06', label: '06 - Aliquota zero' },
  { value: '07', label: '07 - Isenta' },
  { value: '08', label: '08 - Sem incidencia' },
  { value: '09', label: '09 - Suspensao' },
  { value: '49', label: '49 - Outras operacoes de saida (Simples/MEI)' },
  { value: '99', label: '99 - Outras operacoes' },
];

export const ORIGENS = [
  { value: 0, label: '0 - Nacional' },
  { value: 1, label: '1 - Estrangeira, importacao direta' },
  { value: 2, label: '2 - Estrangeira, comprada no mercado interno' },
  { value: 3, label: '3 - Nacional com mais de 40% importado' },
  { value: 4, label: '4 - Nacional, processo produtivo basico' },
  { value: 5, label: '5 - Nacional com ate 40% importado' },
  { value: 6, label: '6 - Estrangeira sem similar (CAMEX), importacao direta' },
  { value: 7, label: '7 - Estrangeira sem similar (CAMEX), mercado interno' },
  { value: 8, label: '8 - Nacional com mais de 70% importado' },
];

export const CFOPS = [
  { value: '5102', label: '5102 - Venda de mercadoria (dentro do estado)' },
  { value: '5405', label: '5405 - Venda com ST ja recolhida (dentro do estado)' },
  { value: '5101', label: '5101 - Venda de producao propria (dentro do estado)' },
  { value: '6102', label: '6102 - Venda de mercadoria (outro estado)' },
  { value: '6404', label: '6404 - Venda com ST ja recolhida (outro estado)' },
  { value: '6108', label: '6108 - Venda a nao contribuinte (outro estado)' },
];

// Sugestao de NCM por categoria do PDV. E SO PONTO DE PARTIDA:
// o contador confirma, porque NCM errado gera multa.
export const SUGESTAO_CATEGORIA = {
  racao: { ncm: '23091000', cest: '2200100', nota: 'Racao para caes e gatos (2309.10.00). CEST 22.001.00 se houver ST no seu estado.' },
  sache: { ncm: '23091000', cest: '2200100', nota: 'Alimento umido para caes e gatos (2309.10.00).' },
  comida_aves: { ncm: '23099090', nota: 'Outras preparacoes para alimentacao animal (2309.90.90). Alpiste puro e 1008.30.90.' },
  medicamento: { ncm: '30049099', nota: 'Medicamento veterinario (3004.90.99). Antipulgas/carrapaticida costuma ser 3808.91.99.' },
  coleira: { ncm: '42010090', nota: 'Coleiras e artigos de correeiro para animais (4201.00.90).' },
  roupinha: { ncm: '63079090', nota: 'Artigos texteis confeccionados (6307.90.90).' },
  acessorio: { ncm: '39269090', nota: 'Generico de plastico (3926.90.90). Confira item a item: comedouro, brinquedo e cama mudam.' },
  higiene: { ncm: '33079000', nota: 'Shampoo/perfumaria para animais (3307.90.00).' },
  outros: { ncm: '', nota: 'Defina item a item.' },
};

export const CATEGORIAS = [
  { value: 'racao', label: 'Racao' },
  { value: 'sache', label: 'Sache' },
  { value: 'medicamento', label: 'Medicamento' },
  { value: 'coleira', label: 'Coleira' },
  { value: 'roupinha', label: 'Roupinha' },
  { value: 'comida_aves', label: 'Comida (aves)' },
  { value: 'acessorio', label: 'Acessorio' },
  { value: 'higiene', label: 'Higiene' },
  { value: 'outros', label: 'Outros' },
];

export const STATUS = {
  autorizada: { label: 'Autorizada', cor: '#1b7f3b', fundo: '#e6f5ea' },
  contingencia: { label: 'Contingencia', cor: '#a15c00', fundo: '#fff3e0' },
  processando: { label: 'Processando', cor: '#1565c0', fundo: '#e3f2fd' },
  rejeitada: { label: 'Rejeitada', cor: '#b60100', fundo: '#fce8e8' },
  denegada: { label: 'Denegada', cor: '#7a0000', fundo: '#fbdada' },
  erro: { label: 'Erro', cor: '#b60100', fundo: '#fce8e8' },
  cancelada: { label: 'Cancelada', cor: '#555', fundo: '#eee' },
};

export const so = (v) => String(v ?? '').replace(/\D/g, '');

export function formatarDoc(v) {
  const d = so(v);
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  return d;
}

export function cpfValido(v) {
  const c = so(v);
  if (c.length !== 11 || /^(\d)\1+$/.test(c)) return false;
  for (const t of [9, 10]) {
    let s = 0;
    for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i);
    if (((s * 10) % 11) % 10 !== Number(c[t])) return false;
  }
  return true;
}

export function cnpjValido(v) {
  const c = so(v);
  if (c.length !== 14 || /^(\d)\1+$/.test(c)) return false;
  const calc = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const s = pesos.reduce((a, p, i) => a + Number(c[i]) * p, 0);
    const r = s % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

export const docValido = (v) => (so(v).length === 11 ? cpfValido(v) : cnpjValido(v));

// Endereco pelo CEP (ViaCEP traz o codigo IBGE do municipio).
export async function buscarCep(cep) {
  const d = so(cep);
  if (d.length !== 8) return null;
  try {
    const r = await fetch(`https://viacep.com.br/ws/${d}/json/`);
    const j = await r.json();
    if (j.erro) return null;
    return { logradouro: j.logradouro || '', bairro: j.bairro || '', municipio: j.localidade || '', uf: j.uf || '', cod_municipio: j.ibge || '', complemento: j.complemento || '' };
  } catch (_) { return null; }
}
