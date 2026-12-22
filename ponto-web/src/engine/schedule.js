/**
 * Resolução da jornada prevista para um dia.
 * Suporta: Fixa, Escala Flexível (cíclica), Escala Mensal, Turno Noturno,
 * Eventual, jornada por exceção (override) e feriados.
 */

import { toMinutes, weekdayKey, isHoliday, diffDays, parseDate } from './time.js';

export function normalizarPeriodos(periodos = []) {
  return (periodos || [])
    .filter((p) => p && p.entrada && p.saida)
    .map((p) => {
      const entradaMin = toMinutes(p.entrada);
      let saidaMin = toMinutes(p.saida);
      let cruzaMeiaNoite = false;
      if (saidaMin <= entradaMin) {
        saidaMin += 1440;
        cruzaMeiaNoite = true;
      }
      return {
        ...p,
        entrada: String(p.entrada).slice(0, 5),
        saida: String(p.saida).slice(0, 5),
        entradaMin,
        saidaMin,
        cruzaMeiaNoite,
        duracaoMin: saidaMin - entradaMin,
        comp: !!p.comp,
      };
    });
}

export function somarPeriodos(periodos = []) {
  return (periodos || []).reduce((acc, p) => acc + (p.duracaoMin || 0), 0);
}

export function intervaloEntrePeriodos(periodos = []) {
  let total = 0;
  for (let i = 1; i < periodos.length; i++) {
    total += Math.max(0, periodos[i].entradaMin - periodos[i - 1].saidaMin);
  }
  return total;
}

export function normalizarNoturno(paramsNoturno = {}, horario = {}) {
  const pctHorario = Number(horario?.adicional_noturno);
  // O toggle "Hora Reduzida" do horário controla a redução no Turno Noturno.
  // Nos demais tipos, vale o padrão dos parâmetros (hora_reduzida_ativa).
  const reducaoAtiva = horario?.tipo === 'Turno Noturno' && horario?.hora_reduzida === false
    ? false
    : paramsNoturno?.hora_reduzida_ativa !== false;
  return {
    ativo: horario?.tipo === 'Turno Noturno'
      || pctHorario > 0
      || horario?.hora_reduzida === true
      || paramsNoturno?.ativo !== false,
    inicio: horario?.noturno_inicio || paramsNoturno?.inicio || '22:00',
    fim: horario?.noturno_fim || paramsNoturno?.fim || '05:00',
    percentual: pctHorario > 0 ? pctHorario : (paramsNoturno?.percentual_adicional ?? 20),
    horaReduzidaMin: reducaoAtiva ? (paramsNoturno?.hora_reduzida_min ?? 52) : 60,
    horaReduzidaSeg: reducaoAtiva ? (paramsNoturno?.hora_reduzida_seg ?? 30) : 0,
  };
}

function resultado({ trabalha, motivo, periodos = [], cargaPrevistaMin, cargaNormalMin, tipo = '', noturno, compensado = false, fechamento = '' }) {
  const normalizados = normalizarPeriodos(periodos);
  const carga = cargaPrevistaMin !== undefined
    ? Math.max(0, cargaPrevistaMin)
    : somarPeriodos(normalizados);
  return {
    trabalha,
    motivo,
    tipo,
    periodos: normalizados,
    cargaPrevistaMin: carga,
    // Carga normal do dia mesmo quando ele é feriado/folga (usada em regras
    // de desconto de DSR em feriados).
    cargaNormalMin: cargaNormalMin !== undefined ? Math.max(0, cargaNormalMin) : carga,
    intervaloPrevistoMin: intervaloEntrePeriodos(normalizados),
    noturno,
    compensado: !!compensado,
    fechamento: fechamento || '',
  };
}

function cargaDoDia(dia, periodos) {
  const cargaInformada = toMinutes(dia?.carga_diaria);
  const soma = somarPeriodos(periodos);
  // Respeita o modo escolhido na tela:
  // - modo_periodos === false: usa a carga diária informada;
  // - modo_periodos === true: usa a soma dos períodos;
  // - ausente (Fixa): usa os períodos; carga_diaria só como fallback.
  if (dia?.modo_periodos === false) return cargaInformada > 0 ? cargaInformada : soma;
  if (soma > 0) return soma;
  return cargaInformada;
}

