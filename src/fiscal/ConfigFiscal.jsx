import React, { useEffect, useRef, useState } from 'react';
import api from '../api';
import { useToast } from '../components/Toast';
import { Save, Upload, ShieldCheck, Wifi, AlertTriangle } from 'lucide-react';
import { CRTS, CSOSN, CST_ICMS, CST_PIS, CFOPS, UFS, usaCSOSN, buscarCep, cnpjValido, so } from './tabelas';
import { definirFiscal, erroApi, TEMPO_SEFAZ } from './useFiscal';

const vazio = {
  ativo: false, ambiente: 2, documento_padrao: 'pergunta', crt: 1, regime_normal_tipo: 'presumido',
  cnpj: '', ie: '', im: '', cnae: '', razao_social: '', nome_fantasia: '',
  cep: '', logradouro: '', numero: '', complemento: '', bairro: '', municipio: '', cod_municipio: '', uf: '', telefone: '', email: '',
  csc_id_producao: '', csc_id_homologacao: '',
  nfce_serie: 1, nfce_ultimo_producao: 0, nfce_ultimo_homologacao: 0, nfe_serie: 1, nfe_ultimo_producao: 0, nfe_ultimo_homologacao: 0,
  resp_cnpj: '', resp_contato: '', resp_email: '', resp_fone: '', resp_id_csrt: '',
  cfop_padrao: '5102', csosn_padrao: '102', cst_icms_padrao: '00', aliq_icms_padrao: '',
  cst_pis_padrao: '', aliq_pis_padrao: '', cst_cofins_padrao: '', aliq_cofins_padrao: '',
  aliq_credito_sn: '', aliq_ibpt_padrao: '', pis_exclui_icms: true,
  tpag_cartao: '03', tpag_pix: '17', contingencia_automatica: true, info_complementar: '',
};

const lerArquivo = (f) => new Promise((ok, erro) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).split(',')[1]);
  r.onerror = erro;
  r.readAsDataURL(f);
});

