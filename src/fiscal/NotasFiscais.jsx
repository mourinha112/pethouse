import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import api from '../api';
import { useToast } from '../components/Toast';
import { Printer, FileCode, RefreshCw, XCircle, Edit3, Send, Download, Search, X, Ban } from 'lucide-react';
import { STATUS, formatarDoc } from './tabelas';
import { erroApi, TEMPO_SEFAZ } from './useFiscal';
import { imprimirDanfe, baixarArquivo } from './danfe';

const hoje = () => new Date().toLocaleDateString('en-CA');
const inicioMes = () => { const d = new Date(); d.setDate(1); return d.toLocaleDateString('en-CA'); };
const moeda = (v) => `R$ ${Number(v || 0).toFixed(2)}`;

export function Selo({ status }) {
  const s = STATUS[status] || { label: status, cor: '#555', fundo: '#eee' };
  return <span className="fiscal-badge" style={{ color: s.cor, background: s.fundo }}>{s.label}</span>;
}

function Modal({ titulo, onFechar, children }) {
  return (
    <div className="modal-overlay" onClick={onFechar}>
      <div className="modal modal-small" onClick={e => e.stopPropagation()}>
        <div className="modal-header"><h2>{titulo}</h2><button className="btn-icon" onClick={onFechar}><X size={20} /></button></div>
        {children}
      </div>
    </div>
  );
}

