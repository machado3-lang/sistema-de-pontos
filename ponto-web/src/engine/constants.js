/**
 * Constantes e parâmetros padrão do motor de cálculo de ponto.
 * Inspirado nas melhores práticas de RHiD (Control iD), Secullum Ponto Web
 * e EzPoint Web (RW Tech).
 */

export const WEEKDAY_KEYS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terca', 'quarta', 'quinta', 'sexta', 'sabado'];
export const WEEKDAY_LABELS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];

export const DAY_TYPES = {
  UTIL: 'dias_uteis',
  SABADO: 'sabados',
  DOMINGO: 'domingos',
  FERIADO: 'feriados',
  // Legado (parâmetros antigos)
  DOMINGO_FERIADO: 'domingos_feriados',
};

export const PUNCH_ORIGINS = {
  ORIGINAL: 'original',
  MANUAL: 'manual',
  PRE_ASSINALADA: 'pre-assinalada',
  DESCONSIDERADA: 'desconsiderada',
};

// Feriados nacionais fixos (mês-dia).
export const FIXED_HOLIDAYS = [
  '01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '12-25',
];

export const DEFAULT_PARAMS = {
  geral: {
    // Fallback de fechamento da madrugada quando o dia do horário não tem
    // o campo `fechamento` preenchido (em horas, ex.: 5 = 05:00).
    fechamento_horas: 5,
    // Arredondamento das batidas em minutos (0 = desligado).
    arredondamento_minutos: 0,
    // E-mail informado no registro tipo 08 do AEJ.
    email_aej: 'desenvolvimento@multicomms.com.br',
    // Reservado: ponto por exceção ainda não implementado.
    ponto_por_excecao: false,
    // Considera trabalho em feriado como dia útil para fins de extra.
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
    // 'separado' = normais + extras (mostra total também); 'total' = só total.
    modo_exibicao: 'separado',
  },
  horas_extras: {
    // 'simples' (uma política por tipo de dia) ou 'avancado' (faixas ordenadas).
    modo: 'simples',
    dias_uteis: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
    sabados: { faixa1_limite: 120, faixa1_pct: 50, faixa2_pct: 100 },
    domingos: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    feriados: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    // Trabalho em dia de folga: regra própria configurável.
    // Quando `ativo: false`, usa os percentuais normais do tipo de dia.
    trabalho_em_folga: { ativo: true, faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    // Legado: usado apenas para migrar parâmetros antigos.
    domingos_feriados: { faixa1_limite: 0, faixa1_pct: 100, faixa2_pct: 100 },
    // 'diario' ou 'mensal' (acúmulo antes de aplicar as faixas).
    acumulo: 'diario',
    separar_noturno: true,
    agrupar_por_percentual: true,
    // Faixas avançadas: [{ limite: 120, pct: 50 }, { limite: 240, pct: 75 }, ...]
    faixas: [],
  },
  banco_horas: {
    ativo: false,
    limite_positivo: 40, // horas
    limite_negativo: 10, // horas
    controle_saldo: 'diario', // 'diario' | 'mensal'
    incluir_extras: true,
    creditos_dias: {
      dias_uteis: true,
      sabados: true,
      domingos: true,
      feriados: true,
      trabalho_em_folga: true,
    },
    // 'todas' | 'primeira_faixa' | 'ultima_faixa'
    extras_para_banco: 'todas',
    // 'integral' | 'excedente' | 'a_partir_limite' | 'percentual'
    credito_modo: 'integral',
    credito_apos_min: 0,
    credito_percentual: 100,
    incluir_faltas: true, // faltas de dia inteiro
    incluir_atrasos: true, // atrasos parciais
    multiplicador: 1,
  },
  faltas_atrasos: {
    nao_descontar_faltas_de_normais: false,
  },
  clt_art58: {
    metodo: 'clt_completo', // 'nenhuma' | 'simples' | 'clt_completo'
    tolerancia_entrada_minutos: 10,
    tolerancia_saida_minutos: 10,
    limite_por_batida_minutos: 5,
    limite_diario_minutos: 10,
    // Janela para casar batida prevista com batida real (cobre horas extras longas).
    janela_minutos: 240,
  },
  intervalo: {
    tolerancia_minutos: 5,
    // Descanso mínimo entre jornadas (Art. 66 CLT) — sugestão 11:00, editável.
    interjornada_minima: '11:00',
    // Se true, a falta de interjornada vira hora extra no dia da nova entrada.
    interjornada_extra_ativa: false,
    // Bloco semanal: 11h de interjornada + 24h de DSR = 35h (editável).
    interjornada_dsr_ativa: false,
    interjornada_dsr_minima: '35:00',
    interjornada_dsr_extra_ativa: false,
  },
  dsr: {
    // Dois dias de repouso semanal (EC 141/2026). Ordem: 1º e 2º dia.
    dias_semana: ['dom', 'sab'],
    // Horas totais de DSR na semana (ex.: 42h / 6 = "07:00").
    // Na semana normal o total é dividido entre os dias configurados; ao
    // perder o DSR, o débito é consolidado em um único dia com o total.
    horas_total: '',
    // Percentual sobre o reflexo legal de 1/6 das horas extras (Portaria 2.041/2026, art. 11, § 7º).
    percentual_sobre_he: 100,
    inclui_feriados: true,
    modulo_calc_dsr: 'media_he', // 'media_he' (semanal) | 'mensal'
    primeiro_dia_semana: 'seg', // 'seg' | 'dom'
    descontar_faltas: true,
    // Horas de falta/atraso na semana para descontar o DSR.
    // null/vazio = não descontar automaticamente; 0 = qualquer falta.
    maximo_faltas_horas: null,
    // Quando true, apenas faltas de dia inteiro contam para o desconto.
    descontar_somente_dia_inteiro: false,
    // 'integral' = perde o DSR ao atingir o limite; 'proporcional' = desconta proporcional.
    modo_desconto: 'integral',
    // Desconto de DSR em feriados quando o DSR é perdido na semana:
    // 'nunca' | 'somente_descanso' (valor do DSR) | 'horas_normais' (carga do dia).
    desconto_feriados: 'nunca',
  },
};

function mergeDeep(base, extra) {
  if (extra === undefined) return base;
  if (extra === null || typeof extra !== 'object' || Array.isArray(extra)) return extra;
  const out = { ...base };
  for (const key of Object.keys(extra)) {
    const b = base?.[key];
    const e = extra[key];
    if (b && typeof b === 'object' && !Array.isArray(b) && e && typeof e === 'object' && !Array.isArray(e)) {
      out[key] = mergeDeep(b, e);
    } else {
      out[key] = e;
    }
  }
  return out;
}

/** Mescla os parâmetros informados com os padrões, sem mutar o original. */
export function normalizarParams(params) {
  const raw = params || {};
  const merged = mergeDeep(DEFAULT_PARAMS, raw);
  // Compatibilidade: parâmetros antigos tinham apenas `domingos_feriados`.
  const legado = raw?.horas_extras?.domingos_feriados;
  if (legado) {
    merged.horas_extras.domingos = { ...legado, ...(raw.horas_extras.domingos || {}) };
    merged.horas_extras.feriados = { ...legado, ...(raw.horas_extras.feriados || {}) };
  }
  return merged;
}

/** Cópia profunda segura para os parâmetros padrão. */
export function paramsPadrao() {
  return JSON.parse(JSON.stringify(DEFAULT_PARAMS));
}
