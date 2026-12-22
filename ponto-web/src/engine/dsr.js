/**
 * DSR — Descanso Semanal Remunerado (EC 141/2026 e Portaria MTE 2.041/2026).
 *
 * - Dias e horas de descanso: o total semanal informado em `horas_total` é
 *   dividido entre os dias configurados em `dias_semana` (ex.: 07:00 em 2 dias
 *   = 03:30 em cada dia).
 * - Reflexo das horas extras: 1/6 do total semanal de HE (art. 11, § 7º),
 *   distribuído entre os dias de DSR do grupo.
 */

import { weekStart, monthStart, weekdayKey, toMinutes } from './time.js';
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

export function calcularDSR({ linhas = [], params = {} } = {}) {
  const cfg = params?.dsr || {};
  const diasCfg = normalizarDiasDSR(cfg);
  const horasCfg = calcularHorasDSRPorDia(cfg);

  // ── DSR fixo: horas de descanso por dia configurado ─────────────────────
  let dsrDescansoMin = 0;
  const descansoPorData = {};
  for (const linha of linhas) {
    const minutosDia = horasCfg.porDia[weekdayKey(linha.data)] || 0;
    if (minutosDia <= 0) continue;
    // Só credita em dia efetivamente de descanso (não trabalhado).
    const ehDescanso = linha.trabalha === false || linha.trabalha === undefined;
    if (!ehDescanso) continue;
    descansoPorData[linha.data] = (descansoPorData[linha.data] || 0) + minutosDia;
    dsrDescansoMin += minutosDia;
  }

  // ── Reflexo de HE no DSR: 1/6 do total do grupo, distribuído nos DSR ────
  const grupos = {};
  for (const linha of linhas) {
    const chave = cfg.modulo_calc_dsr === 'mensal' ? monthStart(linha.data) : weekStart(linha.data);
    if (!grupos[chave]) grupos[chave] = [];
    grupos[chave].push(linha);
  }

  let dsrTotal = 0;
  const porData = {};
  const detalhes = [];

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
    const diasComFalta = dias.filter((l) => (l.faltaMin || 0) > 0 && !l.protegeDSR).length;

    // 1/6 do total de HE do grupo (Portaria MTE 2.041/2026, art. 11, § 7º).
    let valor = (totalHE / 6) * ((cfg.percentual_sobre_he ?? 100) / 100);

    if (cfg.descontar_faltas !== false && diasComFalta > 0) {
      const limite = cfg.faltas_para_perder_dsr
        ?? params?.faltas_atrasos?.faltas_para_perder_dsr
        ?? 5;
      if (diasComFalta >= limite) valor = 0;
      else valor *= Math.max(0, 1 - diasComFalta / Math.max(1, limite));
    }

    dsrTotal += valor;
    detalhes.push({
      grupo: chave,
      diasUteis,
      descansos: descansos.length,
      totalHE,
      mediaHE: diasUteis > 0 ? totalHE / diasUteis : 0,
      diasComFalta,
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
    descansoPorData,
    horasPorDia: horasCfg.valores,
    diasConfigurados: diasCfg,
    detalhes,
  };
}
