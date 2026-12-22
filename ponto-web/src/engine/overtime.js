/**
 * Cálculo de horas extras por tipo de dia e faixas.
 */

function configDoTipoDia(cfg, tipoDia) {
  if (cfg[tipoDia]) return cfg[tipoDia];
  // Compatibilidade com parâmetros antigos que só tinham `domingos_feriados`.
  if (tipoDia === 'domingos' || tipoDia === 'feriados') {
    return cfg.domingos_feriados || cfg[tipoDia] || cfg.dias_uteis || {};
  }
  if (tipoDia === 'domingos_feriados') {
    return cfg.domingos_feriados || cfg.domingos || cfg.feriados || cfg.dias_uteis || {};
  }
  if (tipoDia === 'trabalho_em_folga' && cfg.trabalho_em_folga?.ativo === false) {
    return cfg.dias_uteis || {};
  }
  return cfg.dias_uteis || {};
}

export function calcularExtras({ extraMin = 0, tipoDia = 'dias_uteis', params = {}, noturnoMin = 0 } = {}) {
  const cfg = params?.horas_extras || {};
  const diaCfg = configDoTipoDia(cfg, tipoDia);

  let faixas;
  if (Array.isArray(diaCfg.faixas) && diaCfg.faixas.length) {
    faixas = diaCfg.faixas;
  } else if (Array.isArray(cfg.faixas) && cfg.faixas.length) {
    faixas = cfg.faixas;
  } else {
    const limite1 = diaCfg.faixa1_limite ?? 120;
    const pct1 = diaCfg.faixa1_pct ?? 50;
    const pct2 = diaCfg.faixa2_pct ?? 100;
    faixas = limite1 > 0
      ? [{ limite: limite1, pct: pct1 }, { limite: Infinity, pct: pct2 }]
      : [{ limite: Infinity, pct: pct1 }];
  }

  const totalExtra = Math.max(0, Math.round(extraMin || 0));
  const resultado = [];
  let restante = totalExtra;
  let acumulado = 0;

  for (const faixa of faixas) {
    if (restante <= 0) break;
    const limite = faixa.limite === Infinity || faixa.limite === null
      ? restante
      : Math.max(0, Number(faixa.limite) - acumulado);
    const minutos = Math.min(restante, limite);
    if (minutos > 0) {
      resultado.push({
        limite: faixa.limite,
        pct: Number(faixa.pct) || 0,
        minutos,
      });
    }
    restante -= minutos;
    acumulado += minutos;
  }

  const totalClassificado = resultado.reduce((acc, f) => acc + f.minutos, 0);
  const percentualMedio = totalClassificado > 0
    ? Math.round(resultado.reduce((acc, f) => acc + f.minutos * f.pct, 0) / totalClassificado)
    : 0;

  // `noturnoMin` já vem calculado como a parcela noturna das horas extras.
  const extraNoturnoMin = totalClassificado > 0
    ? Math.min(totalClassificado, Math.max(0, Math.round(noturnoMin || 0)))
    : 0;
  const extraDiurnoMin = Math.max(0, totalClassificado - extraNoturnoMin);

  // Distribui a parcela noturna entre as faixas (proporcional ao tempo de cada faixa).
  let noturnoRestante = extraNoturnoMin;
  const faixasDetalhadas = resultado.map((f, idx) => {
    const ultima = idx === resultado.length - 1;
    const noturnoFaixa = ultima
      ? noturnoRestante
      : Math.min(noturnoRestante, Math.round((extraNoturnoMin * f.minutos) / Math.max(1, totalClassificado)));
    noturnoRestante -= noturnoFaixa;
    return {
      ...f,
      diurnoMin: Math.max(0, f.minutos - noturnoFaixa),
      noturnoMin: noturnoFaixa,
    };
  });

  return {
    extraMin: totalClassificado,
    faixas: faixasDetalhadas,
    percentualMedio,
    extraFaixa1: resultado[0]?.minutos || 0,
    extraFaixa2: resultado.slice(1).reduce((acc, f) => acc + f.minutos, 0),
    faixa1Pct: resultado[0]?.pct || 0,
    faixa2Pct: resultado[1]?.pct || 0,
    extraDiurnoMin,
    extraNoturnoMin,
  };
}

/**
 * Agrupa extras pelo mesmo percentual (ex.: tudo que é 100% junto).
 * Mantém a quebra diurna/noturna para quando o usuário optar por exibi-las.
 */
export function agruparExtrasPorPercentual(linhas = [], { separarNoturno = true } = {}) {
  const mapa = new Map();
  for (const linha of linhas || []) {
    for (const item of linha.extrasPorPercentual || []) {
      const pct = Number(item.pct) || 0;
      const minutos = Math.max(0, Math.round(item.minutos || 0));
      if (minutos <= 0) continue;
      if (!mapa.has(pct)) {
        mapa.set(pct, { pct, minutos: 0, diurnoMin: 0, noturnoMin: 0 });
      }
      const acc = mapa.get(pct);
      acc.minutos += minutos;
      if (separarNoturno) {
        acc.diurnoMin += Math.max(0, Math.round(item.diurnoMin || 0));
        acc.noturnoMin += Math.max(0, Math.round(item.noturnoMin || 0));
      }
    }
  }
  return [...mapa.values()]
    .filter((item) => item.minutos > 0)
    .sort((a, b) => a.pct - b.pct);
}

/**
 * Acumula extras de um período e aplica as faixas sobre o total (modo mensal).
 * Retorna um mapa data -> minutos classificados, distribuindo o total.
 */
export function distribuirExtrasAcumuladas(linhas, params = {}) {
  const cfg = params?.horas_extras || {};
  if (cfg.acumulo !== 'mensal') return null;
  const total = linhas.reduce((acc, l) => acc + (l.extraMin || 0), 0);
  if (total <= 0) return null;
  const classificadas = calcularExtras({ extraMin: total, tipoDia: 'dias_uteis', params });
  // Distribui proporcionalmente ao extra de cada dia.
  const mapa = {};
  for (const l of linhas) {
    mapa[l.data] = total > 0 ? (l.extraMin || 0) / total * classificadas.extraMin : 0;
  }
  return { total, classificadas, mapa };
}
