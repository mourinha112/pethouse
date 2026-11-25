import React, { useEffect, useState } from 'react';
import { FileText, AlertTriangle } from 'lucide-react';
import Loading from '../components/Loading';
import { carregarFiscal } from '../fiscal/useFiscal';
import NotasFiscais from '../fiscal/NotasFiscais';
import ConfigFiscal from '../fiscal/ConfigFiscal';
import TributacaoProdutos from '../fiscal/TributacaoProdutos';
import '../fiscal/fiscal.css';

// O que falta para conseguir emitir, em ordem.
function pendencias(cfg) {
  const p = [];
  if (!cfg.cofre_ok) p.push('Criar a variavel FISCAL_CHAVE na Vercel');
  if (!cfg.cnpj || !cfg.razao_social || !cfg.cod_municipio || !cfg.uf) p.push('Preencher os dados do emitente');
  if (!cfg.tem_certificado) p.push('Enviar o certificado digital A1');
  const amb = Number(cfg.ambiente) === 1 ? 'producao' : 'homologacao';
  if (!cfg[`tem_csc_${amb}`] || !cfg[`csc_id_${amb}`]) p.push(`Cadastrar o CSC de ${amb} (para NFC-e)`);
  if (!cfg.ativo) p.push('Ligar a emissao fiscal');
  return p;
}

export default function Fiscal() {
  const [cfg, setCfg] = useState(null);
  const [aba, setAba] = useState('notas');

  useEffect(() => { carregarFiscal(true).then(c => { setCfg(c); if (c.instalado && !c.ativo) setAba('config'); }); }, []);

  if (!cfg) return <Loading />;

  if (!cfg.instalado) {
    return (
      <div className="page page-wide">
        <h1 className="page-title"><FileText size={24} /> Notas fiscais</h1>
        <div className="fiscal-aviso fiscal-aviso-erro">
          <AlertTriangle size={16} /> O modulo fiscal ainda nao foi instalado no banco. No Supabase, abra o SQL Editor,
          cole o arquivo <code>supabase/migrations/006_fiscal.sql</code> e clique em Run. Depois recarregue esta pagina.
        </div>
      </div>
    );
  }

  const falta = pendencias(cfg);

  return (
    <div className="page page-wide">
      <div className="page-header">
        <h1 className="page-title"><FileText size={24} /> Notas fiscais</h1>
        <span className="fiscal-badge" style={Number(cfg.ambiente) === 1 ? { background: '#e6f5ea', color: '#1b7f3b' } : { background: '#fff3e0', color: '#a15c00' }}>
          {cfg.ativo ? (Number(cfg.ambiente) === 1 ? 'Producao' : 'Homologacao (teste)') : 'Desligada'}
        </span>
      </div>

      {falta.length > 0 && (
        <div className="fiscal-aviso">
          <strong>Para comecar a emitir:</strong>
          <ol style={{ margin: '0.35rem 0 0 1.2rem' }}>{falta.map(f => <li key={f}>{f}</li>)}</ol>
        </div>
      )}

      <div className="tabs">
        <button className={`tab ${aba === 'notas' ? 'active' : ''}`} onClick={() => setAba('notas')}>Notas emitidas</button>
        <button className={`tab ${aba === 'produtos' ? 'active' : ''}`} onClick={() => setAba('produtos')}>Tributacao dos produtos</button>
        <button className={`tab ${aba === 'config' ? 'active' : ''}`} onClick={() => setAba('config')}>Configuracao</button>
      </div>

      {aba === 'notas' && <NotasFiscais cfg={cfg} />}
      {aba === 'produtos' && <TributacaoProdutos cfg={cfg} />}
      {aba === 'config' && <ConfigFiscal inicial={cfg} onSalvo={setCfg} />}
    </div>
  );
}