export default function ConfigFiscal({ inicial, onSalvo }) {
  const toast = useToast();
  const [f, setF] = useState({ ...vazio });
  const [segredos, setSegredos] = useState({ csc_producao: '', csc_homologacao: '', resp_csrt: '' });
  const [salvando, setSalvando] = useState(false);
  const [cert, setCert] = useState({ arquivo: null, senha: '' });
  const [enviandoCert, setEnviandoCert] = useState(false);
  const [teste, setTeste] = useState(null);
  const arquivoRef = useRef(null);

  useEffect(() => {
    if (!inicial) return;
    const limpo = {};
    for (const k of Object.keys(vazio)) limpo[k] = inicial[k] ?? vazio[k];
    setF(limpo);
  }, [inicial]);

  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const simples = usaCSOSN(f.crt);

  async function cep(v) {
    set('cep', v);
    if (so(v).length !== 8) return;
    const r = await buscarCep(v);
    if (r) setF(x => ({ ...x, cep: v, ...Object.fromEntries(Object.entries(r).filter(([, y]) => y)) }));
  }

  async function salvar(e) {
    e?.preventDefault();
    if (f.cnpj && !cnpjValido(f.cnpj)) { toast.error('CNPJ do emitente invalido'); return; }
    if (f.resp_cnpj && !cnpjValido(f.resp_cnpj)) { toast.error('CNPJ do responsavel tecnico invalido'); return; }
    if (f.ativo && Number(f.ambiente) === 1 && !window.confirm('Producao: as notas terao valor fiscal de verdade. Confirmar?')) return;
    setSalvando(true);
    try {
      const corpo = { ...f, cnpj: so(f.cnpj), cep: so(f.cep), resp_cnpj: so(f.resp_cnpj) };
      for (const [k, v] of Object.entries(segredos)) if (v) corpo[k] = v;
      const { data } = await api.put('/fiscal/config', corpo);
      definirFiscal(data);
      onSalvo?.(data);
      setSegredos({ csc_producao: '', csc_homologacao: '', resp_csrt: '' });
      toast.success('Configuracao fiscal salva');
    } catch (err) { toast.error(erroApi(err)); }
    finally { setSalvando(false); }
  }

  async function enviarCertificado() {
    if (!cert.arquivo) { toast.error('Escolha o arquivo .pfx'); return; }
    setEnviandoCert(true);
    try {
      const pfx = await lerArquivo(cert.arquivo);
      const { data } = await api.post('/fiscal/certificado', { pfx, senha: cert.senha });
      definirFiscal(data.config);
      onSalvo?.(data.config);
      setCert({ arquivo: null, senha: '' });
      if (arquivoRef.current) arquivoRef.current.value = '';
      toast.success(`Certificado de ${data.titular} valido ate ${new Date(data.validade).toLocaleDateString('pt-BR')}`);
      if (data.aviso) setTimeout(() => toast.error(data.aviso), 2500);
    } catch (err) { toast.error(erroApi(err)); }
    finally { setEnviandoCert(false); }
  }

  async function testar(modelo) {
    setTeste({ carregando: true, modelo });
    try {
      const { data } = await api.get(`/fiscal/status?modelo=${modelo}`, TEMPO_SEFAZ);
      setTeste({ ...data, ok: data.cStat === 107 });
    } catch (err) { setTeste({ modelo, ok: false, motivo: erroApi(err) }); }
  }

  const validade = inicial?.cert_validade ? new Date(inicial.cert_validade) : null;
  const diasCert = validade ? Math.ceil((validade - new Date()) / 864e5) : null;

  return (
    <form onSubmit={salvar} className="fiscal-config">
      {inicial && !inicial.cofre_ok && (
        <div className="fiscal-aviso fiscal-aviso-erro">
          <AlertTriangle size={16} /> Falta a variavel <code>FISCAL_CHAVE</code> no servidor. Sem ela o certificado e o CSC nao podem ser guardados.
          Crie na Vercel (Settings &gt; Environment Variables) com um texto aleatorio de 32+ caracteres e faca o redeploy. Nunca troque depois.
        </div>
      )}

      <div className="dashboard-section">
        <h2>Emissao</h2>
        <label className="loja-switch">
          <input type="checkbox" checked={!!f.ativo} onChange={e => set('ativo', e.target.checked)} />
          <span>Emissao fiscal ligada (quando desligada, o PDV so faz cupom nao fiscal)</span>
        </label>
        <div className="form-row">
          <div className="form-group"><label>Ambiente</label>
            <select value={f.ambiente} onChange={e => set('ambiente', Number(e.target.value))}>
              <option value={2}>Homologacao (teste, sem valor fiscal)</option>
              <option value={1}>Producao (valor fiscal)</option>
            </select>
          </div>
          <div className="form-group"><label>No PDV, ao finalizar a venda</label>
            <select value={f.documento_padrao} onChange={e => set('documento_padrao', e.target.value)}>
              <option value="pergunta">Operador escolhe (fiscal ou nao fiscal)</option>
              <option value="nfce">Ja vem marcado NFC-e</option>
              <option value="nao_fiscal">Ja vem marcado nao fiscal</option>
            </select>
          </div>
        </div>
        {Number(f.ambiente) === 1 && <div className="fiscal-aviso">Producao ligada: toda nota emitida vale de verdade e entra na apuracao de impostos.</div>}
      </div>

      <div className="dashboard-section">
        <h2>Regime tributario</h2>
        <div className="form-row">
          <div className="form-group"><label>Regime (CRT)</label>
            <select value={f.crt} onChange={e => set('crt', Number(e.target.value))}>
              {CRTS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          {Number(f.crt) === 3 && (
            <div className="form-group"><label>Lucro</label>
              <select value={f.regime_normal_tipo || 'presumido'} onChange={e => set('regime_normal_tipo', e.target.value)}>
                <option value="presumido">Presumido (PIS 0,65% / COFINS 3%)</option>
                <option value="real">Real (PIS 1,65% / COFINS 7,6%)</option>
              </select>
            </div>
          )}
        </div>
        {Number(f.crt) === 4 && (
          <div className="fiscal-aviso">
            MEI: a nota sai com CSOSN (102 na maioria dos itens) e sem destaque de imposto. MEI nao e obrigado a emitir nota para pessoa fisica,
            mas pode emitir. Alguns estados nao liberam NFC-e para MEI; nesse caso use a NF-e (modelo 55).
          </div>
        )}
      </div>

      <div className="dashboard-section">
        <h2>Dados do emitente (iguais ao cartao CNPJ e ao cadastro da SEFAZ)</h2>
        <div className="form-row">
          <div className="form-group"><label>CNPJ *</label><input value={f.cnpj} onChange={e => set('cnpj', e.target.value)} /></div>
          <div className="form-group"><label>Inscricao estadual</label><input value={f.ie} onChange={e => set('ie', e.target.value)} placeholder="vazio = ISENTO" /></div>
          <div className="form-group"><label>Inscricao municipal</label><input value={f.im} onChange={e => set('im', e.target.value)} /></div>
          <div className="form-group"><label>CNAE</label><input value={f.cnae} onChange={e => set('cnae', e.target.value)} /></div>
        </div>
        <div className="form-row">
          <div className="form-group" style={{ flex: 2 }}><label>Razao social *</label><input value={f.razao_social} onChange={e => set('razao_social', e.target.value)} /></div>
          <div className="form-group"><label>Nome fantasia</label><input value={f.nome_fantasia} onChange={e => set('nome_fantasia', e.target.value)} /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>CEP</label><input value={f.cep} onChange={e => cep(e.target.value)} /></div>
          <div className="form-group" style={{ flex: 2 }}><label>Rua *</label><input value={f.logradouro} onChange={e => set('logradouro', e.target.value)} /></div>
          <div className="form-group"><label>Numero *</label><input value={f.numero} onChange={e => set('numero', e.target.value)} /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>Complemento</label><input value={f.complemento} onChange={e => set('complemento', e.target.value)} /></div>
          <div className="form-group"><label>Bairro *</label><input value={f.bairro} onChange={e => set('bairro', e.target.value)} /></div>
          <div className="form-group"><label>Municipio *</label><input value={f.municipio} onChange={e => set('municipio', e.target.value)} /></div>
          <div className="form-group"><label>Cod. IBGE *</label><input value={f.cod_municipio} onChange={e => set('cod_municipio', e.target.value)} /></div>
          <div className="form-group"><label>UF *</label>
            <select value={f.uf} onChange={e => set('uf', e.target.value)}><option value="">--</option>{UFS.map(u => <option key={u}>{u}</option>)}</select>
          </div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>Telefone</label><input value={f.telefone} onChange={e => set('telefone', e.target.value)} /></div>
          <div className="form-group"><label>E-mail</label><input value={f.email} onChange={e => set('email', e.target.value)} /></div>
        </div>
      </div>

      <div className="dashboard-section">
        <h2><ShieldCheck size={18} /> Certificado digital A1</h2>
        {inicial?.tem_certificado ? (
          <div className={`fiscal-aviso ${diasCert !== null && diasCert < 30 ? 'fiscal-aviso-erro' : 'fiscal-aviso-ok'}`}>
            {inicial.cert_titular} ({inicial.cert_documento}) - valido ate {validade?.toLocaleDateString('pt-BR')}
            {diasCert !== null && diasCert < 30 && <strong> - vence em {diasCert} dias, renove!</strong>}
          </div>
        ) : <div className="fiscal-aviso">Nenhum certificado enviado ainda. Use o e-CNPJ A1 (arquivo .pfx ou .p12).</div>}
        <div className="form-row">
          <div className="form-group"><label>Arquivo .pfx</label>
            <input ref={arquivoRef} type="file" accept=".pfx,.p12" onChange={e => setCert(c => ({ ...c, arquivo: e.target.files?.[0] || null }))} />
          </div>
          <div className="form-group"><label>Senha do certificado</label>
            <input type="password" value={cert.senha} onChange={e => setCert(c => ({ ...c, senha: e.target.value }))} autoComplete="new-password" />
          </div>
          <div className="form-group" style={{ alignSelf: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={enviarCertificado} disabled={enviandoCert || !inicial?.cofre_ok}>
              <Upload size={16} /> {enviandoCert ? 'Enviando...' : (inicial?.tem_certificado ? 'Trocar certificado' : 'Enviar certificado')}
            </button>
          </div>
        </div>
        <small>O arquivo e a senha ficam cifrados no banco. Ninguem consegue baixar o certificado pelo sistema.</small>
      </div>

      <div className="dashboard-section">
        <h2>NFC-e: CSC (codigo de seguranca do contribuinte)</h2>
        <p className="fiscal-dica">Gerado no portal da SEFAZ do seu estado, um para homologacao e outro para producao. Vai no QR Code do cupom.</p>
        <div className="form-row">
          <div className="form-group"><label>ID do CSC - homologacao</label><input value={f.csc_id_homologacao || ''} onChange={e => set('csc_id_homologacao', e.target.value)} placeholder="ex: 000001" /></div>
          <div className="form-group" style={{ flex: 2 }}><label>CSC - homologacao {inicial?.tem_csc_homologacao && <small>(guardado; digite so para trocar)</small>}</label>
            <input type="password" value={segredos.csc_homologacao} onChange={e => setSegredos(s => ({ ...s, csc_homologacao: e.target.value }))} autoComplete="new-password" /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>ID do CSC - producao</label><input value={f.csc_id_producao || ''} onChange={e => set('csc_id_producao', e.target.value)} placeholder="ex: 000001" /></div>
          <div className="form-group" style={{ flex: 2 }}><label>CSC - producao {inicial?.tem_csc_producao && <small>(guardado; digite so para trocar)</small>}</label>
            <input type="password" value={segredos.csc_producao} onChange={e => setSegredos(s => ({ ...s, csc_producao: e.target.value }))} autoComplete="new-password" /></div>
        </div>
      </div>

      <div className="dashboard-section">
        <h2>Numeracao</h2>
        <p className="fiscal-dica">"Ultimo numero" e o da ultima nota emitida. Se a loja ja emitia por outro sistema, coloque aqui o ultimo numero dele para continuar a sequencia.</p>
        <div className="form-row">
          <div className="form-group"><label>NFC-e serie</label><input type="number" value={f.nfce_serie} onChange={e => set('nfce_serie', e.target.value)} /></div>
          <div className="form-group"><label>NFC-e ultimo n. (producao)</label><input type="number" value={f.nfce_ultimo_producao} onChange={e => set('nfce_ultimo_producao', e.target.value)} /></div>
          <div className="form-group"><label>NFC-e ultimo n. (homologacao)</label><input type="number" value={f.nfce_ultimo_homologacao} onChange={e => set('nfce_ultimo_homologacao', e.target.value)} /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>NF-e serie</label><input type="number" value={f.nfe_serie} onChange={e => set('nfe_serie', e.target.value)} /></div>
          <div className="form-group"><label>NF-e ultimo n. (producao)</label><input type="number" value={f.nfe_ultimo_producao} onChange={e => set('nfe_ultimo_producao', e.target.value)} /></div>
          <div className="form-group"><label>NF-e ultimo n. (homologacao)</label><input type="number" value={f.nfe_ultimo_homologacao} onChange={e => set('nfe_ultimo_homologacao', e.target.value)} /></div>
        </div>
      </div>

      <div className="dashboard-section">
        <h2>Tributacao padrao (quando o produto e a categoria nao dizem nada)</h2>
        <div className="form-row">
          <div className="form-group"><label>CFOP padrao</label>
            <select value={f.cfop_padrao || '5102'} onChange={e => set('cfop_padrao', e.target.value)}>
              {CFOPS.filter(c => c.value.startsWith('5')).map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          {simples ? (
            <div className="form-group" style={{ flex: 2 }}><label>CSOSN padrao</label>
              <select value={f.csosn_padrao || '102'} onChange={e => set('csosn_padrao', e.target.value)}>
                {CSOSN.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
          ) : (
            <>
              <div className="form-group" style={{ flex: 2 }}><label>CST ICMS padrao</label>
                <select value={f.cst_icms_padrao || '00'} onChange={e => set('cst_icms_padrao', e.target.value)}>
                  {CST_ICMS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div className="form-group"><label>Aliquota ICMS interna (%)</label><input type="number" step="0.01" value={f.aliq_icms_padrao ?? ''} onChange={e => set('aliq_icms_padrao', e.target.value)} /></div>
            </>
          )}
        </div>
        {simples && f.csosn_padrao === '101' && (
          <div className="form-row"><div className="form-group"><label>Aliquota de credito do Simples (%)</label><input type="number" step="0.01" value={f.aliq_credito_sn ?? ''} onChange={e => set('aliq_credito_sn', e.target.value)} /></div></div>
        )}
        <div className="form-row">
          <div className="form-group"><label>CST PIS padrao</label>
            <select value={f.cst_pis_padrao || ''} onChange={e => set('cst_pis_padrao', e.target.value)}>
              <option value="">Automatico ({simples || Number(f.crt) === 2 ? '49' : '01'})</option>
              {CST_PIS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Aliquota PIS (%)</label><input type="number" step="0.0001" value={f.aliq_pis_padrao ?? ''} onChange={e => set('aliq_pis_padrao', e.target.value)} placeholder="automatico" /></div>
          <div className="form-group"><label>CST COFINS padrao</label>
            <select value={f.cst_cofins_padrao || ''} onChange={e => set('cst_cofins_padrao', e.target.value)}>
              <option value="">Automatico ({simples || Number(f.crt) === 2 ? '49' : '01'})</option>
              {CST_PIS.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="form-group"><label>Aliquota COFINS (%)</label><input type="number" step="0.0001" value={f.aliq_cofins_padrao ?? ''} onChange={e => set('aliq_cofins_padrao', e.target.value)} placeholder="automatico" /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>Tributos aproximados IBPT (%)</label>
            <input type="number" step="0.01" value={f.aliq_ibpt_padrao ?? ''} onChange={e => set('aliq_ibpt_padrao', e.target.value)} placeholder="ex: 13.45" />
            <small>Lei da Transparencia (12.741). Pegue a % na tabela IBPT do seu estado.</small>
          </div>
          {!simples && (
            <label className="loja-switch" style={{ alignSelf: 'center' }}>
              <input type="checkbox" checked={f.pis_exclui_icms !== false} onChange={e => set('pis_exclui_icms', e.target.checked)} />
              <span>Tirar o ICMS da base do PIS/COFINS (Tema 69 STF)</span>
            </label>
          )}
        </div>
      </div>

      <div className="dashboard-section">
        <h2>Pagamentos e contingencia</h2>
        <div className="form-row">
          <div className="form-group"><label>"Cartao" do PDV vai na nota como</label>
            <select value={f.tpag_cartao || '03'} onChange={e => set('tpag_cartao', e.target.value)}>
              <option value="03">Cartao de credito</option><option value="04">Cartao de debito</option>
            </select>
          </div>
          <div className="form-group"><label>PIX vai na nota como</label>
            <select value={f.tpag_pix || '17'} onChange={e => set('tpag_pix', e.target.value)}>
              <option value="17">PIX dinamico (QR da maquininha/banco)</option><option value="20">PIX estatico (chave fixa)</option>
            </select>
          </div>
        </div>
        <label className="loja-switch">
          <input type="checkbox" checked={f.contingencia_automatica !== false} onChange={e => set('contingencia_automatica', e.target.checked)} />
          <span>Se a SEFAZ cair, emitir NFC-e em contingencia off-line e transmitir depois</span>
        </label>
        <div className="form-group"><label>Texto fixo nas informacoes complementares</label>
          <input value={f.info_complementar || ''} onChange={e => set('info_complementar', e.target.value)} placeholder="ex: Obrigado pela preferencia!" />
        </div>
      </div>

      <div className="dashboard-section">
        <h2>Responsavel tecnico (quem fez o sistema)</h2>
        <p className="fiscal-dica">Varios estados exigem. CSRT so quando o estado pedir o cadastro do desenvolvedor.</p>
        <div className="form-row">
          <div className="form-group"><label>CNPJ</label><input value={f.resp_cnpj || ''} onChange={e => set('resp_cnpj', e.target.value)} /></div>
          <div className="form-group"><label>Contato</label><input value={f.resp_contato || ''} onChange={e => set('resp_contato', e.target.value)} /></div>
          <div className="form-group"><label>E-mail</label><input value={f.resp_email || ''} onChange={e => set('resp_email', e.target.value)} /></div>
          <div className="form-group"><label>Telefone</label><input value={f.resp_fone || ''} onChange={e => set('resp_fone', e.target.value)} /></div>
        </div>
        <div className="form-row">
          <div className="form-group"><label>ID do CSRT</label><input value={f.resp_id_csrt || ''} onChange={e => set('resp_id_csrt', e.target.value)} /></div>
          <div className="form-group" style={{ flex: 2 }}><label>CSRT {inicial?.tem_csrt && <small>(guardado)</small>}</label>
            <input type="password" value={segredos.resp_csrt} onChange={e => setSegredos(s => ({ ...s, resp_csrt: e.target.value }))} autoComplete="new-password" /></div>
        </div>
      </div>

      <div className="form-actions fiscal-acoes-fixas">
        <button type="button" className="btn btn-secondary" onClick={() => testar(65)} disabled={teste?.carregando}><Wifi size={16} /> Testar SEFAZ NFC-e</button>
        <button type="button" className="btn btn-secondary" onClick={() => testar(55)} disabled={teste?.carregando}><Wifi size={16} /> Testar SEFAZ NF-e</button>
        <button type="submit" className="btn btn-primary" disabled={salvando}><Save size={16} /> {salvando ? 'Salvando...' : 'Salvar configuracao'}</button>
      </div>
      {teste && (
        <div className={`fiscal-aviso ${teste.carregando ? '' : teste.ok ? 'fiscal-aviso-ok' : 'fiscal-aviso-erro'}`}>
          {teste.carregando ? `Consultando a SEFAZ (${teste.modelo === 55 ? 'NF-e' : 'NFC-e'})...`
            : teste.ok ? `SEFAZ ${teste.modelo === 55 ? 'NF-e' : 'NFC-e'} em operacao (${teste.cStat} - ${teste.motivo}) em ${teste.tempoMs} ms. Certificado aceito.`
              : `${teste.cStat ? teste.cStat + ' - ' : ''}${teste.motivo}`}
        </div>
      )}
    </form>
  );
}
