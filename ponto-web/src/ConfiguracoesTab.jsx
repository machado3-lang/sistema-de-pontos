import { useEffect, useState } from 'react';
import { Settings, Save, RotateCcw, Mail, Clock, Timer, Cloud, RefreshCw, Download } from 'lucide-react';
import { api } from './api';
import {
  CONFIGURACOES_PADRAO,
  carregarConfiguracoes,
  configuracoesDoCache,
  salvarConfiguracoes,
} from './data/pontoData';

export default function ConfiguracoesTab() {
  const [config, setConfig] = useState(() => configuracoesDoCache());
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [mensagem, setMensagem] = useState('');
  const [erro, setErro] = useState('');
  const [izStatus, setIzStatus] = useState(null);
  const [izMensagem, setIzMensagem] = useState('');
  const [izErro, setIzErro] = useState('');
  const [izOcupado, setIzOcupado] = useState('');
  const [izInicio, setIzInicio] = useState('');
  const [izFim, setIzFim] = useState('');

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        const dados = await carregarConfiguracoes();
        if (ativo) setConfig(dados);
      } catch {
        // Sem conexão: mantém o cache local.
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    api.izcloud.status()
      .then((st) => { if (ativo) setIzStatus(st); })
      .catch(() => {});
    return () => { ativo = false; };
  }, []);

  const executarIz = async (chave, fn) => {
    setIzOcupado(chave);
    setIzErro('');
    setIzMensagem('');
    try {
      await fn();
    } catch (e) {
      setIzErro(e.message || 'Falha na integração iZCloud.');
    } finally {
      setIzOcupado('');
    }
  };

  const handleIzTestar = () => executarIz('testar', async () => {
    const r = await api.izcloud.testar();
    setIzMensagem(`Conexão com iZCloud OK — ${r.empresas || 0} empresa(s)/tenant(s) visível(is).`);
  });

  const handleIzSync = () => executarIz('sync', async () => {
    const r = await api.izcloud.sync();
    if (!r.configurado) {
      setIzErro(r.erro || 'Integração iZCloud não configurada no servidor.');
      return;
    }
    const s = r.sincronizados || {};
    const resumo = `${s.empresas || 0} empresa(s), ${s.funcionarios || 0} funcionário(s), ${s.equipamentos || 0} equipamento(s).`;
    if (r.erros?.length) {
      setIzMensagem(`Sincronização parcial: ${resumo} ${r.erros.length} erro(s).`);
      setIzErro(r.erros.slice(0, 5).map((e) => `${e.tipo} ${e.id}: ${e.erro}`).join(' · '));
    } else {
      setIzMensagem(`Cadastros sincronizados: ${resumo}`);
    }
  });

  const handleIzImportar = () => executarIz('importar', async () => {
    const r = await api.izcloud.importarMarcacoes({
      ...(izInicio ? { data_inicio: izInicio } : {}),
      ...(izFim ? { data_fim: izFim } : {}),
    });
    if (!r.ok) {
      setIzErro(r.erro || 'Não foi possível importar as marcações.');
      return;
    }
    setIzMensagem(`Marcações do iZCloud: ${r.encontradas} encontrada(s), ${r.importadas} importada(s), ${r.ignoradas} já existente(s)/ignorada(s).`);
  });

  const atualizar = (chave, valor) => {
    setConfig((prev) => ({ ...prev, [chave]: valor }));
    setMensagem('');
    setErro('');
  };

  const handleSalvar = async () => {
    const arred = Number(config.arredondamento_minutos);
    const fech = Number(config.fechamento_horas);
    if (!Number.isFinite(arred) || arred < 0 || arred > 60) {
      setErro('Arredondamento deve estar entre 0 e 60 minutos.');
      return;
    }
    if (!Number.isFinite(fech) || fech < 0 || fech > 12) {
      setErro('Fechamento padrão deve estar entre 0 e 12 horas.');
      return;
    }
    setSalvando(true);
    setErro('');
    try {
      const salvo = await salvarConfiguracoes({
        email_aej: String(config.email_aej || '').trim() || CONFIGURACOES_PADRAO.email_aej,
        arredondamento_minutos: Math.round(arred),
        fechamento_horas: fech,
      });
      setConfig(salvo);
      setMensagem('Configurações salvas.');
    } catch (e) {
      setErro(e.message || 'Não foi possível salvar as configurações.');
    } finally {
      setSalvando(false);
    }
  };

  const handleRestaurar = async () => {
    setSalvando(true);
    setErro('');
    try {
      const salvo = await salvarConfiguracoes(CONFIGURACOES_PADRAO);
      setConfig(salvo);
      setMensagem('Configurações restauradas para o padrão.');
    } catch (e) {
      setErro(e.message || 'Não foi possível restaurar as configurações.');
    } finally {
      setSalvando(false);
    }
  };

  const cardStyle = {
    background: 'rgba(0,0,0,0.12)',
    border: '1px solid var(--glass-border)',
    borderRadius: '10px',
    padding: '1rem',
    display: 'flex',
    flexDirection: 'column',
    gap: '0.5rem',
  };

  return (
    <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div className="glass-card" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
          <Settings size={20} />
          <h3 style={{ fontWeight: 600, margin: 0 }}>Configurações do Sistema</h3>
        </div>
        <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '1.25rem' }}>
          Parâmetros globais da conta usados pelo motor e pelos relatórios fiscais. As tolerâncias do
          Art. 58 CLT e os demais parâmetros de cálculo continuam em Cadastros → Parâmetros.
        </p>

        {erro && (
          <div style={{ marginBottom: '1rem', padding: '0.6rem 0.75rem', borderRadius: '8px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: 'var(--danger)', fontSize: '0.82rem' }}>
            {erro}
          </div>
        )}
        {mensagem && (
          <div style={{ marginBottom: '1rem', padding: '0.6rem 0.75rem', borderRadius: '8px', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)', color: 'var(--success)', fontSize: '0.82rem' }}>
            {mensagem}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
          <label style={cardStyle}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              <Mail size={15} /> E-mail do AEJ
            </span>
            <input
              type="email"
              className="form-input"
              value={config.email_aej || ''}
              onChange={(e) => atualizar('email_aej', e.target.value)}
              placeholder={CONFIGURACOES_PADRAO.email_aej}
              style={{ padding: '0.45rem 0.6rem', fontSize: '0.85rem' }}
            />
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Informado no registro tipo 08 do arquivo AEJ (Portaria 671). Padrão: {CONFIGURACOES_PADRAO.email_aej}.
            </span>
          </label>

          <label style={cardStyle}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              <Timer size={15} /> Arredondamento das batidas
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <input
                type="number"
                className="form-input"
                min="0"
                max="60"
                value={config.arredondamento_minutos ?? 0}
                onChange={(e) => atualizar('arredondamento_minutos', Number(e.target.value))}
                style={{ padding: '0.45rem 0.6rem', fontSize: '0.85rem', width: '110px', textAlign: 'center' }}
              />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>min</span>
            </div>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              0 = desligado. Ex.: 5 arredonda cada batida para o múltiplo de 5 minutos mais próximo.
            </span>
          </label>

          <label style={cardStyle}>
            <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 600 }}>
              <Clock size={15} /> Fechamento padrão da madrugada
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              <input
                type="number"
                className="form-input"
                min="0"
                max="12"
                value={config.fechamento_horas ?? 5}
                onChange={(e) => atualizar('fechamento_horas', Number(e.target.value))}
                style={{ padding: '0.45rem 0.6rem', fontSize: '0.85rem', width: '110px', textAlign: 'center' }}
              />
              <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>h</span>
            </div>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>
              Fallback quando o dia do horário não tem o campo Fech. preenchido. Ex.: 5 = até 05:00 da madrugada
              pertence ao dia anterior. O Fechamento de Período (trava/reabre mês) fica na Apuração.
            </span>
          </label>
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '1.25rem', flexWrap: 'wrap' }}>
          <button
            className="btn-primary"
            onClick={handleRestaurar}
            disabled={salvando || carregando}
            style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', boxShadow: 'none', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <RotateCcw size={15} /> Restaurar Padrão
          </button>
          <button
            className="btn-primary"
            onClick={handleSalvar}
            disabled={salvando || carregando}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Save size={15} /> {salvando ? 'Salvando...' : 'Salvar Configurações'}
          </button>
        </div>
      </div>

      <div className="glass-card" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
              <Cloud size={20} />
              <h3 style={{ fontWeight: 600, margin: 0 }}>Integração iZCloud (API v1)</h3>
            </div>
            <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>
              Sincroniza empresas, funcionários e equipamentos com o iZCloud e importa as marcações dos REPs/iDFaces.
            </p>
          </div>
          <div>
            {izStatus ? (
              <span
                className={`badge ${izStatus.configurado ? 'success' : 'warning'}`}
                style={{ fontSize: '0.75rem' }}
              >
                {izStatus.configurado ? 'Configurado' : 'Não configurado'}
              </span>
            ) : (
              <span className="badge" style={{ fontSize: '0.75rem' }}>Verificando...</span>
            )}
          </div>
        </div>

        {izStatus && !izStatus.configurado && (
          <div style={{ marginTop: '1rem', padding: '0.75rem', borderRadius: '8px', background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.25)', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
            Configure no servidor (<code>ponto-cloud</code>) as variáveis de ambiente:
            <strong> IZCLOUD_URL</strong>, <strong>IZCLOUD_CLIENT_ID</strong> e <strong>IZCLOUD_CLIENT_SECRET</strong>.
            Nunca grave essas credenciais no repositório.
          </div>
        )}

        {izErro && (
          <div style={{ marginTop: '1rem', padding: '0.6rem 0.75rem', borderRadius: '8px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', color: 'var(--danger)', fontSize: '0.82rem' }}>
            {izErro}
          </div>
        )}
        {izMensagem && (
          <div style={{ marginTop: '1rem', padding: '0.6rem 0.75rem', borderRadius: '8px', background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.25)', color: 'var(--success)', fontSize: '0.82rem' }}>
            {izMensagem}
          </div>
        )}

        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-end', flexWrap: 'wrap', marginTop: '1.25rem' }}>
          <button
            className="btn-primary"
            onClick={handleIzTestar}
            disabled={Boolean(izOcupado)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none' }}
          >
            <RefreshCw size={15} /> {izOcupado === 'testar' ? 'Testando...' : 'Testar conexão'}
          </button>
          <button
            className="btn-primary"
            onClick={handleIzSync}
            disabled={Boolean(izOcupado)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none' }}
          >
            <RefreshCw size={15} /> {izOcupado === 'sync' ? 'Sincronizando...' : 'Sincronizar cadastros'}
          </button>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <span>Desde (opcional)</span>
            <input type="date" className="form-input" value={izInicio} onChange={(e) => setIzInicio(e.target.value)} style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem' }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            <span>Até (opcional)</span>
            <input type="date" className="form-input" value={izFim} onChange={(e) => setIzFim(e.target.value)} style={{ padding: '0.35rem 0.5rem', fontSize: '0.8rem' }} />
          </div>
          <button
            className="btn-primary"
            onClick={handleIzImportar}
            disabled={Boolean(izOcupado)}
            style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Download size={15} /> {izOcupado === 'importar' ? 'Importando...' : 'Importar marcações'}
          </button>
        </div>
      </div>
    </div>
  );
}
