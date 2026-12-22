/**
 * DSR — Descanso Semanal Remunerado (EC 141/2026 e Portaria MTE 2.041/2026).
 *
 * - Dias e horas de descanso: o total semanal informado em `horas_total` é
 *   dividido entre os dias configurados em `dias_semana` (ex.: 07:00 em 2 dias
 *   = 03:30 em cada dia).
 * - Reflexo das horas extras: 1/6 do total da semana (art. 11, § 7º).
 * - Desconto de DSR por faltas (estilo EzPoint/RHiD):
 *   - por horas de falta na semana (`maximo_faltas_horas`);
 *   - opcionalmente somente dias inteiros de falta;
 *   - modo integral (perde ao atingir o limite) ou proporcional;
 *   - ao perder, o débito é consolidado em um único dia com o total semanal
 *     (ex.: 07:00), sem dividir em dois débitos parciais;
 *   - feriados da semana podem ser descontados conforme `desconto_feriados`:
 *     `nunca`, `somente_descanso` (valor do DSR) ou `horas_normais` (carga
 *     normal do dia do feriado).
 */

import {
  weekStart, monthStart, weekdayKey, toMinutes, parseDate, formatDate,
} from './time.js';
import { WEEKDAY_KEYS } from './constants.js';

/** Normaliza os dias de DSR configurados (chaves: dom, seg, ..., sab). */
export function normalizarDiasDSR(cfg = {}) {
  const raw = Array.isArray(cfg.dias_semana)
    ? cfg.dias_semana
    : (cfg.dias_semana ? [cfg.dias_semana] : ['dom', 'sab']);
  const dias = [];
  for (const item of raw) {
    const key = String(item || '').toLowerCase().slice(0, 3);
    if (WEEKDAY_KEYS.includes(key) && !dias.includes(key)) dias.push(key);
  }
  return dias;
}

/**
 * Calcula o total de horas de DSR e a divisão por dia.
 * Ex.: { dias_semana: ['dom','sab'], horas_total: '07:00' }
 *   → dias: ['dom','sab']; valores: [{ dia:'dom', minutos:210 }, { dia:'sab', minutos:210 }]
 */
export function calcularHorasDSRPorDia(cfg = {}) {
  const dias = normalizarDiasDSR(cfg);
  const totalMin = Math.max(0, toMinutes(cfg.horas_total));
  if (totalMin <= 0 || dias.length === 0) {
    return {
      dias,
      totalMin: 0,
      porDia: {},
      valores: dias.map((dia) => ({ dia, minutos: 0 })),
    };
  }
  const base = Math.floor(totalMin / dias.length);
  let resto = totalMin % dias.length;
  const valores = dias.map((dia) => {
    const extra = resto > 0 ? 1 : 0;
    if (resto > 0) resto -= 1;
    return { dia, minutos: base + extra };
  });
  const porDia = Object.fromEntries(valores.map((v) => [v.dia, v.minutos]));
  return { dias, totalMin, porDia, valores };
}

function inicioDoGrupo(data, cfg) {
  if (cfg.modulo_calc_dsr === 'mensal') return monthStart(data);
  if (cfg.primeiro_dia_semana === 'dom') {
    const d = parseDate(data);
    d.setDate(d.getDate() - d.getDay());
    return formatDate(d);
  }
  return weekStart(data);
}

