/**
 * Tolerâncias de cálculo (CLT Art. 58, modo simples e sem tolerância).
 */

import { formatMinutes } from './time.js';
import { emparelharBatidas, somarPares } from './punch.js';

function arredondar(batidas, passo) {
  if (!passo || passo <= 0) return batidas;
  return batidas.map((b) => ({ ...b, minutes: Math.round(b.minutes / passo) * passo }));
}

function diffSimples(trabalhadoBruto, previstoMin, cfg, modo) {
  const diff = trabalhadoBruto - previstoMin;
  const tolEntrada = cfg.tolerancia_entrada_minutos || 0;
  const tolSaida = cfg.tolerancia_saida_minutos || 0;
  let toleranciaMin = 0;
  let extraMin = 0;
  let faltaMin = 0;
  if (diff > 0) {
    toleranciaMin = Math.min(tolSaida, diff);
    extraMin = diff - toleranciaMin;
  } else if (diff < 0) {
    toleranciaMin = Math.min(tolEntrada, -diff);
    faltaMin = -diff - toleranciaMin;
  }
  return {
    extraMin,
    faltaMin,
    toleranciaMin,
    detalhes: [{ tipo: modo, diff, tolEntrada, tolSaida, toleranciaMin, extraMin, faltaMin }],
  };
}

/**
 * @param {object} input
 * @param {Array} input.batidas Batidas normalizadas
 * @param {number} input.previstoMin Carga prevista do dia
 * @param {Array} [input.periodos] Períodos previstos normalizados
 * @param {object} [input.params] Parâmetros normalizados
 * @param {string} [input.tipoDia]
 * @param {string} [input.data]
 */