/**
 * @param {object} input
 * @param {object|null} input.horario Horário cadastrado
 * @param {string} input.data YYYY-MM-DD
 * @param {string} [input.dataInicioEscala] Início da escala (funcionário/horário)
 * @param {object|null} [input.jornadaOverride] Jornada específica do dia
 * @param {string[]} [input.feriados] Feriados (YYYY-MM-DD)
 * @param {object} [input.params] Parâmetros normalizados
 */
export function resolverJornadaDoDia({
  horario = null,
  data,
  dataInicioEscala = '',
  jornadaOverride = null,
  feriados = [],
  params = {},
}) {
  const noturno = normalizarNoturno(params?.noturno || {}, horario || {});
  const feriado = isHoliday(data, feriados);
  const trabalhaFeriado = params?.geral?.trabalha_feriado === true
    || horario?.trabalha_feriado === true
    || horario?.considerar_feriado_dia_normal === true;

  // 1) Jornada específica do dia (override)
  const override = jornadaOverride?.eventual && !jornadaOverride.periodos && !jornadaOverride.carga_diaria
    ? jornadaOverride.eventual
    : jornadaOverride;
  if (override && (override.periodos?.length || override.carga_diaria)) {
    if (override.folga || override.tipo === 'Folga') {
      return resultado({ trabalha: false, motivo: 'jornada_folga', tipo: 'Jornada', noturno, fechamento: override.fechamento || horario?.fechamento || '' });
    }
    const modoPeriodos = override.modo_periodos !== false;
    const periodos = modoPeriodos ? (override.periodos || []) : [];
    const normalizados = normalizarPeriodos(override.periodos || []);
    const carga = modoPeriodos
      ? (somarPeriodos(normalizados) || toMinutes(override.carga_diaria))
      : (toMinutes(override.carga_diaria) || somarPeriodos(normalizados));
    return resultado({
      trabalha: true,
      motivo: 'jornada',
      tipo: 'Jornada',
      periodos,
      cargaPrevistaMin: carga,
      noturno,
      compensado: override.comp === true || !modoPeriodos,
      fechamento: override.fechamento || horario?.fechamento || '',
    });
  }

  if (!horario) {
    return resultado({ trabalha: false, motivo: 'sem_horario', noturno });
  }
  if (horario.ativo === false) {
    return resultado({ trabalha: false, motivo: 'inativo', tipo: horario.tipo, noturno, fechamento: horario.fechamento || '' });
  }

  // 2) Eventual (jornada avulsa)
  if (horario.tipo === 'Eventual') {
    const ev = horario.eventual || {};
    const modoPeriodos = ev.modo_periodos !== false;
    const periodos = modoPeriodos ? (ev.periodos || []) : [];
    const normalizados = normalizarPeriodos(ev.periodos || []);
    const carga = modoPeriodos
      ? (somarPeriodos(normalizados) || toMinutes(ev.carga_diaria))
      : (toMinutes(ev.carga_diaria) || somarPeriodos(normalizados));
    return resultado({
      trabalha: true,
      motivo: 'eventual',
      tipo: 'Eventual',
      periodos,
      cargaPrevistaMin: carga,
      noturno,
      compensado: !modoPeriodos || ev.comp === true,
      fechamento: ev.fechamento || horario.fechamento || '',
    });
  }

  // 3) Escala Flexível / cíclica
  if (horario.tipo === 'Escala Flexível' || horario.tipo === 'Escala Flexivel') {
    const dias = horario.dias_escala || [];
    if (!dias.length) {
      return resultado({ trabalha: false, motivo: 'escala_sem_dias', tipo: horario.tipo, noturno });
    }
    const inicio = dataInicioEscala || horario.data_inicio_escala || '';
    if (!inicio) {
      return resultado({ trabalha: false, motivo: 'escala_sem_inicio', tipo: horario.tipo, noturno });
    }
    const diferenca = diffDays(inicio, data);
    if (diferenca < 0) {
      return resultado({ trabalha: false, motivo: 'escala_antes_inicio', tipo: horario.tipo, noturno });
    }
    const diaEscala = dias[diferenca % dias.length];
    if (!diaEscala || diaEscala.tipo !== 'Trabalho') {
      return resultado({ trabalha: false, motivo: 'escala_folga', tipo: horario.tipo, noturno });
    }
    const modoPeriodos = diaEscala.modo_periodos !== false;
    const periodos = modoPeriodos ? (diaEscala.periodos || []) : [];
    const normalizados = normalizarPeriodos(diaEscala.periodos || []);
    const carga = modoPeriodos
      ? (somarPeriodos(normalizados) || toMinutes(diaEscala.carga_diaria))
      : (toMinutes(diaEscala.carga_diaria) || somarPeriodos(normalizados));
    return resultado({
      trabalha: true,
      motivo: 'escala',
      tipo: horario.tipo,
      periodos,
      cargaPrevistaMin: carga,
      noturno,
      compensado: !modoPeriodos || diaEscala.comp === true,
      fechamento: diaEscala.fechamento || horario.fechamento || '',
    });
  }

  // 4) Escala Mensal
  if (horario.tipo === 'Escala Mensal' && horario.dias_mes) {
    const diaMes = parseDate(data).getDate();
    const item = Array.isArray(horario.dias_mes)
      ? horario.dias_mes.find((d) => Number(d.dia) === diaMes)
      : horario.dias_mes[String(diaMes).padStart(2, '0')] || horario.dias_mes[diaMes];
    if (!item || item.tipo === 'Folga') {
      return resultado({ trabalha: false, motivo: 'escala_mensal_folga', tipo: horario.tipo, noturno });
    }
    const modoPeriodos = item.modo_periodos !== false;
    const periodos = modoPeriodos ? (item.periodos || []) : [];
    const normalizados = normalizarPeriodos(item.periodos || []);
    const carga = modoPeriodos
      ? (somarPeriodos(normalizados) || toMinutes(item.carga_diaria))
      : (toMinutes(item.carga_diaria) || somarPeriodos(normalizados));
    return resultado({
      trabalha: true,
      motivo: 'escala_mensal',
      tipo: horario.tipo,
      periodos,
      cargaPrevistaMin: carga,
      noturno,
      compensado: !modoPeriodos || item.comp === true,
      fechamento: item.fechamento || horario.fechamento || '',
    });
  }

  // 5) Fixa / Turno Noturno (mapa por dia da semana)
  const dia = horario.dias?.[weekdayKey(data)];
  if (!dia || !dia.ativo) {
    return resultado({ trabalha: false, motivo: 'folga', tipo: horario.tipo, noturno });
  }
  if (feriado && !trabalhaFeriado) {
    const periodosDia = normalizarPeriodos(dia.periodos || []);
    const cargaNormal = cargaDoDia(dia, periodosDia);
    return resultado({
      trabalha: false,
      motivo: 'feriado',
      tipo: horario.tipo,
      noturno,
      cargaPrevistaMin: 0,
      cargaNormalMin: cargaNormal,
      fechamento: dia.fechamento || horario.fechamento || '',
    });
  }

  // Compensação semanal: vale a carga diária informada, sem períodos fixos.
  if (horario.compensacao_semanal === true) {
    const carga = toMinutes(dia.carga_diaria);
    if (carga > 0) {
      return resultado({
        trabalha: true,
        motivo: 'fixa',
        tipo: horario.tipo,
        periodos: [],
        cargaPrevistaMin: carga,
        noturno,
        compensado: true,
        fechamento: dia.fechamento || horario.fechamento || '',
      });
    }
  }

  const periodos = dia.periodos || [];
  const normalizados = normalizarPeriodos(periodos);
  const carga = cargaDoDia(dia, normalizados);
  // Sem períodos válidos (ex.: só carga diária cadastrada): usa apenas a carga.
  const periodosValidos = normalizados.length > 0 ? periodos : [];
  return resultado({
    trabalha: true,
    motivo: 'fixa',
    tipo: horario.tipo,
    periodos: periodosValidos,
    cargaPrevistaMin: carga,
    noturno,
    compensado: dia.comp === true,
    fechamento: dia.fechamento || horario.fechamento || '',
  });
}
