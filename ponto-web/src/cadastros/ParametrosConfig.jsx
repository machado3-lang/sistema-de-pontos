import { useState } from 'react';
import { Clock, Moon, Sun, AlertTriangle, Calendar, Percent, X, Save } from 'lucide-react';

const DIAS_SEMANA = [
  ['dom', 'Domingo'],
  ['seg', 'Segunda'],
  ['ter', 'Terça'],
  ['qua', 'Quarta'],
  ['qui', 'Quinta'],
  ['sex', 'Sexta'],
  ['sab', 'Sábado'],
];

const parseHoraMin = (valor) => {
  const [h, m] = String(valor || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

const formatMin = (min) => {
  const n = Math.max(0, Math.round(min || 0));
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
};

function mergeConfig(base, extra) {
  const out = JSON.parse(JSON.stringify(base));
  for (const [chave, valor] of Object.entries(extra || {})) {
    if (
      out[chave] && typeof out[chave] === 'object' && !Array.isArray(out[chave])
      && valor && typeof valor === 'object' && !Array.isArray(valor)
    ) {
      out[chave] = { ...out[chave], ...valor };
    } else {
      out[chave] = valor;
    }
  }
  if (out.dsr && !['media_he', 'mensal'].includes(out.dsr.modulo_calc_dsr)) {
    out.dsr.modulo_calc_dsr = 'media_he';
  }
  // Campos técnicos agora ficam em Configurações (globais), não nos parâmetros.
  if (out.geral) {
    delete out.geral.email_aej;
    delete out.geral.arredondamento_minutos;
    delete out.geral.fechamento_horas;
  }
  // Migra parâmetros antigos: domingos_feriados → domingos + feriados.
  if (out.horas_extras?.domingos_feriados) {
    const legado = out.horas_extras.domingos_feriados;
    const extraDomingos = extra?.horas_extras?.domingos;
    const extraFeriados = extra?.horas_extras?.feriados;
    if (!extraDomingos) out.horas_extras.domingos = { ...out.horas_extras.domingos, ...legado };
    if (!extraFeriados) out.horas_extras.feriados = { ...out.horas_extras.feriados, ...legado };
    delete out.horas_extras.domingos_feriados;
  }
  return out;
}

const CONFIG_PADRAO = {
  geral: {
    trabalha_feriado: false,
  },
  noturno: {
    ativo: true,
    percentual_adicional: 20,
    hora_reduzida_ativa: true,
    hora_reduzida_min: 52,
    hora_reduzida_seg: 30,
    inicio: '22:00',
    fim: '05:00',
    modo_exibicao: 'separado',
  },
  horas_extras: {
    dias_uteis: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
    sabados: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
    domingos: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    feriados: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    trabalho_em_folga: { ativo: true, faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    separar_noturno: true,
    agrupar_por_percentual: true,
  },
  banco_horas: {
    ativo: false,
    limite_positivo: 40,
    limite_negativo: 10,
    controle_saldo: 'diario',
    multiplicador: 1,
    incluir_extras: true,
    creditos_dias: {
      dias_uteis: true,
      sabados: true,
      domingos: true,
      feriados: true,
      trabalho_em_folga: true,
    },
    extras_para_banco: 'todas',
    credito_modo: 'integral',
    credito_apos_min: 0,
    credito_percentual: 100,
    incluir_faltas: true,
    incluir_atrasos: true,
  },
  faltas_atrasos: {
    nao_descontar_faltas_de_normais: false,
  },
  clt_art58: {
    metodo: 'clt_completo',
    tolerancia_entrada_minutos: 10,
    tolerancia_saida_minutos: 10,
    limite_por_batida_minutos: 5,
    limite_diario_minutos: 10,
    janela_minutos: 240,
  },
  intervalo: {
    tolerancia_minutos: 5,
    interjornada_minima: '11:00',
    interjornada_extra_ativa: false,
    interjornada_dsr_ativa: false,
    interjornada_dsr_minima: '35:00',
    interjornada_dsr_extra_ativa: false,
  },
  dsr: {
    dias_semana: ['dom', 'sab'],
    horas_total: '',
    percentual_sobre_he: 100,
    inclui_feriados: true,
    modulo_calc_dsr: 'media_he', // 'media_he' | 'mensal'
    primeiro_dia_semana: 'seg',
    descontar_faltas: true,
    maximo_faltas_horas: null,
    descontar_somente_dia_inteiro: false,
    modo_desconto: 'integral',
    desconto_feriados: 'nunca',
  },
};

const SECOES = [
  {
    chave: 'noturno', titulo: 'Adicional Noturno (Art. 73 CLT)',
    descricao: 'Configuração do adicional noturno — hora reduzida de 52min30s entre 22h e 5h.',
    icone: <Moon size={18} />,
    campos: [
      { chave: 'ativo', label: 'Ativar adicional noturno', tipo: 'toggle', ajuda: 'Turno Noturno sempre aplica o adicional; nos demais tipos este toggle liga/desliga a janela noturna.' },
      { chave: 'percentual_adicional', label: '% Adicional Noturno', tipo: 'percent', min: 0, max: 100, sufixo: '%' },
      { chave: 'hora_reduzida_ativa', label: 'Aplicar hora reduzida', tipo: 'toggle', ajuda: 'Usa o fator de hora reduzida (52:30 por padrão). No Turno Noturno o toggle do horário pode sobrescrever.' },
      { chave: 'hora_reduzida_min', label: 'Hora Reduzida (minutos)', tipo: 'number', min: 30, max: 60, sufixo: 'min' },
      { chave: 'hora_reduzida_seg', label: 'Hora Reduzida (segundos)', tipo: 'number', min: 0, max: 59, sufixo: 'seg' },
      { chave: 'inicio', label: 'Início Período Noturno', tipo: 'time' },
      { chave: 'fim', label: 'Fim Período Noturno', tipo: 'time' },
      { chave: 'modo_exibicao', label: 'Exibição das horas noturnas', tipo: 'select', opcoes: [['separado', 'Normais + Extra (separado)'], ['total', 'Somente total (normais + extras)']] },
    ],
  },
  {
    chave: 'geral', titulo: 'Feriados e Domingos',
    descricao: 'Defina como feriados são tratados. Para domingo, o próprio horário já define se é dia trabalhado; o percentual de domingo fica em Horas Extras.',
    icone: <Calendar size={18} />,
    campos: [
      { chave: 'trabalha_feriado', label: 'Considerar feriado como dia normal', tipo: 'toggle', ajuda: 'Quando ligado, o feriado tem jornada prevista normal e as horas extras usam o percentual de dias úteis. Quando desligado, trabalhar no feriado segue a regra de feriado (previsto 0 / extra de feriado).' },
    ],
  },
  {
    chave: 'horas_extras', titulo: 'Horas Extras',
    descricao: 'Percentuais de acréscimo — duas faixas por tipo de dia. A 2ª faixa aplica-se ao excedente do limite da 1ª.',
    icone: <Clock size={18} />,
    campos: [
      { chave: 'dias_uteis', titulo: 'Segunda a Sexta', sub: [
        { chave: 'faixa1_limite', label: 'Limite 1ª faixa', tipo: 'number', min: 0, max: 480, sufixo: 'min' },
        { chave: 'faixa1_pct', label: '% 1ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
        { chave: 'faixa2_pct', label: '% 2ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
      ]},
      { chave: 'sabados', titulo: 'Sábado', sub: [
        { chave: 'faixa1_limite', label: 'Limite 1ª faixa', tipo: 'number', min: 0, max: 480, sufixo: 'min' },
        { chave: 'faixa1_pct', label: '% 1ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
        { chave: 'faixa2_pct', label: '% 2ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
      ]},
      { chave: 'domingos', titulo: 'Domingo', sub: [
        { chave: 'faixa1_limite', label: 'Limite 1ª faixa', tipo: 'number', min: 0, max: 480, sufixo: 'min' },
        { chave: 'faixa1_pct', label: '% 1ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
        { chave: 'faixa2_pct', label: '% 2ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
      ]},
      { chave: 'feriados', titulo: 'Feriado', sub: [
        { chave: 'faixa1_limite', label: 'Limite 1ª faixa', tipo: 'number', min: 0, max: 480, sufixo: 'min' },
        { chave: 'faixa1_pct', label: '% 1ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
        { chave: 'faixa2_pct', label: '% 2ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
      ]},
      { chave: 'trabalho_em_folga', titulo: 'Trabalho em Folga', sub: [
        { chave: 'ativo', label: 'Usar regra própria para trabalho em folga', tipo: 'toggle' },
        { chave: 'faixa1_limite', label: 'Limite 1ª faixa', tipo: 'number', min: 0, max: 480, sufixo: 'min', depende: 'ativo' },
        { chave: 'faixa1_pct', label: '% 1ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%', depende: 'ativo' },
        { chave: 'faixa2_pct', label: '% 2ª faixa', tipo: 'percent', min: 0, max: 200, sufixo: '%', depende: 'ativo' },
      ]},
      { chave: 'separar_noturno', label: 'Separar extras diurnas e noturnas', tipo: 'toggle', ajuda: 'Exibe a quebra diurna/noturna na Apuração e no Espelho. Desligado mostra o total agrupado.' },
      { chave: 'agrupar_por_percentual', label: 'Agrupar extras de mesmo percentual', tipo: 'toggle', ajuda: 'Agrupa nos totais as extras que têm o mesmo percentual (ex.: 100% de dias úteis + domingo/feriado).' },
    ],
  },
  {
    chave: 'banco_horas', titulo: 'Banco de Horas',
    descricao: 'Compensação de jornada — defina quais extras compõem o banco (tipo de dia, faixa e quantidade) e quais faltas/atrasos debitam.',
    icone: <Calendar size={18} />,
    campos: [
      { chave: 'ativo', label: 'Banco de Horas Ativo', tipo: 'toggle' },
      { chave: 'limite_positivo', label: 'Limite Máximo Positivo', tipo: 'number', min: 0, max: 200, sufixo: 'h', depende: 'ativo' },
      { chave: 'limite_negativo', label: 'Limite Máximo Negativo', tipo: 'number', min: 0, max: 100, sufixo: 'h', depende: 'ativo' },
      { chave: 'controle_saldo', label: 'Controle do Saldo', tipo: 'select', opcoes: [['diario', 'Diário'], ['mensal', 'Mensal']], depende: 'ativo' },
      { chave: 'multiplicador', label: 'Multiplicador de crédito (1 = 100%)', tipo: 'number', min: 0, max: 10, sufixo: 'x', depende: 'ativo' },
      { chave: 'incluir_extras', label: 'Incluir extras no banco', tipo: 'toggle', depende: 'ativo' },
      { chave: 'creditos_dias', label: 'Tipos de dia que compõem o banco', tipo: 'dias_credito_banco', depende: 'ativo' },
      { chave: 'extras_para_banco', label: 'Faixas que compõem o banco', tipo: 'select', opcoes: [['todas', 'Todas as faixas'], ['primeira_faixa', 'Somente 1ª faixa'], ['ultima_faixa', 'Somente última faixa']], depende: 'incluir_extras' },
      { chave: 'credito_modo', label: 'Regra de crédito', tipo: 'select', opcoes: [['integral', 'Integral (todo extra elegível)'], ['excedente', 'Somente o excedente acima de X min/dia'], ['a_partir_limite', 'Tudo, se atingir X min/dia'], ['percentual', 'Percentual do extra elegível']], depende: 'incluir_extras' },
      { chave: 'credito_apos_min', label: 'X (minutos/dia)', tipo: 'number', min: 0, max: 600, sufixo: 'min', depende: 'incluir_extras' },
      { chave: 'credito_percentual', label: 'Percentual do extra para o banco', tipo: 'number', min: 0, max: 100, sufixo: '%', depende: 'incluir_extras' },
      { chave: 'incluir_faltas', label: 'Incluir faltas de dia inteiro no banco', tipo: 'toggle', depende: 'ativo' },
      { chave: 'incluir_atrasos', label: 'Incluir atrasos parciais no banco', tipo: 'toggle', depende: 'ativo' },
    ],
  },
  {
    chave: 'faltas_atrasos', titulo: 'Faltas e Atrasos',
    descricao: 'O débito é separado em falta de dia inteiro e atraso parcial. As tolerâncias seguem o Art. 58 e o desconto de DSR fica na aba DSR.',
    icone: <AlertTriangle size={18} />,
    campos: [
      { chave: 'nao_descontar_faltas_de_normais', label: 'Não descontar faltas das horas normais', tipo: 'toggle', ajuda: 'Quando desligado, as horas normais ficam limitadas ao previsto; quando ligado, considera o total trabalhado como normal.' },
    ],
  },
  {
    chave: 'intervalo', titulo: 'Intervalo / Interjornada',
    descricao: 'Intervalo intrajornada (refeição), descanso mínimo entre jornadas (Art. 66 CLT — sugestão 11:00) e bloco semanal de 35h (11h + 24h de DSR), ambos editáveis.',
    icone: <Clock size={18} />,
    campos: [
      { chave: 'tolerancia_minutos', label: 'Tolerância do intervalo (min)', tipo: 'number', min: 0, max: 120, sufixo: 'min' },
      { chave: 'interjornada_minima', label: 'Descanso mínimo de interjornada', tipo: 'duracao' },
      { chave: 'interjornada_extra_ativa', label: 'Contabilizar interjornada não cumprida como hora extra', tipo: 'toggle' },
      { chave: 'interjornada_dsr_ativa', label: 'Validar descanso semanal de 35h (interjornada + DSR)', tipo: 'toggle' },
      { chave: 'interjornada_dsr_minima', label: 'Descanso mínimo semanal (11h + 24h DSR)', tipo: 'duracao' },
      { chave: 'interjornada_dsr_extra_ativa', label: 'Contabilizar falta do bloco 35h como hora extra', tipo: 'toggle', depende: 'interjornada_dsr_ativa' },
    ],
  },
  {
    chave: 'clt_art58', titulo: 'Tolerância Art. 58 CLT',
    descricao: 'Método "Completo" segue a Súmula 366/TST: por batida ≤5min acumula, >5min auto; soma diária >10min contabiliza tudo.',
    icone: <Sun size={18} />,
    campos: [
      { chave: 'metodo', label: 'Método de Cálculo', tipo: 'select', opcoes: [['simples', 'Simples (tolerância fixa)'], ['clt_completo', 'Completo (Art. 58 + Súmula 366/TST)']] },
      { chave: 'tolerancia_entrada_minutos', label: 'Tol. Entrada (só método Simples)', tipo: 'number', min: 0, max: 30, sufixo: 'min' },
      { chave: 'tolerancia_saida_minutos', label: 'Tol. Saída (só método Simples)', tipo: 'number', min: 0, max: 30, sufixo: 'min' },
      { chave: 'limite_por_batida_minutos', label: 'Limite por batida (método Completo)', tipo: 'number', min: 0, max: 30, sufixo: 'min' },
      { chave: 'limite_diario_minutos', label: 'Limite diário (método Completo)', tipo: 'number', min: 0, max: 60, sufixo: 'min' },
      { chave: 'janela_minutos', label: 'Janela de casamento da batida', tipo: 'number', min: 0, max: 720, sufixo: 'min' },
    ],
  },
  {
    chave: 'dsr', titulo: 'DSR — Descanso Semanal Remunerado',
    descricao: 'Dias e horas de descanso (EC 141/2026 e Portaria MTE 2.041/2026). O total semanal é dividido entre os dias de DSR; ao perder o DSR, o desconto é consolidado em um único dia com o valor total (ex.: 07:00). O reflexo das horas extras corresponde a 1/6 do total semanal.',
    icone: <Percent size={18} />,
    campos: [
      { chave: 'dias_semana', label: 'Dias de DSR na semana', tipo: 'dias_semana' },
      { chave: 'horas_total', label: 'Horas de DSR (total semanal)', tipo: 'horas_dsr' },
      { chave: 'percentual_sobre_he', label: '% sobre reflexo de HE (1/6 = 100%)', tipo: 'percent', min: 0, max: 200, sufixo: '%' },
      { chave: 'modulo_calc_dsr', label: 'Apuração do Reflexo de HE', tipo: 'select', opcoes: [['media_he', 'Semanal'], ['mensal', 'Mensal']] },
      { chave: 'primeiro_dia_semana', label: 'Primeiro dia da semana', tipo: 'select', opcoes: [['seg', 'Segunda-feira'], ['dom', 'Domingo']] },
      { chave: 'inclui_feriados', label: 'Incluir Feriados nos Dias de DSR', tipo: 'toggle' },
      { chave: 'descontar_faltas', label: 'Descontar DSR por Faltas', tipo: 'toggle' },
      { chave: 'maximo_faltas_horas', label: 'Descontar ao faltar (horas/semana)', tipo: 'number', min: 0, max: 60, sufixo: 'h', depende: 'descontar_faltas' },
      { chave: 'descontar_somente_dia_inteiro', label: 'Descontar somente quando faltar o dia todo', tipo: 'toggle', depende: 'descontar_faltas' },
      { chave: 'modo_desconto', label: 'Modo de desconto do DSR', tipo: 'select', opcoes: [['integral', 'Integral ao atingir o limite'], ['proporcional', 'Proporcional às horas de falta']], depende: 'descontar_faltas' },
      { chave: 'desconto_feriados', label: 'Desconto DSR em feriados', tipo: 'select', opcoes: [['nunca', 'Nunca descontar feriado'], ['somente_descanso', 'Descontar apenas horas de descanso (valor do DSR)'], ['horas_normais', 'Descontar horas normais do feriado (carga do dia)']], depende: 'descontar_faltas', ajuda: 'Aplicado quando o DSR é perdido em uma semana com feriado: além do DSR semanal, desconta no feriado o valor do DSR ou a carga normal do dia. Feriado que coincide com dia de DSR não é descontado duas vezes.' },
    ],
  },
];

function Campo({ secao, campo, config, onChange, onChangeDiasDsr }) {
  const inputStyle = { padding: '0.4rem 0.6rem', fontSize: '0.85rem', width: '80px', textAlign: 'center' };

  if (campo.tipo === 'dias_semana') {
    const atuais = Array.isArray(config[secao]?.dias_semana) ? config[secao].dias_semana : ['dom', 'sab'];
    const primeiro = atuais[0] || 'dom';
    const segundo = atuais[1] || '';
    const repetido = Boolean(segundo && primeiro === segundo);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', fontSize: '0.85rem' }}>
        <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            1º dia do DSR
            <select className="form-input" value={primeiro} onChange={e => onChangeDiasDsr(0, e.target.value)} style={{ ...inputStyle, width: '120px' }}>
              {DIAS_SEMANA.map(([valor, label]) => <option key={valor} value={valor}>{label}</option>)}
            </select>
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)' }}>
            2º dia do DSR
            <select className="form-input" value={segundo} onChange={e => onChangeDiasDsr(1, e.target.value)} style={{ ...inputStyle, width: '120px' }}>
              <option value="">Sem 2º dia</option>
              {DIAS_SEMANA.map(([valor, label]) => <option key={valor} value={valor}>{label}</option>)}
            </select>
          </label>
        </div>
        {repetido && (
          <span style={{ fontSize: '0.75rem', color: 'var(--danger)' }}>
            Escolha dias diferentes para o 1º e o 2º DSR.
          </span>
        )}
      </div>
    );
  }

  if (campo.tipo === 'horas_dsr') {
    const valor = config[secao]?.horas_total || '';
    const atuais = Array.isArray(config[secao]?.dias_semana) ? config[secao].dias_semana : ['dom', 'sab'];
    const dias = [...new Set(atuais.filter(Boolean))];
    const totalMin = parseHoraMin(valor);
    const base = dias.length > 0 ? Math.floor(totalMin / dias.length) : 0;
    let resto = dias.length > 0 ? totalMin % dias.length : 0;
    const partes = dias.map((dia) => {
      const extra = resto > 0 ? 1 : 0;
      if (resto > 0) resto -= 1;
      const label = DIAS_SEMANA.find(([v]) => v === dia)?.[1] || dia;
      return `${label}: ${formatMin(base + extra)}`;
    });
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', fontSize: '0.85rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <span style={{ color: 'var(--text-secondary)', minWidth: '120px' }}>{campo.label}</span>
          <input
            type="time"
            className="form-input"
            value={valor}
            onChange={e => onChange(secao, campo.chave, null, e.target.value)}
            style={{ ...inputStyle, width: '110px' }}
          />
          <span style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>HH:MM</span>
        </div>
        <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', paddingLeft: '128px' }}>
          Informe a jornada semanal ÷ 6 (ex.: 42h → 07:00).
          {totalMin > 0 && dias.length > 0 && (
            <> Divisão: <strong style={{ color: 'var(--text-secondary)' }}>{partes.join(' + ')}</strong> (total {formatMin(totalMin)}).</>
          )}
        </span>
      </div>
    );
  }

  if (campo.sub) {
    const obj = config[secao]?.[campo.chave] || {};
    const pode = !campo.depende || config[secao]?.[campo.depende];
    if (!pode) return null;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
        {campo.titulo && (
          <strong style={{ fontSize: '0.85rem', color: 'var(--accent-primary)' }}>{campo.titulo}</strong>
        )}
        {campo.sub.map(sub => {
          if (sub.depende && !obj[sub.depende]) return null;
          if (sub.tipo === 'toggle') {
            return (
              <label key={sub.chave} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                <input
                  type="checkbox"
                  checked={obj[sub.chave] !== false}
                  onChange={e => onChange(secao, campo.chave, sub.chave, e.target.checked)}
                  style={{ accentColor: 'var(--accent-primary)' }}
                />
                {sub.label}
              </label>
            );
          }
          return (
            <label key={sub.chave} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              {sub.label}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <input
                  type={sub.tipo === 'percent' ? 'number' : sub.tipo}
                  className="form-input"
                  value={obj[sub.chave] ?? ''}
                  min={sub.min}
                  max={sub.max}
                  onChange={e => onChange(secao, campo.chave, sub.chave, sub.tipo === 'number' || sub.tipo === 'percent' ? Number(e.target.value) : e.target.value)}
                  style={{ ...inputStyle, width: '100%' }}
                />
                {sub.sufixo && <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', minWidth: '28px' }}>{sub.sufixo}</span>}
              </div>
            </label>
          );
        })}
      </div>
    );
  }

  if (campo.tipo === 'toggle') {
    const valor = config[secao]?.[campo.chave];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
          <input type="checkbox" checked={!!valor} onChange={e => onChange(secao, campo.chave, null, e.target.checked)} style={{ accentColor: 'var(--accent-primary)' }} />
          {campo.label}
        </label>
        {campo.ajuda && <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{campo.ajuda}</span>}
      </div>
    );
  }

  if (campo.tipo === 'dias_credito_banco') {
    const obj = {
      dias_uteis: true, sabados: true, domingos: true, feriados: true, trabalho_em_folga: true,
      ...(config[secao]?.[campo.chave] || {}),
    };
    const labels = [
      ['dias_uteis', 'Segunda a Sexta'],
      ['sabados', 'Sábado'],
      ['domingos', 'Domingo'],
      ['feriados', 'Feriado'],
      ['trabalho_em_folga', 'Trabalho em Folga'],
    ];
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{campo.label}</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem' }}>
          {labels.map(([chave, label]) => (
            <label key={chave} style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.8rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={obj[chave] !== false}
                onChange={e => onChange(secao, campo.chave, chave, e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)' }}
              />
              {label}
            </label>
          ))}
        </div>
      </div>
    );
  }

  if (campo.tipo === 'duracao') {
    const valor = config[secao]?.[campo.chave] ?? '';
    return (
      <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
        {campo.label}
        <input
          type="text"
          className="form-input"
          value={valor}
          placeholder="HH:MM"
          onChange={e => onChange(secao, campo.chave, null, e.target.value)}
          style={{ ...inputStyle, width: '110px', textAlign: 'left' }}
        />
      </label>
    );
  }

  if (campo.tipo === 'select') {
    const valor = config[secao]?.[campo.chave];
    return (
      <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
        {campo.label}
        <select className="form-input" value={valor || ''} onChange={e => onChange(secao, campo.chave, null, e.target.value)} style={{ ...inputStyle, width: '100%', textAlign: 'left' }}>
          {(campo.opcoes || []).map(([val, label]) => (
            <option key={val} value={val}>{label}</option>
          ))}
        </select>
        {campo.ajuda && <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{campo.ajuda}</span>}
      </label>
    );
  }

  const valor = config[secao]?.[campo.chave];
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: '0.3rem', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
      {campo.label}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
        <input
          type={campo.tipo === 'percent' ? 'number' : campo.tipo}
          className="form-input"
          value={valor ?? ''}
          min={campo.min}
          max={campo.max}
          onChange={e => onChange(secao, campo.chave, null, campo.tipo === 'number' || campo.tipo === 'percent' ? Number(e.target.value) : e.target.value)}
          style={{ ...inputStyle, width: '100%', textAlign: campo.tipo === 'time' ? 'left' : (campo.tipo === 'text' ? 'left' : 'center') }}
        />
        {campo.sufixo && <span style={{ color: 'var(--text-muted)', fontSize: '0.75rem', minWidth: '28px' }}>{campo.sufixo}</span>}
      </div>
      {campo.ajuda && <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', lineHeight: 1.4 }}>{campo.ajuda}</span>}
    </label>
  );
}

export default function ParametrosConfig({ initialConfig, nome, onSave, onVoltar }) {
  const [config, setConfig] = useState(() => mergeConfig(CONFIG_PADRAO, initialConfig));
  const [salvo, setSalvo] = useState(false);
  const [abaAtiva, setAbaAtiva] = useState(SECOES[0].chave);

  const handleChange = (secao, chave, subChave, valor) => {
    setConfig(prev => {
      const novaSecao = { ...prev[secao] };
      if (subChave) {
        novaSecao[chave] = { ...novaSecao[chave], [subChave]: valor };
      } else {
        novaSecao[chave] = valor;
      }
      return { ...prev, [secao]: novaSecao };
    });
    setSalvo(false);
  };

  const handleDiasDsr = (indice, valor) => {
    setConfig(prev => {
      const atuais = Array.isArray(prev.dsr?.dias_semana) ? [...prev.dsr.dias_semana] : ['dom', 'sab'];
      atuais[indice] = valor;
      return { ...prev, dsr: { ...prev.dsr, dias_semana: atuais } };
    });
    setSalvo(false);
  };

  const handleSalvar = () => {
    if (onSave) onSave(config);
    setSalvo(true);
    setTimeout(() => setSalvo(false), 3000);
  };

  const handleResetar = () => {
    const padrao = JSON.parse(JSON.stringify(CONFIG_PADRAO));
    setConfig(padrao);
    if (onSave) onSave(padrao);
    setSalvo(true);
    setTimeout(() => setSalvo(false), 3000);
  };

  return (
    <div className="fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontWeight: 600, display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Clock size={20} /> {nome || 'Parâmetros da Folha de Ponto'}
        </h3>
        <button className="btn-primary" onClick={onVoltar} style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-primary)', boxShadow: 'none', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <X size={16} /> Voltar
        </button>
      </div>

      <div className="glass-card" style={{ padding: '1rem' }}>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
          {SECOES.map(s => (
            <button key={s.chave} className="btn-primary" onClick={() => setAbaAtiva(s.chave)} style={{
              display: 'flex', alignItems: 'center', gap: '6px', padding: '0.5rem 1rem',
              background: abaAtiva === s.chave ? 'var(--accent-gradient)' : 'transparent',
              color: abaAtiva === s.chave ? 'white' : 'var(--text-secondary)',
              boxShadow: 'none', border: '1px solid var(--glass-border)', fontSize: '0.85rem'
            }}>
              {s.icone} {s.titulo.split('(')[0].trim()}
            </button>
          ))}
        </div>
        {SECOES.map(s => {
          if (s.chave !== abaAtiva) return null;
          const secaoKey = s.secao || s.chave;
          const secaoData = config[secaoKey] || {};
          const camposVisiveis = s.campos.filter(c => {
            if (!c.depende) return true;
            if (c.sub) return secaoData[c.depende];
            return secaoData[c.depende];
          });
          return (
            <div key={s.chave} className="fade-in" style={{ padding: '1rem 0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                {s.icone}
                <h4 style={{ fontSize: '0.95rem', fontWeight: 600, margin: 0 }}>{s.titulo}</h4>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>{s.descricao}</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '0.75rem', alignItems: 'start' }}>
                {camposVisiveis.map(c => (
                  <div
                    key={c.chave}
                    style={{
                      background: 'rgba(0,0,0,0.12)',
                      border: '1px solid var(--glass-border)',
                      borderRadius: '10px',
                      padding: '0.85rem',
                      gridColumn: ['dias_semana', 'horas_dsr'].includes(c.tipo) || (c.tipo === 'toggle' && c.ajuda) || c.ajuda ? '1 / -1' : undefined,
                    }}
                  >
                    <Campo key={c.chave} secao={secaoKey} campo={c} config={config} onChange={handleChange} onChangeDiasDsr={handleDiasDsr} />
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end' }}>
        <button className="btn-primary" onClick={handleResetar} style={{ background: 'transparent', border: '1px solid var(--glass-border)', color: 'var(--text-secondary)', boxShadow: 'none', display: 'flex', alignItems: 'center', gap: '6px' }}>
          Restaurar Padrão
        </button>
        <button className="btn-primary" onClick={handleSalvar} style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <Save size={16} /> {salvo ? 'Salvo!' : 'Salvar Parâmetros'}
        </button>
      </div>
    </div>
  );
}
