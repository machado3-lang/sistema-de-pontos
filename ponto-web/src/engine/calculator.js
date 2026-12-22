/**
 * Orquestrador do motor de cálculo.
 * Uma única implementação para Dashboard, Apuração, Relatórios e exportações.
 */

import {
  toMinutes, formatMinutes, eachDate, addDays, weekdayName, dayType, isHoliday,
} from './time.js';
import { normalizarParams } from './constants.js';
import { resolverJornadaDoDia } from './schedule.js';
import { normalizarMarcacoes, emparelharBatidas, somarPares } from './punch.js';
import { aplicarTolerancia } from './tolerance.js';
import { calcularNoturno } from './night.js';
import { calcularExtras, agruparExtrasPorPercentual } from './overtime.js';
import { calcularFaltas } from './absence.js';
import { aplicarJustificativas } from './justification.js';
import { calcularDSR } from './dsr.js';
import { calcularBanco } from './bank.js';
import {
  intervalosDosPares,
  subtrairIntervalos,
  segmentarPorDataENoturno,
  alocarMinutosInteiros,
} from './intervals.js';
import { calcularInterjornadas } from './interjornada.js';

function aplicarExtraInterjornada(linha, params) {
  if (!(linha.interjornadaExtraMin > 0)) return;
  let tipoDia = linha.tipoDia || 'dias_uteis';
  if (tipoDia === 'feriados' && params?.geral?.trabalha_feriado) tipoDia = 'dias_uteis';
  const res = calcularExtras({
    extraMin: linha.interjornadaExtraMin,
    tipoDia,
    params,
  });
  linha.extraMin = (linha.extraMin || 0) + res.extraMin;
  linha.extraDiurnoMin = (linha.extraDiurnoMin || 0) + res.extraDiurnoMin;
  linha.extraNoturnoMin = (linha.extraNoturnoMin || 0) + res.extraNoturnoMin;

  const mapa = new Map();
  for (const g of linha.extrasPorPercentual || []) mapa.set(g.pct, { ...g });
  for (const f of res.faixas) {
    const g = mapa.get(f.pct) || { pct: f.pct, minutos: 0, diurnoMin: 0, noturnoMin: 0 };
    g.minutos += f.minutos;
    g.diurnoMin += f.diurnoMin || 0;
    g.noturnoMin += f.noturnoMin || 0;
    mapa.set(f.pct, g);
  }
  const grupos = [...mapa.values()].filter((g) => g.minutos > 0).sort((a, b) => a.pct - b.pct);
  linha.extrasPorPercentual = grupos;
  linha.extraFaixa1 = grupos[0]?.minutos || 0;
  linha.faixa1Pct = grupos[0]?.pct || 0;
  linha.extraFaixa2 = grupos.slice(1).reduce((acc, g) => acc + g.minutos, 0);
  linha.faixa2Pct = grupos[1]?.pct || 0;
  const totalExtra = grupos.reduce((acc, g) => acc + g.minutos, 0);
  linha.percentualHE = totalExtra > 0
    ? Math.round(grupos.reduce((acc, g) => acc + g.minutos * g.pct, 0) / totalExtra)
    : 0;
  linha.tipoHora = linha.tipoHora && linha.tipoHora !== 'interjornada'
    ? `${linha.tipoHora}+interjornada`
    : 'interjornada';

  const porTipo = { ...(linha.extrasPorTipoDia || {}) };
  const atual = porTipo[tipoDia] || { minutos: 0, diurnoMin: 0, noturnoMin: 0 };
  porTipo[tipoDia] = {
    minutos: (atual.minutos || 0) + res.extraMin,
    diurnoMin: (atual.diurnoMin || 0) + res.extraDiurnoMin,
    noturnoMin: (atual.noturnoMin || 0) + res.extraNoturnoMin,
  };
  linha.extrasPorTipoDia = porTipo;
}

function calcularIntervalo({ pares = [], jornada, params = {} }) {
  if (!pares.length) return { realMin: 0, faltanteMin: 0 };
  let real = 0;
  for (let i = 1; i < pares.length; i++) {
    const anterior = pares[i - 1]?.saida;
    const atual = pares[i]?.entrada;
    if (anterior && atual) real += Math.max(0, atual.minutes - anterior.minutes);
  }
  const previsto = jornada?.intervaloPrevistoMin || 0;
  const tolerancia = params?.intervalo?.tolerancia_minutos || 0;
  const faltante = previsto > 0 ? Math.max(0, previsto - real - tolerancia) : 0;
  return { realMin: real, faltanteMin: faltante };
}

