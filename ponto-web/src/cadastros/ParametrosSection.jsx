import { useState, useEffect } from 'react';
import { Sliders, Plus, Edit2, Trash2, Copy, X } from 'lucide-react';
import ParametrosConfig from './ParametrosConfig';
import {
  lerCache,
  gravarCache,
  carregarParametros,
  criarParametro,
  atualizarParametro,
  excluirParametro,
} from '../data/pontoData';

function getPadrao() {
  return {
    geral: { trabalha_feriado: false },
    noturno: { ativo: true, percentual_adicional: 20, hora_reduzida_ativa: true, hora_reduzida_min: 52, hora_reduzida_seg: 30, inicio: '22:00', fim: '05:00', modo_exibicao: 'separado' },
    horas_extras: {
      dias_uteis: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
      sabados: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
      domingos: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
      feriados: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
      trabalho_em_folga: { ativo: true, faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
      separar_noturno: true,
      agrupar_por_percentual: true,
    },
    banco_horas: { ativo: false, limite_positivo: 40, limite_negativo: 10, controle_saldo: 'diario', multiplicador: 1, incluir_extras: true, creditos_dias: { dias_uteis: true, sabados: true, domingos: true, feriados: true, trabalho_em_folga: true }, extras_para_banco: 'todas', credito_modo: 'integral', credito_apos_min: 0, credito_percentual: 100, incluir_faltas: true, incluir_atrasos: true },
    faltas_atrasos: { nao_descontar_faltas_de_normais: false },
    clt_art58: { metodo: 'clt_completo', tolerancia_entrada_minutos: 10, tolerancia_saida_minutos: 10, limite_por_batida_minutos: 5, limite_diario_minutos: 10, janela_minutos: 240 },
    intervalo: { tolerancia_minutos: 5, interjornada_minima: '11:00', interjornada_extra_ativa: false, interjornada_dsr_ativa: false, interjornada_dsr_minima: '35:00', interjornada_dsr_extra_ativa: false },
    dsr: { dias_semana: ['dom', 'sab'], horas_total: '', percentual_sobre_he: 100, inclui_feriados: true, modulo_calc_dsr: 'media_he', primeiro_dia_semana: 'seg', descontar_faltas: true, maximo_faltas_horas: null, descontar_somente_dia_inteiro: false, modo_desconto: 'integral', desconto_feriados: 'nunca' },
  };
}

export default function ParametrosSection({ onVoltar }) {
  const [list, setList] = useState(() => lerCache('parametros', []));
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState('');
  const [editandoId, setEditandoId] = useState(null);
  const [novoNome, setNovoNome] = useState('');
  const [renameId, setRenameId] = useState(null);
  const [renameVal, setRenameVal] = useState('');

  useEffect(() => {
    let ativo = true;
    (async () => {
      try {
        let dados = await carregarParametros();
        if (dados.length === 0) {
          const padrao = await criarParametro({ nome: 'Padrão', config: getPadrao() });
          dados = [padrao];
          gravarCache('parametros', dados);
        }
        if (ativo) setList(dados);
      } catch (e) {
        if (ativo) setErro(e.message || 'Não foi possível carregar os parâmetros.');
      } finally {
        if (ativo) setCarregando(false);
      }
    })();
    return () => { ativo = false; };
  }, []);

  const persist = (novaLista) => {
    setList(novaLista);
    gravarCache('parametros', novaLista);
  };

  const handleAdd = async () => {
    const nome = novoNome.trim() || `Parâmetros ${list.length + 1}`;
    try {
      const novo = await criarParametro({ nome, config: getPadrao() });
      persist([...list, novo]);
      setNovoNome('');
    } catch (e) {
      alert('Erro ao criar parâmetros: ' + e.message);
    }
  };

  const handleRename = async (id) => {
    const val = renameVal.trim();
    if (!val) { setRenameId(null); return; }
    const item = list.find(i => i.id === id);
    if (!item) { setRenameId(null); return; }
    try {
      const atualizado = await atualizarParametro(id, { nome: val, config: item.config });
      persist(list.map(i => i.id === id ? atualizado : i));
      setRenameId(null);
    } catch (e) {
      alert('Erro ao renomear: ' + e.message);
    }
  };

  const handleClone = async (id) => {
    const item = list.find(i => i.id === id);
    if (!item) return;
    try {
      const novo = await criarParametro({
        nome: `${item.nome} (cópia)`,
        config: JSON.parse(JSON.stringify(item.config)),
      });
      persist([...list, novo]);
    } catch (e) {
      alert('Erro ao duplicar: ' + e.message);
    }
  };

  const handleDelete = async (id) => {
    const item = list.find(i => i.id === id);
    if (!item) return;
    if (list.length <= 1) { alert('Mantenha ao menos um conjunto de parâmetros.'); return; }
    if (!window.confirm(`Excluir "${item.nome}"?`)) return;
    try {
      await excluirParametro(id);
      persist(list.filter(i => i.id !== id));
      if (editandoId === id) setEditandoId(null);
    } catch (e) {
      alert('Erro ao excluir: ' + e.message);
    }
  };

  const handleSaveEdit = async (id, config) => {
    const item = list.find(i => i.id === id);
    if (!item) return;
    try {
      const atualizado = await atualizarParametro(id, { nome: item.nome, config });
      persist(list.map(i => i.id === id ? atualizado : i));
    } catch (e) {
      alert('Erro ao salvar parâmetros: ' + e.message);
    }
  };

  if (editandoId) {
    const item = list.find(i => i.id === editandoId);
    if (!item) { setEditandoId(null); return null; }
    return (
      <ParametrosConfig
        initialConfig={item.config}
        nome={item.nome}
        onSave={(config) => handleSaveEdit(editandoId, config)}
        onVoltar={() => setEditandoId(null)}
      />
    );
  }

  return (
    <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Sliders size={20} /> Conjuntos de Parâmetros
        </h3>
        <button className="btn-primary" onClick={onVoltar} style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <X size={16} /> Voltar
        </button>
      </div>

      {erro && (
        <div className="glass-card" style={{ padding: '0.75rem 1rem', color: 'var(--danger)' }}>
          {erro} Exibindo os últimos dados em cache.
        </div>
      )}

      <div className="glass-card" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <input
            type="text" className="form-input" placeholder="Novo conjunto de parâmetros..."
            value={novoNome} onChange={e => setNovoNome(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleAdd(); }}
            style={{ flex: 1 }}
          />
          <button className="btn-primary" onClick={handleAdd} style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
            <Plus size={16} /> Adicionar
          </button>
        </div>
      </div>

      <div className="glass-card">
        <div className="data-table-container">
          <table className="data-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th style={{ width: '200px' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {carregando && list.length === 0 ? (
                <tr><td colSpan={2} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Carregando...</td></tr>
              ) : list.length === 0 ? (
                <tr><td colSpan={2} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-muted)' }}>Nenhum conjunto cadastrado</td></tr>
              ) : list.map(item => (
                <tr key={item.id}>
                  <td>
                    {renameId === item.id ? (
                      <input type="text" className="form-input" value={renameVal}
                        onChange={e => setRenameVal(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleRename(item.id); if (e.key === 'Escape') setRenameId(null); }}
                        style={{ width: '100%', padding: '0.3rem 0.5rem', fontSize: '0.85rem' }} autoFocus />
                    ) : (
                      <strong>{item.nome}</strong>
                    )}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <button className="btn-primary" onClick={() => { setEditandoId(item.id); }}
                        style={{ padding: '0.4rem 0.6rem', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', boxShadow: 'none' }}
                        title="Editar parâmetros">
                        <Edit2 size={14} /> Configurar
                      </button>
                      <button className="btn-primary" onClick={() => { setRenameId(item.id); setRenameVal(item.nome); }}
                        style={{ padding: '0.4rem 0.6rem', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', boxShadow: 'none' }}
                        title="Renomear">
                        <Edit2 size={14} />
                      </button>
                      <button className="btn-primary" onClick={() => handleClone(item.id)}
                        style={{ padding: '0.4rem 0.6rem', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', boxShadow: 'none' }}
                        title="Duplicar">
                        <Copy size={14} />
                      </button>
                      <button className="btn-primary" onClick={() => handleDelete(item.id)}
                        style={{ padding: '0.4rem 0.6rem', fontSize: '0.8rem', background: 'transparent', border: '1px solid var(--danger)', color: 'var(--danger)', boxShadow: 'none' }}
                        title="Excluir">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
