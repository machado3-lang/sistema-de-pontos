/**
 * Interjornada — descanso entre jornadas (Art. 66 CLT: 11h) e bloco semanal
 * de 35h (11h + 24h de DSR).
 *
 * Calcula, para cada dia com entrada, o intervalo desde a última saída do dia
 * trabalhado anterior. Quando a regra de 35h está habilitada e existem dias de
 * DSR/feriado entre as duas jornadas, calcula também a falta para 35h.
 */

import { addDays, diffDays, formatMinutes, toMinutes, weekdayKey, dayType } from './time.js';
import { normalizarDiasDSR } from './dsr.js';

function primeiraEntrada(linha) {
  const par = (linha.pares || []).find((p) => p?.entrada);
  return par ? par.entrada.minutes : null;
}

function ultimaSaida(linha) {
  const pares = (linha.pares || []).filter((p) => p?.saida);
  if (!pares.length) return null;
  return pares[pares.length - 1].saida.minutes;
}

export function calcularInterjornadas({ linhas = [], params = {}, feriados = [] } = {}) {
  const cfg = params?.intervalo || {};
  const minimo11 = toMinutes(cfg.interjornada_minima || '11:00') || 660;
  const minimo35 = toMinutes(cfg.interjornada_dsr_minima || '35:00') || 2100;
  const extra11Ativa = cfg.interjornada_extra_ativa === true;
  const dsrAtiva = cfg.interjornada_dsr_ativa === true;
  const extraDsrAtiva = dsrAtiva && cfg.interjornada_dsr_extra_ativa === true;
  const diasDsr = normalizarDiasDSR(params?.dsr || {});

  let anterior = null;

  for (const linha of linhas || []) {
    const entrada = primeiraEntrada(linha);
    const saida = ultimaSaida(linha);

    linha.interjornadaMin = 0;
    linha.interjornadaFaltanteMin = 0;
    linha.interjornadaDsrAplicavel = false;
    linha.interjornadaDsrFaltanteMin = 0;
    linha.interjornadaExtraMin = 0;
    linha.interjornadaSaidaAnterior = null;
    linha.interjornadaEntradaAtual = null;

    if (entrada === null) {
      if (saida !== null) anterior = { data: linha.data, saida };
      continue;
    }

    linha.interjornadaEntradaAtual = { data: linha.data, hora: formatMinutes(entrada % 1440) };

    if (!anterior) {
      if (saida !== null) anterior = { data: linha.data, saida };
      continue;
    }

    const qtdDias = diffDays(anterior.data, linha.data);
    let descanso = qtdDias * 1440 + entrada - anterior.saida;
    if (!Number.isFinite(descanso) || descanso < 0) descanso = 0;

    const faltante11 = Math.max(0, minimo11 - descanso);

    // O bloco de 35h se aplica quando há ao menos um dia de DSR/feriado
    // entre a jornada anterior e esta (ex.: sábado -> segunda com domingo no meio).
    let temBlocoDsr = false;
    if (dsrAtiva && qtdDias > 1) {
      for (let i = 1; i < qtdDias; i++) {
        const dataMeio = addDays(anterior.data, i);
        if (diasDsr.includes(weekdayKey(dataMeio)) || dayType(dataMeio, feriados) === 'feriados') {
          temBlocoDsr = true;
          break;
        }
      }
    }
    const faltanteDsr = temBlocoDsr ? Math.max(0, minimo35 - descanso) : 0;

    const extra11 = extra11Ativa ? faltante11 : 0;
    const extraDsr = extraDsrAtiva ? faltanteDsr : 0;

    linha.interjornadaMin = descanso;
    linha.interjornadaFaltanteMin = faltante11;
    linha.interjornadaDsrAplicavel = temBlocoDsr;
    linha.interjornadaDsrFaltanteMin = faltanteDsr;
    linha.interjornadaExtraMin = Math.max(extra11, extraDsr);
    linha.interjornadaSaidaAnterior = {
      data: anterior.data,
      hora: formatMinutes(anterior.saida % 1440),
    };

    if (saida !== null) anterior = { data: linha.data, saida };
  }

  return linhas;
}