/**
 * Calcula um único dia.
 */
export function calcularDia({
  data,
  funcionario = {},
  horario = null,
  params: paramsRaw = {},
  marcacoes = [],
  correcao = {},
  descartadas = [],
  diaDesconsiderado = null,
  feriados = [],
  jornadaOverride = null,
  preAssinaladas = [],
  justificativas = [],
} = {}) {
  const params = normalizarParams(paramsRaw);
  const jornada = resolverJornadaDoDia({
    horario,
    data,
    dataInicioEscala: funcionario?.data_inicio || horario?.data_inicio_escala || '',
    jornadaOverride,
    feriados,
    params,
  });

  const batidas = normalizarMarcacoes({ marcacoes, descartadas, correcao, preAssinaladas });
  const batidasOriginais = (marcacoes || [])
    .map((m) => m.hora || m.time || (m.data_hora ? String(m.data_hora).slice(11, 16) : ''))
    .filter(Boolean)
    .map((t) => String(t).slice(0, 5))
    .sort();
  const pares = emparelharBatidas(batidas);
  const valido = batidas.length % 2 === 0;
  const descartado = !!diaDesconsiderado;
  const justificativa = correcao?.justificativa || diaDesconsiderado?.motivo || '';
  const tipoDia = dayType(data, feriados);
  const previstoMin = descartado ? 0 : jornada.cargaPrevistaMin;
  const temBatidas = batidas.length > 0;
  const trabalhaFeriadoFlag = params?.geral?.trabalha_feriado === true
    || horario?.trabalha_feriado === true
    || horario?.considerar_feriado_dia_normal === true;
  const feriadoComoNormal = isHoliday(data, feriados) && trabalhaFeriadoFlag;
  let tipoParaExtras = tipoDia;
  const trabalhoFolgaAtivo = params?.horas_extras?.trabalho_em_folga?.ativo !== false;
  if (!jornada.trabalha && temBatidas && jornada.motivo === 'folga') {
    tipoParaExtras = trabalhoFolgaAtivo ? 'trabalho_em_folga' : tipoDia;
  } else if (feriadoComoNormal) {
    tipoParaExtras = 'dias_uteis';
  }

  let tol = {
    trabalhadoBruto: 0,
    trabalhadoMin: 0,
    toleranciaMin: 0,
    extraMin: 0,
    faltaMin: 0,
    detalhes: [],
    pares,
  };

  if (!descartado && jornada.trabalha) {
    tol = aplicarTolerancia({
      batidas,
      previstoMin,
      periodos: jornada.periodos,
      params,
      tipoDia,
      data,
      compensado: jornada.compensado === true,
    });
    // Falta de dia inteiro: sem nenhuma batida em dia previsto.
    if (!temBatidas && previstoMin > 0) tol.faltaMin = previstoMin;
    // Nunca deixa a falta ultrapassar a carga prevista.
    tol.faltaMin = Math.min(tol.faltaMin, previstoMin);
  } else if (!descartado && temBatidas) {
    const bruto = somarPares(pares);
    tol = {
      trabalhadoBruto: bruto,
      trabalhadoMin: bruto,
      toleranciaMin: 0,
      extraMin: bruto,
      faltaMin: 0,
      detalhes: [],
      pares,
    };
  }

  const noturno = calcularNoturno({
    pares: tol.pares,
    periodos: [],
    noturno: jornada.noturno,
  });
  const workedIntervals = intervalosDosPares(tol.pares);
  const tipoCalendarioParaData = (actualDate) => {
    const dt = dayType(actualDate, feriados);
    if (dt === 'feriados' && trabalhaFeriadoFlag) return 'dias_uteis';
    return dt;
  };
  const tipoParaData = (actualDate, offset) => (
    offset === 0 ? tipoParaExtras : tipoCalendarioParaData(actualDate)
  );

  // Divisão das horas noturnas por tipo de data real (útil/sábado/domingo/feriado).
  const segmentosNoturnos = segmentarPorDataENoturno(workedIntervals, {
    dataBase: data,
    feriados,
    noturno: jornada.noturno,
    tipoParaData: (actualDate) => tipoCalendarioParaData(actualDate),
  });
  const noturnoPorTipoDia = {
    dias_uteis: { relogioMin: 0, reduzidoMin: 0 },
    sabados: { relogioMin: 0, reduzidoMin: 0 },
    domingos: { relogioMin: 0, reduzidoMin: 0 },
    feriados: { relogioMin: 0, reduzidoMin: 0 },
  };
  for (const seg of segmentosNoturnos) {
    if (!seg.noturno) continue;
    const tipo = seg.tipoDia;
    if (!noturnoPorTipoDia[tipo]) noturnoPorTipoDia[tipo] = { relogioMin: 0, reduzidoMin: 0 };
    noturnoPorTipoDia[tipo].relogioMin += seg.minutos;
    noturnoPorTipoDia[tipo].reduzidoMin += seg.minutos * (noturno.fator || 1);
  }

  // Extrai os trechos efetivamente extras (trabalhado − previsto) e os divide
  // por data real e janela noturna.
  const scheduledIntervals = (jornada.periodos || []).map((p) => [p.entradaMin, p.saidaMin]);
  const rawExtraIntervals = subtrairIntervalos(workedIntervals, scheduledIntervals);
  let segmentosExtra = [];
  if (tol.extraMin > 0 && rawExtraIntervals.length > 0) {
    const brutos = segmentarPorDataENoturno(rawExtraIntervals, {
      dataBase: data,
      feriados,
      noturno: jornada.noturno,
      tipoParaData,
    });
    segmentosExtra = alocarMinutosInteiros(brutos, tol.extraMin);
  } else if (tol.extraMin > 0) {
    segmentosExtra = [{
      data,
      tipoDia: tipoParaExtras,
      noturno: false,
      minutos: Math.round(tol.extraMin),
    }];
  }

  const porTipoExtra = {};
  for (const seg of segmentosExtra) {
    if (!porTipoExtra[seg.tipoDia]) {
      porTipoExtra[seg.tipoDia] = { minutos: 0, diurnoMin: 0, noturnoMin: 0 };
    }
    const bucket = porTipoExtra[seg.tipoDia];
    bucket.minutos += seg.minutos;
    if (seg.noturno) bucket.noturnoMin += seg.minutos;
    else bucket.diurnoMin += seg.minutos;
  }

  const mapaPct = new Map();
  const extrasPorTipoDia = {};
  let extraDiurnoTotal = 0;
  let extraNoturnoTotal = 0;
  for (const [tipoDiaSeg, dados] of Object.entries(porTipoExtra)) {
    const res = calcularExtras({
      extraMin: dados.minutos,
      tipoDia: tipoDiaSeg,
      params,
      noturnoMin: dados.noturnoMin,
    });
    extrasPorTipoDia[tipoDiaSeg] = {
      minutos: dados.minutos,
      diurnoMin: res.extraDiurnoMin,
      noturnoMin: res.extraNoturnoMin,
      faixas: res.faixas,
    };
    for (const faixa of res.faixas) {
      if (!mapaPct.has(faixa.pct)) {
        mapaPct.set(faixa.pct, { pct: faixa.pct, minutos: 0, diurnoMin: 0, noturnoMin: 0 });
      }
      const grupo = mapaPct.get(faixa.pct);
      grupo.minutos += faixa.minutos;
      grupo.diurnoMin += faixa.diurnoMin || 0;
      grupo.noturnoMin += faixa.noturnoMin || 0;
    }
    extraDiurnoTotal += res.extraDiurnoMin || 0;
    extraNoturnoTotal += res.extraNoturnoMin || 0;
  }
  const extrasConsolidados = [...mapaPct.values()]
    .filter((g) => g.minutos > 0)
    .sort((a, b) => a.pct - b.pct);
  const totalExtraConsolidado = extrasConsolidados.reduce((acc, g) => acc + g.minutos, 0);
  const percentualConsolidado = totalExtraConsolidado > 0
    ? Math.round(extrasConsolidados.reduce((acc, g) => acc + g.minutos * g.pct, 0) / totalExtraConsolidado)
    : 0;
  const extras = {
    extraMin: totalExtraConsolidado,
    faixas: extrasConsolidados,
    percentualMedio: percentualConsolidado,
    extraFaixa1: extrasConsolidados[0]?.minutos || 0,
    extraFaixa2: extrasConsolidados.slice(1).reduce((acc, g) => acc + g.minutos, 0),
    faixa1Pct: extrasConsolidados[0]?.pct || 0,
    faixa2Pct: extrasConsolidados[1]?.pct || 0,
    extraDiurnoMin: extraDiurnoTotal,
    extraNoturnoMin: extraNoturnoTotal,
    extrasPorTipoDia,
  };

  const faltas = calcularFaltas({
    previstoMin,
    faltaBase: tol.faltaMin,
    justificativa,
    params,
    temBatidas,
  });

  const faltaJustificadaBruta = descartado ? previstoMin : (faltas.faltaJustificadaMin || 0);
  const faltaBaseTotal = descartado ? 0 : (faltas.faltaBaseTotal || 0);

  const just = aplicarJustificativas({
    justificativas,
    faltaMin: faltaBaseTotal,
    extraMin: extras.extraMin,
    previstoMin,
  });

  const faltaFinalTotalMin = descartado ? 0 : just.faltaMin;
  const proporcaoFalta = faltaBaseTotal > 0
    ? Math.max(0, Math.min(1, faltaFinalTotalMin / faltaBaseTotal))
    : 0;
  const faltaDiaInteiroFinalMin = Math.round((faltas.faltaDiaInteiroMin || 0) * proporcaoFalta);
  const atrasoFinalMin = Math.round((faltas.atrasoMin || 0) * proporcaoFalta);
  const faltaJustificadaFinalMin = descartado
    ? faltaJustificadaBruta
    : faltaJustificadaBruta + just.abonoFaltaMin;
  const extraFinalMin = just.extraMin;
  const extraRelocado = extraFinalMin < extras.extraMin;
  const proporcaoExtra = extras.extraMin > 0
    ? Math.max(0, Math.min(1, extraFinalMin / extras.extraMin))
    : 0;
  const extrasPorPercentual = (extras.faixas || [])
    .map((f) => ({
      pct: f.pct,
      minutos: Math.round(f.minutos * proporcaoExtra),
      diurnoMin: Math.round((f.diurnoMin || 0) * proporcaoExtra),
      noturnoMin: Math.round((f.noturnoMin || 0) * proporcaoExtra),
    }))
    .filter((f) => f.minutos > 0);

  // Noturno: normais × extras × total (em minutos reduzidos e em relógio).
  const noturnoFator = noturno.fator || 1;
  const noturnoExtraRelogioMin = Math.max(0, Math.min(
    noturno.relogioMin,
    (extras.extraNoturnoMin || 0) * proporcaoExtra
  ));
  const noturnoNormalRelogioMin = Math.max(0, noturno.relogioMin - noturnoExtraRelogioMin);
  const noturnoNormalMin = noturnoNormalRelogioMin * noturnoFator;
  const noturnoExtraReduzidoMin = noturnoExtraRelogioMin * noturnoFator;
  const noturnoTotalMin = noturnoNormalMin + noturnoExtraReduzidoMin;
  const saldoDiaMin = descartado
    ? 0
    : (tol.trabalhadoMin - previstoMin) + just.abonoFaltaMin + just.ajusteMin;

  const normaisMin = params.faltas_atrasos.nao_descontar_faltas_de_normais
    ? tol.trabalhadoMin
    : Math.min(tol.trabalhadoMin + just.abonoFaltaMin, previstoMin);

  const intervalo = calcularIntervalo({ pares: tol.pares, jornada, params });

  const ocorrencias = [];
  if (!valido) ocorrencias.push({ tipo: 'batida_impar', mensagem: 'Número ímpar de batidas no dia' });
  if (!jornada.trabalha && temBatidas) ocorrencias.push({ tipo: 'trabalho_em_folga', mensagem: 'Trabalho em dia não previsto' });
  if (jornada.trabalha && !temBatidas && !descartado && !justificativa && faltaDiaInteiroFinalMin > 0) {
    ocorrencias.push({ tipo: 'falta', mensagem: 'Sem marcações em dia previsto' });
  }
  if (intervalo.faltanteMin > 0) {
    ocorrencias.push({ tipo: 'intervalo_curto', mensagem: `Intervalo ${formatMinutes(intervalo.faltanteMin)} menor que o previsto` });
  }
  if (extras.extraMin > 120) {
    ocorrencias.push({ tipo: 'hora_extra_elevada', mensagem: `Hora extra elevada: ${formatMinutes(extras.extraMin)}` });
  }

  const memoria = [
    { passo: 'jornada', detalhe: `${jornada.motivo}: previsto ${formatMinutes(previstoMin)}` },
    { passo: 'batidas', detalhe: `${batidas.length} batida(s), ${pares.filter((p) => p.completo).length} par(es), trabalhado ${formatMinutes(tol.trabalhadoMin)}` },
    { passo: 'tolerancia', detalhe: `${params.clt_art58.metodo}: ${formatMinutes(tol.toleranciaMin)} tolerados` },
    { passo: 'extras', detalhe: `${formatMinutes(extras.extraMin)} (${extras.percentualMedio}%)` },
    { passo: 'faltas', detalhe: `${formatMinutes(faltaFinalTotalMin)} não justificadas, ${formatMinutes(faltaJustificadaFinalMin)} justificadas` },
    { passo: 'justificativas', detalhe: just.temJustificativa
      ? `${just.itens.length} lançamento(s), ${formatMinutes(just.abonoFaltaMin)} abonados, ${formatMinutes(just.ajusteMin)} de ajuste`
      : 'nenhuma' },
    { passo: 'noturno', detalhe: `${formatMinutes(noturno.reduzidoMin)} reduzidas (${formatMinutes(noturno.relogioMin)} relógio)` },
  ];

  const totalFormatado = descartado
    ? 'FALTA'
    : (just.abonaDiaInteiro && !temBatidas)
      ? 'JUSTIFICADA'
      : (!temBatidas && previstoMin > 0 && jornada.trabalha)
        ? 'FALTA'
        : (valido ? formatMinutes(tol.trabalhadoMin) : 'Erro: Ímpar');

  return {
    data,
    diaSemana: weekdayName(data),
    tipoDia,
    trabalha: jornada.trabalha,
    motivo: jornada.motivo,
    compensado: jornada.compensado === true,
    batidas: batidas.map((b) => b.time),
    batidasDetalhadas: batidas,
    batidas_originais: batidasOriginais,
    batidas_manuais: correcao?.batidas_manuais || [],
    batidas_descartadas: descartadas || [],
    equip: batidas[0]?.equip || 'REP',
    funcionario_id: funcionario?.id || null,
    pares: tol.pares,
    valido,
    descartado,
    descartado_motivo: diaDesconsiderado?.motivo || '',
    justificativa,
    correcao_aplicada: !!(correcao?.justificativa || correcao?.batidas_manuais?.length),

    previstoMin,
    cargaNormalDiaMin: jornada.cargaNormalMin ?? previstoMin,
    carga_esperada: previstoMin,
    trabalhadoMin: tol.trabalhadoMin,
    trabalhadoBrutoMin: tol.trabalhadoBruto,
    normaisMin,
    extraMin: extraFinalMin,
    debitoMin: faltaFinalTotalMin,
    faltaMin: faltaDiaInteiroFinalMin,
    faltaDiaInteiroMin: faltaDiaInteiroFinalMin,
    atrasoMin: atrasoFinalMin,
    faltaJustificadaMin: faltaJustificadaFinalMin,
    saldoDiaMin,
    abonoMin: just.abonoFaltaMin,
    abonoJustificativaMin: just.abonoFaltaMin,
    ajusteMin: just.ajusteMin,
    bancoAjusteMin: just.bancoMin + just.ajusteMin,
    protegeDSR: just.protegeDSR,
    justificativas: just.itens,
    toleranciaMin: tol.toleranciaMin,
    toleranciaAplicada: tol.toleranciaMin,

    noturnoMin: noturno.reduzidoMin,
    noturnoRelogioMin: noturno.relogioMin,
    noturnoNormalMin: Math.round(noturnoNormalMin),
    noturnoExtraReduzidoMin: Math.round(noturnoExtraReduzidoMin),
    noturnoTotalMin: Math.round(noturnoTotalMin),
    noturnoNormalRelogioMin,
    noturnoExtraRelogioMin,
    noturnoPorTipoDia,
    adicionalNoturno: noturno.adicionalPct,
    horasNoturnas: Math.round(noturno.reduzidoMin),

    extraFaixa1: extraRelocado ? 0 : extras.extraFaixa1,
    extraFaixa2: extraRelocado ? 0 : extras.extraFaixa2,
    faixa1Pct: extras.faixa1Pct,
    faixa2Pct: extras.faixa2Pct,
    percentualHE: extras.percentualMedio,
    extraDiurnoMin: Math.round(extras.extraDiurnoMin * proporcaoExtra),
    extraNoturnoMin: Math.round(extras.extraNoturnoMin * proporcaoExtra),
    extrasPorPercentual,
    extrasPorTipoDia: Object.fromEntries(Object.entries(extras.extrasPorTipoDia || {}).map(([tipo, dados]) => [
      tipo,
      {
        minutos: Math.round((dados.minutos || 0) * proporcaoExtra),
        diurnoMin: Math.round((dados.diurnoMin || 0) * proporcaoExtra),
        noturnoMin: Math.round((dados.noturnoMin || 0) * proporcaoExtra),
      },
    ])),
    tipoHora: extraFinalMin > 0
      ? (Object.keys(extrasPorTipoDia).length > 1 ? 'misto' : Object.keys(extrasPorTipoDia)[0] || tipoParaExtras)
      : '',

    intervaloPrevistoMin: jornada.intervaloPrevistoMin,
    intervaloRealMin: intervalo.realMin,
    intervaloFaltanteMin: intervalo.faltanteMin,
    intervaloDiferencaMin: intervalo.realMin - jornada.intervaloPrevistoMin,
    extraIntervaloMin: Math.max(0, jornada.intervaloPrevistoMin - intervalo.realMin),
    atrasoIntervaloMin: Math.max(0, intervalo.realMin - jornada.intervaloPrevistoMin),
    pulouAlmoco: jornada.periodos.length >= 2 && (tol.pares || []).length === 1,

    interjornadaMin: 0,
    interjornadaFaltanteMin: 0,
    interjornadaDsrAplicavel: false,
    interjornadaDsrFaltanteMin: 0,
    interjornadaExtraMin: 0,
    interjornadaSaidaAnterior: null,
    interjornadaEntradaAtual: null,

    ocorrencias,
    memoria,

    total_minutos: tol.trabalhadoMin,
    total_formatado: totalFormatado,
    dsrMin: 0,
    dsrDescansoMin: 0,
    dsrDebitoMin: 0,
    dsrPerdido: false,
    bancoMin: 0,
  };
}

