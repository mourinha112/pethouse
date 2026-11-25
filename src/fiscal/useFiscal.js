import { useEffect, useState } from 'react';
import api from '../api';

// Configuracao fiscal publica (sem segredos), guardada em memoria para
// nao bater no servidor a cada tela.
let cache = null;
let promessa = null;
const ouvintes = new Set();

export async function carregarFiscal(forcar = false) {
  if (cache && !forcar) return cache;
  if (!promessa || forcar) {
    promessa = api.get('/fiscal/config')
      .then(r => r.data)
      .catch(() => ({ instalado: false, ativo: false }))
      .then(d => { cache = d; promessa = null; ouvintes.forEach(f => f(d)); return d; });
  }
  return promessa;
}

export function definirFiscal(d) {
  cache = d;
  ouvintes.forEach(f => f(d));
}

export function useFiscal() {
  const [cfg, setCfg] = useState(cache);
  useEffect(() => {
    ouvintes.add(setCfg);
    carregarFiscal().then(setCfg);
    return () => ouvintes.delete(setCfg);
  }, []);
  return cfg;
}

// Mensagem de erro legivel vinda da API.
export function erroApi(err) {
  const e = err?.response?.data?.error;
  if (typeof e === 'string') return e;
  if (err?.code === 'ECONNABORTED') return 'Demorou demais para responder. Confira em Notas fiscais se a nota saiu.';
  return e?.message || err?.message || 'Erro desconhecido';
}

// Emissao pode demorar (SEFAZ lenta): timeout maior que o padrao.
export const TEMPO_SEFAZ = { timeout: 120000 };