export function aplicarTolerancia({
  batidas = [],
  previstoMin = 0,
  periodos = [],
  params = {},
  compensado = false,
}) {
  const cfg = params?.clt_art58 || {};
  const modo = cfg.metodo || 'clt_completo';
  const passo = params?.geral?.arredondamento_minutos || 0;
  const lista = arredondar(batidas, passo);
  const pares = emparelharBatidas(lista);
  const trabalhadoBruto = somarPares(pares);

  // Compensado (Flex): ignora o casamento por batidas e compara a carga total do dia.
  if (compensado) {
    const tolerancia = modo === 'nenhuma' || modo === 'none'
      ? { tolerancia_entrada_minutos: 0, tolerancia_saida_minutos: 0 }
      : (modo === 'simples'
        ? cfg
        : {
          tolerancia_entrada_minutos: cfg.limite_diario_minutos ?? 10,
          tolerancia_saida_minutos: cfg.limite_diario_minutos ?? 10,
        });
    const r = diffSimples(trabalhadoBruto, previstoMin, tolerancia, 'compensado');
    return {
      trabalhadoBruto,
      trabalhadoMin: trabalhadoBruto,
      ...r,
      pares,
    };
  }

  if (modo === 'nenhuma' || modo === 'none') {
    const r = diffSimples(trabalhadoBruto, previstoMin, { tolerancia_entrada_minutos: 0, tolerancia_saida_minutos: 0 }, 'nenhuma');
    return { trabalhadoBruto, trabalhadoMin: trabalhadoBruto, ...r, pares };
  }

  if (modo === 'simples' || !periodos.length) {
    const r = diffSimples(trabalhadoBruto, previstoMin, cfg, 'simples');
    return { trabalhadoBruto, trabalhadoMin: trabalhadoBruto, ...r, pares };
  }

  // CLT Art. 58 + Súmula 366/TST (mesma lógica dos exemplos Secullum):
  // - cada batida com desvio > 5 min é contada automaticamente;
  // - desvios <= 5 min entram na soma diária e só são contados se a soma
  //   da coluna (extras ou faltas) ultrapassar 10 min;
  // - ausências de marcação são falta direta, sem tolerância;
  // - marcações inesperadas (fora dos períodos previstos) são extra direto.
  const limiteBatida = cfg.limite_por_batida_minutos ?? 5;
  const limiteDiario = cfg.limite_diario_minutos ?? 10;
  const janela = cfg.janela_minutos ?? 240;

  const periodosEsperados = (periodos || [])
    .map((p) => ({ entrada: p.entradaMin, saida: p.saidaMin, usado: false }))
    .sort((a, b) => a.entrada - b.entrada);

  const detalhes = [];
  let extraAuto = 0;
  let extraTol = 0;
  let faltaAuto = 0;
  let faltaTol = 0;
  let extraDireto = 0;
  let faltaDireta = 0;

  const registrarDesvio = (tipo, minutos, esperado, atual, tipoBatida) => {
    if (minutos <= 0) return;
    const auto = minutos > limiteBatida;
    detalhes.push({ esperado, atual, tipo, minutos, auto, tipoBatida });
    if (tipo === 'extra') {
      if (auto) extraAuto += minutos;
      else extraTol += minutos;
    } else if (auto) faltaAuto += minutos;
    else faltaTol += minutos;
  };

  // Cada par real é associado ao período previsto mais próximo pela entrada.
  for (const par of pares) {
    if (!par.saida) continue; // batida ímpar/incompleta não entra no casamento
    const entradaAtual = par.entrada.minutes;
    const saidaAtual = par.saida.minutes;

    let escolhido = -1;
    let menorDiff = Infinity;
    for (let i = 0; i < periodosEsperados.length; i++) {
      const p = periodosEsperados[i];
      if (p.usado) continue;
      const diff = Math.abs(entradaAtual - p.entrada);
      if (diff < menorDiff) {
        menorDiff = diff;
        escolhido = i;
      }
    }

    if (escolhido >= 0 && menorDiff <= janela) {
      const p = periodosEsperados[escolhido];
      p.usado = true;

      // Entrada: antes = extra; depois = falta.
      const diffEntrada = entradaAtual - p.entrada;
      if (diffEntrada < 0) {
        registrarDesvio('extra', Math.abs(diffEntrada), p.entrada, entradaAtual, 'entrada');
      } else if (diffEntrada > 0) {
        registrarDesvio('falta', diffEntrada, p.entrada, entradaAtual, 'entrada');
      }

      // Saída: depois = extra; antes = falta.
      const diffSaida = saidaAtual - p.saida;
      if (diffSaida > 0) {
        registrarDesvio('extra', diffSaida, p.saida, saidaAtual, 'saida');
      } else if (diffSaida < 0) {
        registrarDesvio('falta', Math.abs(diffSaida), p.saida, saidaAtual, 'saida');
      }
    } else {
      // Par fora de qualquer período previsto: tempo integralmente extra,
      // sem passar pelo filtro de tolerância por batida.
      const minutos = Math.max(0, saidaAtual - entradaAtual);
      if (minutos > 0) {
        extraDireto += minutos;
        detalhes.push({
          esperado: null,
          atual: entradaAtual,
          tipo: 'extra',
          minutos,
          auto: true,
          extra: true,
        });
      }
    }
  }

  // Períodos previstos sem marcação correspondente = falta direta.
  for (const p of periodosEsperados) {
    if (p.usado) continue;
    const minutos = Math.max(0, p.saida - p.entrada);
    if (minutos > 0) {
      faltaDireta += minutos;
      detalhes.push({
        esperado: p.entrada,
        atual: null,
        tipo: 'falta',
        minutos,
        auto: true,
        ausente: true,
      });
    }
  }

  // Soma diária: se a coluna (auto + tolerados) passar de 10 min, tudo conta;
  // se não passar, conta somente o que ultrapassou 5 min por batida.
  const somaExtras = extraAuto + extraTol;
  const extraTolerado = somaExtras > limiteDiario ? somaExtras : extraAuto;
  const absorvidoExtras = somaExtras <= limiteDiario ? extraTol : 0;

  const somaFaltas = faltaAuto + faltaTol;
  const faltaTolerada = somaFaltas > limiteDiario ? somaFaltas : faltaAuto;
  const absorvidoFaltas = somaFaltas <= limiteDiario ? faltaTol : 0;

  const extraMin = extraTolerado + extraDireto;
  const faltaMin = faltaTolerada + faltaDireta;
  const toleranciaMin = absorvidoExtras + absorvidoFaltas;

  return {
    trabalhadoBruto,
    trabalhadoMin: trabalhadoBruto,
    extraMin,
    faltaMin,
    toleranciaMin,
    detalhes,
    pares,
    resumo: {
      modo: 'clt_completo',
      limiteBatida,
      limiteDiario,
      extraPendente: somaExtras,
      faltaPendente: somaFaltas,
      extraDireto,
      faltaDireta,
      toleranciaMin: formatMinutes(toleranciaMin),
    },
  };
}
