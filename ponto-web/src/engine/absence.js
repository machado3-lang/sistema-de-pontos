/**
 * Faltas e atrasos.
 * Separa:
 *  - faltaDiaInteiroMin: ausência total do dia previsto (sem batidas);
 *  - atrasoMin: débito parcial (dias com batidas: entrada tardia, saída
 *    antecipada, intervalo, etc.).
 */

export function calcularFaltas({
  previstoMin = 0,
  faltaBase = 0,
  justificativa = '',
  temBatidas = false,
} = {}) {
  let base = Math.max(0, Math.round(faltaBase || 0));
  if (previstoMin > 0) base = Math.min(base, previstoMin);

  const diaInteiro = !temBatidas && previstoMin > 0;
  const faltaDiaInteiroMin = diaInteiro ? base : 0;
  const atrasoMin = diaInteiro ? 0 : base;

  if (justificativa) {
    return {
      faltaBaseTotal: base,
      faltaDiaInteiroMin,
      atrasoMin,
      faltaJustificadaMin: base,
      justificada: true,
    };
  }
  return {
    faltaBaseTotal: base,
    faltaDiaInteiroMin,
    atrasoMin,
    faltaJustificadaMin: 0,
    justificada: false,
  };
}