export default function NotasFiscais({ cfg }) {
  const toast = useToast();
  const [notas, setNotas] = useState([]);
  const [filtro, setFiltro] = useState({ inicio: inicioMes(), fim: hoje(), modelo: '', status: '' });
  const [carregando, setCarregando] = useState(false);
  const [ocupado, setOcupado] = useState(null);
  const [acao, setAcao] = useState(null); // { tipo: 'cancelar'|'cce'|'detalhe', nota }
  const [texto, setTexto] = useState('');
  const [inut, setInut] = useState({ aberto: false, modelo: 65, numero_inicial: '', numero_final: '', justificativa: '' });
  const [inutilizacoes, setInutilizacoes] = useState([]);

  async function carregar() {
    setCarregando(true);
    try {
      const q = new URLSearchParams(Object.entries(filtro).filter(([, v]) => v)).toString();
      const { data } = await api.get(`/fiscal/documentos?${q}`);
      setNotas(data || []);
    } catch (err) { toast.error(erroApi(err)); }
    finally { setCarregando(false); }
  }
  async function carregarInut() {
    try { const { data } = await api.get('/fiscal/inutilizacoes'); setInutilizacoes(data || []); } catch (_) {}
  }
  useEffect(() => { carregar(); carregarInut(); }, []);

  const pendentes = notas.filter(n => n.status === 'contingencia').length;

  async function comXml(nota, fn) {
    const { data } = await api.get(`/fiscal/documentos/${nota.id}`);
    if (!data.xml) throw new Error('Essa nota nao tem XML (nao chegou a ser gerada)');
    return fn(data);
  }

  async function imprimir(nota) {
    try { await comXml(nota, d => imprimirDanfe(d.xml, { cancelada: d.status === 'cancelada' })); }
    catch (err) { toast.error(erroApi(err)); }
  }
  async function baixarXml(nota) {
    try { await comXml(nota, d => baixarArquivo(`${d.chave}-${d.modelo === 65 ? 'nfce' : 'nfe'}.xml`, d.xml)); }
    catch (err) { toast.error(erroApi(err)); }
  }
  async function executar(id, chamada, ok) {
    setOcupado(id);
    try { const r = await chamada(); toast.success(ok(r.data)); carregar(); return r.data; }
    catch (err) { toast.error(erroApi(err)); carregar(); return null; }
    finally { setOcupado(null); }
  }

  const consultar = (n) => executar(n.id, () => api.post(`/fiscal/documentos/${n.id}/consultar`, {}, TEMPO_SEFAZ), d => `SEFAZ: ${d.consulta?.cStat} - ${d.consulta?.motivo}`);
  const reenviar = (n) => executar(n.id, () => api.post(`/fiscal/documentos/${n.id}/reenviar`, {}, TEMPO_SEFAZ), d => `Nota ${d.documento?.numero}: ${STATUS[d.documento?.status]?.label || d.documento?.status}`);
  const transmitirPendentes = () => executar('cont', () => api.post('/fiscal/contingencia/transmitir', {}, TEMPO_SEFAZ), d => `${d.enviadas} de ${d.resultados.length} transmitidas`);

  async function confirmarAcao() {
    const { tipo, nota } = acao;
    const ok = await executar(nota.id,
      () => api.post(`/fiscal/documentos/${nota.id}/${tipo === 'cancelar' ? 'cancelar' : 'cce'}`, tipo === 'cancelar' ? { justificativa: texto } : { correcao: texto }, TEMPO_SEFAZ),
      d => tipo === 'cancelar' ? `Nota ${nota.numero} cancelada` : `Carta de correcao ${d.sequencia} registrada`);
    if (ok) { setAcao(null); setTexto(''); }
  }

  async function detalhe(nota) {
    try { const { data } = await api.get(`/fiscal/documentos/${nota.id}`); setAcao({ tipo: 'detalhe', nota: data }); }
    catch (err) { toast.error(erroApi(err)); }
  }

  async function pacoteContador() {
    setOcupado('zip');
    try {
      const { data } = await api.get(`/fiscal/xmls?inicio=${filtro.inicio}&fim=${filtro.fim}`, { timeout: 120000 });
      const arquivos = (data.arquivos || []).filter(a => a.ambiente !== 2 || Number(cfg?.ambiente) === 2);
      if (!arquivos.length) { toast.info('Nenhum XML no periodo'); return; }
      const zip = new JSZip();
      arquivos.forEach(a => zip.file(a.nome, a.xml));
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
      baixarArquivo(`xmls-${filtro.inicio}-a-${filtro.fim}.zip`, blob, 'application/zip');
      toast.success(`${data.resumo.notas} notas, ${data.resumo.eventos} eventos, ${data.resumo.inutilizacoes} inutilizacoes`);
    } catch (err) { toast.error(erroApi(err)); }
    finally { setOcupado(null); }
  }

  async function inutilizar(e) {
    e.preventDefault();
    const ok = await executar('inut', () => api.post('/fiscal/inutilizar', inut, TEMPO_SEFAZ), d => `Numeros inutilizados (protocolo ${d.protocolo})`);
    if (ok) { setInut({ aberto: false, modelo: 65, numero_inicial: '', numero_final: '', justificativa: '' }); carregarInut(); }
  }

  const totais = notas.reduce((a, n) => {
    if (n.status === 'autorizada') { a.qtd++; a.valor += Number(n.valor) || 0; }
    return a;
  }, { qtd: 0, valor: 0 });

  return (
    <div>
      {pendentes > 0 && (
        <div className="fiscal-aviso">
          <strong>{pendentes} NFC-e em contingencia</strong> esperando transmissao (prazo: 24 horas).
          <button className="btn btn-primary btn-sm" style={{ marginLeft: '0.75rem' }} onClick={transmitirPendentes} disabled={ocupado === 'cont'}>
            <Send size={14} /> {ocupado === 'cont' ? 'Transmitindo...' : 'Transmitir agora'}
          </button>
        </div>
      )}

      <div className="products-filters">
        <input type="date" className="filter-input" value={filtro.inicio} onChange={e => setFiltro({ ...filtro, inicio: e.target.value })} />
        <input type="date" className="filter-input" value={filtro.fim} onChange={e => setFiltro({ ...filtro, fim: e.target.value })} />
        <select className="filter-select" value={filtro.modelo} onChange={e => setFiltro({ ...filtro, modelo: e.target.value })}>
          <option value="">NFC-e e NF-e</option><option value="65">So NFC-e</option><option value="55">So NF-e</option>
        </select>
        <select className="filter-select" value={filtro.status} onChange={e => setFiltro({ ...filtro, status: e.target.value })}>
          <option value="">Todos os status</option>{Object.entries(STATUS).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
        </select>
        <button className="btn btn-secondary btn-sm" onClick={carregar} disabled={carregando}><Search size={15} /> Filtrar</button>
        <button className="btn btn-secondary btn-sm" onClick={pacoteContador} disabled={ocupado === 'zip'}><Download size={15} /> {ocupado === 'zip' ? 'Montando...' : 'XMLs p/ contador (.zip)'}</button>
        <button className="btn btn-secondary btn-sm" onClick={() => setInut({ ...inut, aberto: true })}><Ban size={15} /> Inutilizar numeros</button>
      </div>

      <div className="fiscal-resumo">{totais.qtd} notas autorizadas no periodo - {moeda(totais.valor)}</div>

      <div className="table-container">
        <table className="data-table">
          <thead><tr><th>Numero</th><th>Tipo</th><th>Data</th><th>Destinatario</th><th>Valor</th><th>Status</th><th>Venda</th><th>Acoes</th></tr></thead>
          <tbody>
            {notas.length === 0 ? <tr><td colSpan="8" className="table-empty">{carregando ? 'Carregando...' : 'Nenhuma nota no periodo'}</td></tr> : notas.map(n => (
              <tr key={n.id}>
                <td><strong>{n.numero}</strong><div className="fiscal-dica">serie {n.serie}{n.ambiente === 2 ? ' - homolog.' : ''}</div></td>
                <td>{n.modelo === 65 ? 'NFC-e' : 'NF-e'}</td>
                <td>{new Date(n.dh_emissao || n.created_at).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
                <td>{n.dest_nome || (n.dest_doc ? formatarDoc(n.dest_doc) : 'Consumidor')}</td>
                <td>{moeda(n.valor)}</td>
                <td><Selo status={n.status} />{['rejeitada', 'erro', 'denegada'].includes(n.status) && <div className="fiscal-dica" title={n.motivo}>{n.cstat ? `${n.cstat} - ` : ''}{String(n.motivo || '').slice(0, 70)}</div>}</td>
                <td>{n.sale_id ? `#${n.sale_id}` : '-'}</td>
                <td className="table-actions">
                  {['autorizada', 'contingencia', 'cancelada'].includes(n.status) && <button className="btn-icon" title="Imprimir DANFE" onClick={() => imprimir(n)}><Printer size={16} /></button>}
                  {n.chave && <button className="btn-icon" title="Baixar XML" onClick={() => baixarXml(n)}><FileCode size={16} /></button>}
                  {n.chave && n.status !== 'cancelada' && <button className="btn-icon" title="Consultar na SEFAZ" disabled={ocupado === n.id} onClick={() => consultar(n)}><RefreshCw size={16} /></button>}
                  {['rejeitada', 'erro'].includes(n.status) && <button className="btn-icon btn-edit" title="Corrigir e reenviar" disabled={ocupado === n.id} onClick={() => reenviar(n)}><Send size={16} /></button>}
                  {n.status === 'autorizada' && n.modelo === 55 && <button className="btn-icon btn-edit" title="Carta de correcao" onClick={() => { setTexto(''); setAcao({ tipo: 'cce', nota: n }); }}><Edit3 size={16} /></button>}
                  {n.status === 'autorizada' && <button className="btn-icon btn-delete" title="Cancelar nota" onClick={() => { setTexto(''); setAcao({ tipo: 'cancelar', nota: n }); }}><XCircle size={16} /></button>}
                  <button className="btn-icon" title="Detalhes" onClick={() => detalhe(n)}><Search size={16} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {inutilizacoes.length > 0 && (
        <div className="dashboard-section" style={{ marginTop: '1rem' }}>
          <h2>Inutilizacoes</h2>
          <table className="data-table">
            <thead><tr><th>Data</th><th>Tipo</th><th>Serie</th><th>Numeros</th><th>Resultado</th></tr></thead>
            <tbody>{inutilizacoes.map(i => (
              <tr key={i.id}>
                <td>{new Date(i.created_at).toLocaleDateString('pt-BR')}</td><td>{i.modelo === 65 ? 'NFC-e' : 'NF-e'}</td><td>{i.serie}</td>
                <td>{i.numero_inicial}{i.numero_final !== i.numero_inicial ? ` a ${i.numero_final}` : ''}</td>
                <td>{i.cstat === 102 ? <Selo status="autorizada" /> : <span className="fiscal-dica">{i.cstat} - {i.motivo}</span>}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {acao && acao.tipo !== 'detalhe' && (
        <Modal titulo={acao.tipo === 'cancelar' ? `Cancelar ${acao.nota.modelo === 65 ? 'NFC-e' : 'NF-e'} ${acao.nota.numero}` : `Carta de correcao - NF-e ${acao.nota.numero}`} onFechar={() => setAcao(null)}>
          <p className="fiscal-dica">
            {acao.tipo === 'cancelar'
              ? 'Prazo: NFC-e ate 30 minutos e NF-e ate 24 horas depois da autorizacao (pode variar por estado). A venda continua registrada no PDV.'
              : 'Serve para corrigir dados que nao mudam o valor do imposto nem quem compra ou vende (ex: endereco, transportadora, descricao). Cada carta nova substitui a anterior.'}
          </p>
          <div className="form-group">
            <label>{acao.tipo === 'cancelar' ? 'Motivo do cancelamento (minimo 15 letras)' : 'Texto da correcao (minimo 15 letras)'}</label>
            <textarea rows={4} value={texto} onChange={e => setTexto(e.target.value)} autoFocus style={{ width: '100%' }} />
            <small>{texto.trim().length} caracteres</small>
          </div>
          <div className="form-actions">
            <button className="btn btn-secondary" onClick={() => setAcao(null)}>Voltar</button>
            <button className={`btn ${acao.tipo === 'cancelar' ? 'btn-delete' : 'btn-primary'}`} disabled={texto.trim().length < 15 || ocupado === acao.nota.id} onClick={confirmarAcao}>
              {ocupado === acao.nota.id ? 'Enviando...' : acao.tipo === 'cancelar' ? 'Cancelar nota' : 'Enviar correcao'}
            </button>
          </div>
        </Modal>
      )}

      {acao?.tipo === 'detalhe' && (
        <Modal titulo={`${acao.nota.modelo === 65 ? 'NFC-e' : 'NF-e'} ${acao.nota.numero}`} onFechar={() => setAcao(null)}>
          <div className="fiscal-detalhe">
            <div><span>Status</span><Selo status={acao.nota.status} /></div>
            <div><span>Chave</span><code>{acao.nota.chave || '-'}</code></div>
            <div><span>Protocolo</span>{acao.nota.protocolo || '-'}</div>
            <div><span>SEFAZ</span>{acao.nota.cstat ? `${acao.nota.cstat} - ${acao.nota.motivo}` : (acao.nota.motivo || '-')}</div>
            <div><span>Ambiente</span>{acao.nota.ambiente === 1 ? 'Producao' : 'Homologacao'}{acao.nota.tp_emis !== 1 ? ` - contingencia (tpEmis ${acao.nota.tp_emis})` : ''}</div>
            {acao.nota.cancel_justificativa && <div><span>Cancelamento</span>{acao.nota.cancel_justificativa} ({acao.nota.cancel_protocolo})</div>}
            {(acao.nota.eventos || []).map(ev => (
              <div key={ev.id}><span>{ev.tipo === 'cce' ? `CC-e ${ev.sequencia}` : 'Cancelamento'}</span>{ev.cstat} - {ev.motivo}{ev.texto ? `: "${ev.texto}"` : ''}</div>
            ))}
          </div>
        </Modal>
      )}

      {inut.aberto && (
        <Modal titulo="Inutilizar numeracao" onFechar={() => setInut({ ...inut, aberto: false })}>
          <p className="fiscal-dica">Use quando um numero foi pulado e nunca vai ser usado (ex: nota rejeitada que voce desistiu de reenviar). Precisa ser feito ate o dia 10 do mes seguinte.</p>
          <form onSubmit={inutilizar}>
            <div className="form-row">
              <div className="form-group"><label>Tipo</label>
                <select value={inut.modelo} onChange={e => setInut({ ...inut, modelo: Number(e.target.value) })}><option value={65}>NFC-e</option><option value={55}>NF-e</option></select>
              </div>
              <div className="form-group"><label>Do numero</label><input type="number" value={inut.numero_inicial} onChange={e => setInut({ ...inut, numero_inicial: e.target.value })} required /></div>
              <div className="form-group"><label>Ate o numero</label><input type="number" value={inut.numero_final} onChange={e => setInut({ ...inut, numero_final: e.target.value })} placeholder="igual" /></div>
            </div>
            <div className="form-group"><label>Justificativa (minimo 15 letras)</label><input value={inut.justificativa} onChange={e => setInut({ ...inut, justificativa: e.target.value })} required /></div>
            <div className="form-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setInut({ ...inut, aberto: false })}>Voltar</button>
              <button type="submit" className="btn btn-primary" disabled={ocupado === 'inut'}>{ocupado === 'inut' ? 'Enviando...' : 'Inutilizar'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