/**
 * Calcula um período completo de um funcionário.
 */
export function calcularPeriodo({
  funcionario = {},
  doc = '',
  marcacoes = [],
  horario = null,
  params = {},
  dataInicio,
  dataFim,
  correcoes = {},
  diasDescartados = {},
  marcacoesDescartadas = {},
  feriados = [],
  jornadas = {},
  preAssinaladas = {},
  justificativas = [],
  bancoSaldoInicial = 0,
} = {}) {
  const paramsNorm = normalizarParams(params);
  const docFunc = doc
    || String(funcionario.cpf || '').replace(/\D/g, '')
    || String(funcionario.pis || '').replace(/\D/g, '');

  const porData = {};
  for (const m of marcacoes || []) {
    const dateStr = m.data || m.date || (m.data_hora ? String(m.data_hora).slice(0, 10) : '');
    if (!dateStr) continue;
    if (!porData[dateStr]) porData[dateStr] = [];
    porData[dateStr].push({
      ...m,
      __id: m.__id || `${m.nsr ?? m.id ?? ''}:${dateStr}:${m.hora || m.time || ''}`,
    });
  }

  const datas = eachDate(dataInicio, dataFim);
  const consumidas = new Set();
  const linhas = [];

  const justificativasPorDia = {};
  for (const j of justificativas || []) {
    const dataJ = String(j.data || '').slice(0, 10);
    if (!dataJ || String(j.funcionario_id) !== String(funcionario?.id)) continue;
    const chaveJ = `${docFunc}_${dataJ}`;
    if (!justificativasPorDia[chaveJ]) justificativasPorDia[chaveJ] = [];
    justificativasPorDia[chaveJ].push(j);
  }

  for (const data of datas) {
    const chave = `${docFunc}_${data}`;
    const correcao = correcoes[chave] || {};
    const descartadas = marcacoesDescartadas[chave] || [];
    const diaDesconsiderado = diasDescartados[chave] || null;
    const jornadaOverride = jornadas[data] || null;
    const justificativasDia = justificativasPorDia[chave] || [];

    let marcacoesDia = (porData[data] || []).filter((m) => !consumidas.has(m.__id));

    // Turnos que cruzam a meia-noite ou batida ímpar (saída após 00:00):
    // puxa batidas da madrugada do dia seguinte.
    const jornada = resolverJornadaDoDia({
      horario,
      data,
      dataInicioEscala: funcionario?.data_inicio || horario?.data_inicio_escala || '',
      jornadaOverride,
      feriados,
      params: paramsNorm,
    });
    const turnoCruzaMeiaNoite = jornada.trabalha
      && jornada.periodos.some((p) => p.cruzaMeiaNoite);
    const batidaImparAberta = marcacoesDia.length % 2 === 1;
    if (turnoCruzaMeiaNoite || batidaImparAberta) {
      const proximo = addDays(data, 1);
      const finsCruzando = jornada.periodos
        .filter((p) => p.cruzaMeiaNoite)
        .map((p) => p.saidaMin % 1440);
      const fechamentoHorario = jornada.fechamento
        ? toMinutes(jornada.fechamento)
        : null;
      const limite = Math.max(
        ...finsCruzando,
        fechamentoHorario !== null
          ? fechamentoHorario
          : (paramsNorm.geral.fechamento_horas || 5) * 60
      );
      for (const m of porData[proximo] || []) {
        if (consumidas.has(m.__id)) continue;
        const min = toMinutes(m.hora || m.time || (m.data_hora ? String(m.data_hora).slice(11, 16) : ''));
        if (min <= limite) {
          consumidas.add(m.__id);
          marcacoesDia.push({ ...m, __minutosAbs: min + 1440 });
        }
      }
    }

    const linha = calcularDia({
      data,
      funcionario,
      horario,
      params: paramsNorm,
      marcacoes: marcacoesDia,
      correcao,
      descartadas,
      diaDesconsiderado,
      feriados,
      jornadaOverride,
      preAssinaladas: preAssinaladas[data] || [],
      justificativas: justificativasDia,
    });
    linhas.push(linha);
  }

  // Interjornada (11h) e bloco semanal (35h)
  calcularInterjornadas({ linhas, params: paramsNorm, feriados });
  const minimoInterjornada = toMinutes(paramsNorm?.intervalo?.interjornada_minima || '11:00') || 660;
  for (const l of linhas) {
    if (l.interjornadaFaltanteMin > 0) {
      l.ocorrencias.push({
        tipo: 'interjornada',
        mensagem: `Interjornada de ${formatMinutes(l.interjornadaMin)} (mínimo ${formatMinutes(minimoInterjornada)})`,
      });
    }
    if (l.interjornadaDsrAplicavel && l.interjornadaDsrFaltanteMin > 0) {
      l.ocorrencias.push({
        tipo: 'interjornada_dsr',
        mensagem: `Descanso semanal de ${formatMinutes(l.interjornadaMin)} (mínimo 35h — falta ${formatMinutes(l.interjornadaDsrFaltanteMin)})`,
      });
    }
    if (l.interjornadaExtraMin > 0) {
      aplicarExtraInterjornada(l, paramsNorm);
    }
  }

  // DSR
  const dsr = calcularDSR({ linhas, params: paramsNorm, feriados });
  for (const l of linhas) {
    l.dsrMin = dsr.porData[l.data] || 0;
    l.dsrDescansoMin = dsr.descansoPorData[l.data] || 0;
    l.dsrDebitoMin = dsr.dsrDebitoPorData[l.data] || 0;
    l.dsrPerdido = !!dsr.dsrPerdidoPorData[l.data];
  }

  // Banco de horas
  const banco = calcularBanco({ linhas, params: paramsNorm, saldoInicial: bancoSaldoInicial });

  const totais = resumirLinhas(linhas, banco);
  return { funcionario, doc: docFunc, linhas, totais, dsr, banco };
}

