import React, { useState } from 'react';
import { UFS, buscarCep, docValido, so } from './tabelas';

// Formulario do destinatario da NF-e (modelo 55).
export const destVazio = {
  doc: '', nome: '', ie: '', indIEDest: 9, email: '',
  endereco: { cep: '', logradouro: '', numero: '', complemento: '', bairro: '', municipio: '', cod_municipio: '', uf: '', telefone: '' },
  consumidorFinal: true, presenca: 1, difal: { aliqInterna: '', fcp: '' },
};

export function validarDestinatario(d) {
  if (!docValido(d.doc)) return 'CPF/CNPJ do destinatario invalido';
  if (!String(d.nome || '').trim()) return 'Informe o nome do destinatario';
  const e = d.endereco || {};
  if (!e.logradouro || !e.bairro || !e.municipio || !e.uf) return 'Endereco do destinatario incompleto';
  if (so(e.cod_municipio).length !== 7) return 'Falta o codigo IBGE do municipio (busque pelo CEP)';
  if (Number(d.indIEDest) === 1 && !so(d.ie)) return 'Contribuinte de ICMS precisa da inscricao estadual';
  return null;
}

export default function Destinatario({ valor, onChange, ufEmitente, regimeNormal }) {
  const [buscando, setBuscando] = useState(false);
  const d = valor || destVazio;
  const set = (campo, v) => onChange({ ...d, [campo]: v });
  const setEnd = (campo, v) => onChange({ ...d, endereco: { ...d.endereco, [campo]: v } });
  const pj = so(d.doc).length === 14;
  const interestadual = d.endereco?.uf && ufEmitente && d.endereco.uf !== ufEmitente;

  async function cep(v) {
    setEnd('cep', v);
    if (so(v).length !== 8) return;
    setBuscando(true);
    const r = await buscarCep(v);
    setBuscando(false);
    if (r) onChange({ ...d, endereco: { ...d.endereco, cep: v, ...Object.fromEntries(Object.entries(r).filter(([, x]) => x)) } });
  }

  return (
    <div className="fiscal-dest">
      <div className="form-row">
        <div className="form-group"><label>CPF ou CNPJ *</label>
          <input value={d.doc} onChange={e => set('doc', e.target.value)} placeholder="Somente numeros" autoFocus />
          {so(d.doc).length >= 11 && !docValido(d.doc) && <small className="text-danger">Documento invalido</small>}
        </div>
        <div className="form-group" style={{ flex: 2 }}><label>Nome / Razao social *</label>
          <input value={d.nome} onChange={e => set('nome', e.target.value)} />
        </div>
      </div>

      <div className="form-row">
        <div className="form-group"><label>Contribuinte de ICMS?</label>
          <select value={d.indIEDest} onChange={e => set('indIEDest', Number(e.target.value))}>
            <option value={9}>Nao contribuinte (pessoa fisica, ONG, etc.)</option>
            {pj && <option value={1}>Contribuinte com inscricao estadual</option>}
            {pj && <option value={2}>Contribuinte isento de IE</option>}
          </select>
        </div>
        {Number(d.indIEDest) === 1 && (
          <div className="form-group"><label>Inscricao estadual *</label>
            <input value={d.ie} onChange={e => set('ie', e.target.value)} />
          </div>
        )}
        <div className="form-group"><label>E-mail (recebe o XML)</label>
          <input type="email" value={d.email} onChange={e => set('email', e.target.value)} />
        </div>
      </div>

      <div className="form-row">
        <div className="form-group"><label>CEP {buscando && <small>buscando...</small>}</label>
          <input value={d.endereco.cep} onChange={e => cep(e.target.value)} placeholder="00000000" />
        </div>
        <div className="form-group" style={{ flex: 2 }}><label>Rua *</label>
          <input value={d.endereco.logradouro} onChange={e => setEnd('logradouro', e.target.value)} />
        </div>
        <div className="form-group"><label>Numero *</label>
          <input value={d.endereco.numero} onChange={e => setEnd('numero', e.target.value)} placeholder="SN" />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group"><label>Complemento</label>
          <input value={d.endereco.complemento} onChange={e => setEnd('complemento', e.target.value)} />
        </div>
        <div className="form-group"><label>Bairro *</label>
          <input value={d.endereco.bairro} onChange={e => setEnd('bairro', e.target.value)} />
        </div>
        <div className="form-group"><label>Telefone</label>
          <input value={d.endereco.telefone} onChange={e => setEnd('telefone', e.target.value)} />
        </div>
      </div>
      <div className="form-row">
        <div className="form-group" style={{ flex: 2 }}><label>Municipio *</label>
          <input value={d.endereco.municipio} onChange={e => setEnd('municipio', e.target.value)} />
        </div>
        <div className="form-group"><label>Cod. IBGE *</label>
          <input value={d.endereco.cod_municipio} onChange={e => setEnd('cod_municipio', e.target.value)} placeholder="7 digitos" />
        </div>
        <div className="form-group"><label>UF *</label>
          <select value={d.endereco.uf} onChange={e => setEnd('uf', e.target.value)}>
            <option value="">--</option>
            {UFS.map(u => <option key={u}>{u}</option>)}
          </select>
        </div>
      </div>

      <div className="form-row">
        <div className="form-group"><label>Como foi a venda?</label>
          <select value={d.presenca} onChange={e => set('presenca', Number(e.target.value))}>
            <option value={1}>Presencial (na loja)</option>
            <option value={2}>Pela internet</option>
            <option value={3}>Por telefone</option>
            <option value={4}>Entrega em domicilio</option>
            <option value={9}>Outros</option>
          </select>
        </div>
        <label className="loja-switch" style={{ alignSelf: 'flex-end', marginBottom: '0.6rem' }}>
          <input type="checkbox" checked={d.consumidorFinal !== false} onChange={e => set('consumidorFinal', e.target.checked)} />
          <span>Consumidor final (nao vai revender)</span>
        </label>
      </div>

      {regimeNormal && interestadual && d.consumidorFinal !== false && Number(d.indIEDest) === 9 && (
        <div className="fiscal-aviso">
          <strong>Venda para outro estado (DIFAL).</strong> O sistema calcula o ICMS do estado de destino.
          <div className="form-row" style={{ marginTop: '0.5rem' }}>
            <div className="form-group"><label>Aliquota interna de {d.endereco.uf} (%)</label>
              <input type="number" step="0.01" value={d.difal?.aliqInterna || ''} placeholder="padrao da tabela"
                onChange={e => set('difal', { ...d.difal, aliqInterna: e.target.value })} />
            </div>
            <div className="form-group"><label>FCP de {d.endereco.uf} (%)</label>
              <input type="number" step="0.01" value={d.difal?.fcp || ''} placeholder="0"
                onChange={e => set('difal', { ...d.difal, fcp: e.target.value })} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Converte o formulario no formato que a API espera.
export function destParaApi(d) {
  return {
    dest: {
      doc: so(d.doc), nome: d.nome, ie: so(d.ie), indIEDest: Number(d.indIEDest), email: d.email,
      endereco: { ...d.endereco, cep: so(d.endereco.cep), cod_municipio: so(d.endereco.cod_municipio) },
    },
    consumidorFinal: d.consumidorFinal !== false,
    presenca: Number(d.presenca) || 1,
    difal: d.difal && (d.difal.aliqInterna || d.difal.fcp) ? { aliqInterna: Number(d.difal.aliqInterna) || undefined, fcp: Number(d.difal.fcp) || 0 } : undefined,
  };
}