export function calcularDSR({ linhas = [], params = {} } = {}) {
  const cfg = params?.dsr || {};
  const diasCfg = normalizarDiasDSR(cfg);
  const horasCfg = calcularHorasDSRPorDia(cfg);

  const grupos = {};
  for (const linha of linhas) {
    const chave = inicioDoGrupo(linha.data, cfg);
    if (!grupos[chave]) grupos[chave] = [];
    grupos[chave].push(linha);
  }

  let dsrTotal = 0;
  let dsrDescansoMin = 0;
  let dsrDebitoMin = 0;
  let dsrDebitoFeriadoMin = 0;
  const porData = {};
  const descansoPorData = {};
  const descansoBrutoPorData = {};
  const dsrDebitoPorData = {};
  const dsrPerdidoPorData = {};
  const detalhes = [];

  const temLimiteFaltas = cfg.maximo_faltas_horas !== null
    && cfg.maximo_faltas_horas !== undefined
    && cfg.maximo_faltas_horas !== '';
  const maximoFaltasMin = temLimiteFaltas
    ? Math.max(0, Math.round((Number(cfg.maximo_faltas_horas) || 0) * 60))
    : 0;

  for (const [chave, dias] of Object.entries(grupos)) {
    const diasUteis = dias.filter((l) => l.tipoDia === 'dias_uteis').length;

    // Dias que recebem o reflexo: dias de DSR configurados + feriados (opcional).
    const descansos = dias.filter((l) => {
      const key = weekdayKey(l.data);
      const ehDiaDsr = diasCfg.includes(key)
        && (l.trabalha === false || l.trabalha === undefined);
      if (ehDiaDsr) return true;
      if (cfg.inclui_feriados === false) return false;
      return l.motivo === 'feriado' || (
        ['domingos', 'domingos_feriados'].includes(l.tipoDia) && key === 'dom'
      );
    });

    const totalHE = dias.reduce((acc, l) => acc + (l.extraMin || 0), 0);
    const diasComFalta = dias.filter((l) => (
      ((l.faltaMin || 0) > 0 || (l.atrasoMin || 0) > 0 || (l.debitoMin || 0) > 0)
      && !l.protegeDSR
    )).length;

    // Horas de falta/atraso elegíveis na semana.
    let horasFaltaMin = 0;
    for (const l of dias) {
      if (l.protegeDSR) continue;
      if (cfg.descontar_somente_dia_inteiro) {
        horasFaltaMin += Number(l.faltaDiaInteiroMin ?? l.faltaMin ?? 0) || 0;
      } else {
        horasFaltaMin += Number(
          l.debitoMin ?? ((l.faltaMin || 0) + (l.atrasoMin || 0))
        ) || 0;
      }
    }

    let fatorDesconto = 0;
    if (cfg.descontar_faltas !== false && temLimiteFaltas && horasFaltaMin > 0) {
      if (cfg.modo_desconto === 'proporcional') {
        fatorDesconto = maximoFaltasMin > 0
          ? Math.min(1, horasFaltaMin / maximoFaltasMin)
          : 1;
      } else {
        const atingiu = maximoFaltasMin <= 0 || horasFaltaMin >= maximoFaltasMin;
        fatorDesconto = atingiu ? 1 : 0;
      }
    }
    fatorDesconto = Math.max(0, Math.min(1, fatorDesconto));

    // 1/6 do total de HE do grupo (Portaria MTE 2.041/2026, art. 11, § 7º).
    let valor = (totalHE / 6) * ((cfg.percentual_sobre_he ?? 100) / 100);
    valor *= (1 - fatorDesconto);

    // DSR fixo: credita/desconta nos dias configurados de descanso.
    // Ao perder o DSR, o desconto é consolidado em um único dia com o total
    // semanal (ex.: 07:00), em vez de dois débitos parciais de 03:30.
    const linhasDsr = dias.filter((l) => {
      const key = weekdayKey(l.data);
      if (!diasCfg.includes(key)) return false;
      if (!((horasCfg.porDia[key] || 0) > 0)) return false;
      return l.trabalha === false || l.trabalha === undefined;
    });
    let debitoGrupo = 0;
    let debitoFeriadoGrupo = 0;
    if (fatorDesconto > 0 && linhasDsr.length > 0) {
      const totalBruto = linhasDsr.reduce(
        (acc, l) => acc + (horasCfg.porDia[weekdayKey(l.data)] || 0),
        0
      );
      const alvo = linhasDsr[0];
      const debito = Math.round(totalBruto * fatorDesconto);
      const liquido = totalBruto - debito;
      descansoBrutoPorData[alvo.data] = totalBruto;
      descansoPorData[alvo.data] = liquido;
      dsrDebitoPorData[alvo.data] = debito;
      dsrPerdidoPorData[alvo.data] = true;
      dsrDescansoMin += liquido;
      dsrDebitoMin += debito;
      debitoGrupo += debito;

      // Desconto adicional em feriados da semana, conforme parâmetro:
      // - nunca: não desconta feriado;
      // - somente_descanso: desconta o valor do DSR (horas de descanso);
      // - horas_normais: desconta a carga normal do dia do feriado.
      const modoFeriado = cfg.desconto_feriados || 'nunca';
      if (modoFeriado !== 'nunca') {
        for (const l of dias) {
          const ehFeriado = l.tipoDia === 'feriados' || l.motivo === 'feriado';
          if (!ehFeriado) continue;
          const key = weekdayKey(l.data);
          // Feriado que coincide com dia de DSR já está incluído no total acima.
          if (diasCfg.includes(key)) continue;
          let valorFeriado = 0;
          if (modoFeriado === 'somente_descanso') {
            valorFeriado = horasCfg.totalMin;
          } else if (modoFeriado === 'horas_normais') {
            valorFeriado = Math.max(0, Math.round(Number(l.cargaNormalDiaMin ?? l.previstoMin ?? 0)));
          }
          if (valorFeriado <= 0) continue;
          const debitoFeriado = Math.round(valorFeriado * fatorDesconto);
          if (debitoFeriado <= 0) continue;
          dsrDebitoPorData[l.data] = (dsrDebitoPorData[l.data] || 0) + debitoFeriado;
          dsrPerdidoPorData[l.data] = true;
          dsrDebitoMin += debitoFeriado;
          debitoGrupo += debitoFeriado;
          debitoFeriadoGrupo += debitoFeriado;
          dsrDebitoFeriadoMin += debitoFeriado;
        }
      }
    } else {
      for (const linha of linhasDsr) {
        const bruto = horasCfg.porDia[weekdayKey(linha.data)] || 0;
        descansoBrutoPorData[linha.data] = (descansoBrutoPorData[linha.data] || 0) + bruto;
        descansoPorData[linha.data] = (descansoPorData[linha.data] || 0) + bruto;
        dsrDescansoMin += bruto;
      }
    }

    dsrTotal += valor;
    detalhes.push({
      grupo: chave,
      diasUteis,
      descansos: descansos.length,
      totalHE,
      mediaHE: diasUteis > 0 ? totalHE / diasUteis : 0,
      diasComFalta,
      horasFaltaMin,
      maximoFaltasMin,
      fatorDesconto,
      perdeuDSR: fatorDesconto > 0,
      dsrDebitoMin: debitoGrupo,
      dsrDebitoFeriadoMin: debitoFeriadoGrupo,
      valor,
    });

    if (descansos.length > 0) {
      const porDia = valor / descansos.length;
      for (const l of descansos) porData[l.data] = (porData[l.data] || 0) + porDia;
    } else {
      const ultimo = dias[dias.length - 1];
      if (ultimo) porData[ultimo.data] = (porData[ultimo.data] || 0) + valor;
    }
  }

  return {
    dsrMin: dsrTotal,
    porData,
    dsrDescansoMin,
    dsrDebitoMin,
    dsrDebitoFeriadoMin,
    descansoPorData,
    descansoBrutoPorData,
    dsrDebitoPorData,
    dsrPerdidoPorData,
    horasPorDia: horasCfg.valores,
    diasConfigurados: diasCfg,
    detalhes,
  };
}