export function resumirLinhas(linhas = [], banco = null) {
  const t = {
    totalPrevisto: 0,
    totalTrabalhado: 0,
    totalNormais: 0,
    totalExtra: 0,
    totalFalta: 0,
    totalAtraso: 0,
    totalDebito: 0,
    totalFaltaJustificada: 0,
    totalNoturno: 0,
    totalNoturnoNormal: 0,
    totalNoturnoExtra: 0,
    totalNoturnoRelogio: 0,
    totalDSR: 0,
    totalDSRDescanso: 0,
    totalDSRDebito: 0,
    totalTolerancia: 0,
    totalExtraDiurno: 0,
    totalExtraNoturno: 0,
    totalIntervaloFaltante: 0,
    totalExtraIntervalo: 0,
    totalAtrasoIntervalo: 0,
    totalInterjornadaFaltante: 0,
    totalInterjornadaDsrFaltante: 0,
    totalInterjornadaExtra: 0,
    totalAbono: 0,
    totalAjuste: 0,
  };
  const noturnoPorTipoDia = {
    dias_uteis: { relogioMin: 0, reduzidoMin: 0 },
    sabados: { relogioMin: 0, reduzidoMin: 0 },
    domingos: { relogioMin: 0, reduzidoMin: 0 },
    feriados: { relogioMin: 0, reduzidoMin: 0 },
  };

  for (const l of linhas) {
    for (const [tipo, dados] of Object.entries(l.noturnoPorTipoDia || {})) {
      if (!noturnoPorTipoDia[tipo]) noturnoPorTipoDia[tipo] = { relogioMin: 0, reduzidoMin: 0 };
      noturnoPorTipoDia[tipo].relogioMin += dados.relogioMin || 0;
      noturnoPorTipoDia[tipo].reduzidoMin += dados.reduzidoMin || 0;
    }
    t.totalPrevisto += l.previstoMin || 0;
    t.totalTrabalhado += l.trabalhadoMin || 0;
    t.totalNormais += l.normaisMin || 0;
    t.totalExtra += l.extraMin || 0;
    t.totalFalta += l.faltaMin || 0;
    t.totalDebito += l.debitoMin || 0;
    t.totalFaltaJustificada += l.faltaJustificadaMin || 0;
    t.totalNoturno += l.noturnoMin || 0;
    t.totalNoturnoNormal += l.noturnoNormalMin || 0;
    t.totalNoturnoExtra += l.noturnoExtraReduzidoMin || 0;
    t.totalNoturnoRelogio += l.noturnoRelogioMin || 0;
    t.totalDSR += l.dsrMin || 0;
    t.totalDSRDescanso += l.dsrDescansoMin || 0;
    t.totalDSRDebito += l.dsrDebitoMin || 0;
    t.totalAtraso += l.atrasoMin || 0;
    t.totalTolerancia += l.toleranciaMin || 0;
    t.totalExtraDiurno += l.extraDiurnoMin || 0;
    t.totalExtraNoturno += l.extraNoturnoMin || 0;
    t.totalIntervaloFaltante += l.intervaloFaltanteMin || 0;
    t.totalExtraIntervalo += l.extraIntervaloMin || 0;
    t.totalAtrasoIntervalo += l.atrasoIntervaloMin || 0;
    t.totalInterjornadaFaltante += l.interjornadaFaltanteMin || 0;
    t.totalInterjornadaDsrFaltante += l.interjornadaDsrFaltanteMin || 0;
    t.totalInterjornadaExtra += l.interjornadaExtraMin || 0;
    t.totalAbono += l.abonoJustificativaMin || 0;
    t.totalAjuste += l.ajusteMin || 0;
  }

  return {
    ...t,
    saldo: t.totalTrabalhado - t.totalPrevisto,
    saldoAjustado: t.totalTrabalhado - t.totalPrevisto + t.totalAbono + t.totalAjuste,
    bancoSaldoFinal: banco?.saldoFinal ?? 0,
    // Compatibilidade com a UI atual
    totalEsp: t.totalPrevisto,
    totalTrab: t.totalTrabalhado,
    totalHE: t.totalExtra,
    totalNot: t.totalNoturno,
    totalDSR: t.totalDSR,
    totalDSRDescanso: t.totalDSRDescanso,
    totalDSRDebito: t.totalDSRDebito,
    noturnoPorTipoDia,
    extrasPorPercentual: agruparExtrasPorPercentual(linhas),
  };
}

/**
 * Calcula o período para uma lista de funcionários conhecidos.
 */
export function calcularTodos({
  funcionarios = [],
  marcacoes = [],
  horarios = [],
  parametrosMap = {},
  correcoes = {},
  diasDescartados = {},
  marcacoesDescartadas = {},
  feriados = [],
  justificativas = [],
  dataInicio,
  dataFim,
} = {}) {
  return (funcionarios || []).map((f) => {
    const doc = String(f.cpf || '').replace(/\D/g, '') || String(f.pis || '').replace(/\D/g, '');
    const horario = (horarios || []).find((h) => String(h.id) === String(f.horario_id));
    const params = parametrosMap[String(horario?.parametro_id)] || parametrosMap['_default'] || {};
    const minhas = (marcacoes || []).filter((m) => {
      const cpf = String(m.cpf || '').replace(/\D/g, '');
      const pis = String(m.pis || '').replace(/\D/g, '');
      return cpf === doc || (pis && pis === doc);
    });
    return calcularPeriodo({
      funcionario: f,
      doc,
      marcacoes: minhas,
      horario,
      params,
      dataInicio,
      dataFim,
      correcoes,
      diasDescartados,
      marcacoesDescartadas,
      feriados,
      justificativas,
    });
  });
}
