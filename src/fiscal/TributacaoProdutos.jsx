import React, { useEffect, useMemo, useState } from 'react';
import api from '../api';
import { useToast } from '../components/Toast';
import { Save, Wand2, CheckSquare } from 'lucide-react';
import { CATEGORIAS, SUGESTAO_CATEGORIA, CSOSN, CST_ICMS, CFOPS, ORIGENS, usaCSOSN, so } from './tabelas';
import { erroApi } from './useFiscal';
import { combina, textoDoProduto } from '../lib/busca';

// Tributacao por categoria (vale para todos os produtos dela) e ajuste
// produto a produto (sobrepoe a categoria).

function LinhaCategoria({ cat, valor, crt, onSalvar }) {
  const [v, setV] = useState(valor || {});
  useEffect(() => { setV(valor || {}); }, [valor]);
  const sug = SUGESTAO_CATEGORIA[cat.value] || {};
  const set = (k, x) => setV(o => ({ ...o, [k]: x }));
  return (
    <tr>
      <td><strong>{cat.label}</strong><div className="fiscal-dica">{sug.nota}</div></td>
      <td><input className="fiscal-in" value={v.ncm || ''} onChange={e => set('ncm', so(e.target.value).slice(0, 8))} placeholder={sug.ncm || 'NCM'} /></td>
      <td><input className="fiscal-in" value={v.cest || ''} onChange={e => set('cest', so(e.target.value).slice(0, 7))} placeholder={sug.cest || ''} /></td>
      <td>
        {usaCSOSN(crt) ? (
          <select className="fiscal-in" value={v.csosn || ''} onChange={e => set('csosn', e.target.value)}>
            <option value="">padrao</option>{CSOSN.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
          </select>
        ) : (
          <select className="fiscal-in" value={v.cst_icms || ''} onChange={e => set('cst_icms', e.target.value)}>
            <option value="">padrao</option>{CST_ICMS.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
          </select>
        )}
      </td>
      <td>
        <select className="fiscal-in" value={v.cfop_interno || ''} onChange={e => set('cfop_interno', e.target.value)}>
          <option value="">padrao</option>{CFOPS.filter(c => c.value.startsWith('5')).map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
        </select>
      </td>
      <td><input className="fiscal-in" type="number" step="0.01" value={v.aliq_ibpt ?? ''} onChange={e => set('aliq_ibpt', e.target.value)} placeholder="padrao" /></td>
      <td className="table-actions">
        {sug.ncm && !v.ncm && <button type="button" className="btn-icon" title="Usar sugestao" onClick={() => setV(o => ({ ...o, ncm: sug.ncm, cest: o.cest || '' }))}><Wand2 size={16} /></button>}
        <button type="button" className="btn-icon btn-edit" title="Salvar" onClick={() => onSalvar(cat.value, v)}><Save size={16} /></button>
      </td>
    </tr>
  );
}

export default function TributacaoProdutos({ cfg }) {
  const toast = useToast();
  const [produtos, setProdutos] = useState([]);
  const [porProduto, setPorProduto] = useState({});
  const [porCategoria, setPorCategoria] = useState({});
  const [busca, setBusca] = useState('');
  const [soSemNcm, setSoSemNcm] = useState(false);
  const [filtroCat, setFiltroCat] = useState('');
  const [marcados, setMarcados] = useState(new Set());
  const [lote, setLote] = useState({ ncm: '', cest: '', csosn: '', cst_icms: '', cfop_interno: '', origem: '' });
  const [edicao, setEdicao] = useState({});
  const crt = Number(cfg?.crt) || 1;

  async function carregar() {
    try {
      const [p, fp, fc] = await Promise.all([api.get('/products'), api.get('/fiscal/produtos'), api.get('/fiscal/categorias')]);
      setProdutos(Array.isArray(p.data) ? p.data : []);
      setPorProduto(Object.fromEntries((fp.data || []).map(x => [x.product_id, x])));
      setPorCategoria(Object.fromEntries((fc.data || []).map(x => [x.categoria, x])));
    } catch (err) { toast.error(erroApi(err)); }
  }
  useEffect(() => { carregar(); }, []);

  const ncmEfetivo = (p) => porProduto[p.id]?.ncm || porCategoria[p.categoria || 'racao']?.ncm || '';

  const lista = useMemo(() => produtos.filter(p => {
    if (busca && !combina(textoDoProduto(p), busca)) return false;
    if (filtroCat && (p.categoria || 'racao') !== filtroCat) return false;
    if (soSemNcm && ncmEfetivo(p).length === 8) return false;
    return true;
  }), [produtos, busca, filtroCat, soSemNcm, porProduto, porCategoria]);

  const semNcm = produtos.filter(p => ncmEfetivo(p).length !== 8).length;

  async function salvarCategoria(categoria, v) {
    try {
      const { data } = await api.put(`/fiscal/categorias/${categoria}`, v);
      setPorCategoria(o => ({ ...o, [categoria]: data }));
      toast.success('Categoria salva');
    } catch (err) { toast.error(erroApi(err)); }
  }

  async function salvarProduto(id) {
    const v = edicao[id];
    if (!v) return;
    try {
      const { data } = await api.put(`/fiscal/produtos/${id}`, v);
      setPorProduto(o => ({ ...o, [id]: data }));
      setEdicao(o => { const n = { ...o }; delete n[id]; return n; });
    } catch (err) { toast.error(erroApi(err)); }
  }

  async function aplicarLote() {
    if (!marcados.size) { toast.error('Marque os produtos'); return; }
    const campos = Object.fromEntries(Object.entries(lote).filter(([, v]) => v !== ''));
    if (!Object.keys(campos).length) { toast.error('Preencha pelo menos um campo para aplicar'); return; }
    try {
      await api.post('/fiscal/produtos/lote', { ids: [...marcados], campos });
      toast.success(`${marcados.size} produtos atualizados`);
      setMarcados(new Set());
      carregar();
    } catch (err) { toast.error(erroApi(err)); }
  }

  const editar = (id, k, v) => setEdicao(o => ({ ...o, [id]: { ...(o[id] || porProduto[id] || {}), [k]: v } }));
  const valorEd = (id, k) => (edicao[id]?.[k] ?? porProduto[id]?.[k] ?? '');
  const todosMarcados = lista.length > 0 && lista.every(p => marcados.has(p.id));

  return (
    <div>
      <div className="dashboard-section">
        <h2>Por categoria</h2>
        <p className="fiscal-dica">O que estiver aqui vale para todos os produtos da categoria. Os codigos sugeridos sao ponto de partida: confirme com o contador.</p>
        <div className="table-container">
          <table className="data-table fiscal-tabela">
            <thead><tr><th>Categoria</th><th>NCM</th><th>CEST</th><th>{usaCSOSN(crt) ? 'CSOSN' : 'CST'}</th><th>CFOP</th><th>IBPT %</th><th></th></tr></thead>
            <tbody>{CATEGORIAS.map(c => <LinhaCategoria key={c.value} cat={c} crt={crt} valor={porCategoria[c.value]} onSalvar={salvarCategoria} />)}</tbody>
          </table>
        </div>
      </div>

      <div className="dashboard-section">
        <h2>Produto a produto {semNcm > 0 && <span className="fiscal-badge" style={{ background: '#fce8e8', color: '#b60100' }}>{semNcm} sem NCM</span>}</h2>
        <div className="products-filters">
          <input className="filter-input" placeholder="Buscar produto..." value={busca} onChange={e => setBusca(e.target.value)} />
          <select className="filter-select" value={filtroCat} onChange={e => setFiltroCat(e.target.value)}>
            <option value="">Todas as categorias</option>{CATEGORIAS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <label className="loja-switch"><input type="checkbox" checked={soSemNcm} onChange={e => setSoSemNcm(e.target.checked)} /><span>So os sem NCM</span></label>
        </div>

        {marcados.size > 0 && (
          <div className="fiscal-lote">
            <strong><CheckSquare size={16} /> {marcados.size} marcados - aplicar:</strong>
            <input className="fiscal-in" placeholder="NCM" value={lote.ncm} onChange={e => setLote({ ...lote, ncm: so(e.target.value).slice(0, 8) })} />
            <input className="fiscal-in" placeholder="CEST" value={lote.cest} onChange={e => setLote({ ...lote, cest: so(e.target.value).slice(0, 7) })} />
            {usaCSOSN(crt) ? (
              <select className="fiscal-in" value={lote.csosn} onChange={e => setLote({ ...lote, csosn: e.target.value })}>
                <option value="">CSOSN</option>{CSOSN.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            ) : (
              <select className="fiscal-in" value={lote.cst_icms} onChange={e => setLote({ ...lote, cst_icms: e.target.value })}>
                <option value="">CST ICMS</option>{CST_ICMS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            )}
            <select className="fiscal-in" value={lote.cfop_interno} onChange={e => setLote({ ...lote, cfop_interno: e.target.value })}>
              <option value="">CFOP</option>{CFOPS.filter(c => c.value.startsWith('5')).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
            <select className="fiscal-in" value={lote.origem} onChange={e => setLote({ ...lote, origem: e.target.value })}>
              <option value="">Origem</option>{ORIGENS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <button type="button" className="btn btn-primary btn-sm" onClick={aplicarLote}>Aplicar</button>
          </div>
        )}

        <div className="table-container">
          <table className="data-table fiscal-tabela">
            <thead><tr>
              <th><input type="checkbox" checked={todosMarcados} onChange={e => setMarcados(e.target.checked ? new Set(lista.map(p => p.id)) : new Set())} /></th>
              <th>Produto</th><th>NCM</th><th>Cod. barras (GTIN)</th><th>CEST</th><th>{usaCSOSN(crt) ? 'CSOSN' : 'CST'}</th><th>Origem</th><th></th>
            </tr></thead>
            <tbody>
              {lista.slice(0, 400).map(p => {
                const herdado = porCategoria[p.categoria || 'racao']?.ncm;
                const ncm = valorEd(p.id, 'ncm');
                const sujo = !!edicao[p.id];
                return (
                  <tr key={p.id} className={ncmEfetivo(p).length !== 8 && !ncm ? 'row-danger' : ''}>
                    <td><input type="checkbox" checked={marcados.has(p.id)} onChange={e => setMarcados(s => { const n = new Set(s); e.target.checked ? n.add(p.id) : n.delete(p.id); return n; })} /></td>
                    <td><strong>{p.nome}</strong><div className="fiscal-dica">{p.marca} {p.categoria ? `- ${p.categoria}` : ''}</div></td>
                    <td><input className="fiscal-in" value={ncm} placeholder={herdado ? `${herdado} (categoria)` : 'NCM'} onChange={e => editar(p.id, 'ncm', so(e.target.value).slice(0, 8))} /></td>
                    <td><input className="fiscal-in" value={valorEd(p.id, 'gtin')} placeholder="SEM GTIN" onChange={e => editar(p.id, 'gtin', so(e.target.value).slice(0, 14))} /></td>
                    <td><input className="fiscal-in" value={valorEd(p.id, 'cest')} onChange={e => editar(p.id, 'cest', so(e.target.value).slice(0, 7))} /></td>
                    <td>
                      {usaCSOSN(crt) ? (
                        <select className="fiscal-in" value={valorEd(p.id, 'csosn')} onChange={e => editar(p.id, 'csosn', e.target.value)}>
                          <option value="">categoria</option>{CSOSN.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
                        </select>
                      ) : (
                        <select className="fiscal-in" value={valorEd(p.id, 'cst_icms')} onChange={e => editar(p.id, 'cst_icms', e.target.value)}>
                          <option value="">categoria</option>{CST_ICMS.map(c => <option key={c.value} value={c.value}>{c.value}</option>)}
                        </select>
                      )}
                    </td>
                    <td>
                      <select className="fiscal-in" value={valorEd(p.id, 'origem')} onChange={e => editar(p.id, 'origem', e.target.value)}>
                        <option value="">0</option>{ORIGENS.map(o => <option key={o.value} value={o.value}>{o.value}</option>)}
                      </select>
                    </td>
                    <td>{sujo && <button type="button" className="btn btn-primary btn-sm" onClick={() => salvarProduto(p.id)}><Save size={14} /></button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lista.length > 400 && <div className="fiscal-dica" style={{ padding: '0.5rem' }}>Mostrando 400 de {lista.length}. Use a busca para achar o resto.</div>}
        </div>
      </div>
    </div>
  );
}
