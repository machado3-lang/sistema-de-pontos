/**
 * Utilitários de intervalos para classificação por data/hora real.
 * Trabalha em minutos absolutos relativos à data-base do dia (00:00 = 0).
 */

import { addDays, dayType } from './time.js';

/** Converte pares de batidas em intervalos [entradaMin, saidaMin]. */
export function intervalosDosPares(pares = []) {
  return (pares || [])
    .filter((p) => p?.entrada && p?.saida && p.saida.minutes > p.entrada.minutes)
    .map((p) => [p.entrada.minutes, p.saida.minutes])
    .sort((a, b) => a[0] - b[0]);
}

/** Subtrai intervalos previstos dos intervalos trabalhados (trabalhado − previsto). */
export function subtrairIntervalos(trabalhados = [], previstos = []) {
  const prev = (previstos || [])
    .filter(([a, b]) => b > a)
    .map(([a, b]) => [a, b])
    .sort((a, b) => a[0] - b[0]);
  const saida = [];
  for (const [inicio, fim] of trabalhados || []) {
    let partes = [[inicio, fim]];
    for (const [pIni, pFim] of prev) {
      const proximas = [];
      for (const [a, b] of partes) {
        if (pFim <= a || pIni >= b) {
          proximas.push([a, b]);
          continue;
        }
        if (pIni > a) proximas.push([a, Math.min(pIni, b)]);
        if (pFim < b) proximas.push([Math.max(pFim, a), b]);
      }
      partes = proximas;
    }
    for (const [a, b] of partes) if (b > a) saida.push([a, b]);
  }
  return saida.sort((a, b) => a[0] - b[0]);
}

/**
 * Divide intervalos em segmentos por data real e por janela noturna.
 * Retorna peças com { data, tipoDia, noturno, minutos }.
 *
 * @param {Array<[number, number]>} intervalos
 * @param {object} opts
 * @param {string} opts.dataBase YYYY-MM-DD do dia de referência (offset 0)
 * @param {string[]} [opts.feriados]
 * @param {object} [opts.noturno] configuração normalizada de noturno
 * @param {(data:string, offsetDia:number)=>string} [opts.tipoParaData]
 */
export function segmentarPorDataENoturno(intervalos = [], {
  dataBase,
  feriados = [],
  noturno = {},
  tipoParaData,
} = {}) {
  const ativo = noturno?.ativo !== false;
  const jIni = timeToMinutes(noturno?.inicio || '22:00');
  const jFim = timeToMinutes(noturno?.fim || '05:00');
  const cruzaMeiaNoite = jFim <= jIni;
  const segmentos = [];

  const overlap = (a, b, x, y) => Math.max(0, Math.min(b, y) - Math.max(a, x));

  for (const [inicioAbs, fimAbs] of intervalos || []) {
    if (!(fimAbs > inicioAbs)) continue;
    const diaInicial = Math.floor(inicioAbs / 1440);
    const diaFinal = Math.floor((fimAbs - 1) / 1440);
    for (let offset = diaInicial; offset <= diaFinal; offset++) {
      const base = offset * 1440;
      const iniAbs = Math.max(inicioAbs, base);
      const fimAbsDia = Math.min(fimAbs, base + 1440);
      if (fimAbsDia <= iniAbs) continue;
      const localIni = iniAbs - base;
      const localFim = fimAbsDia - base;
      const data = addDays(dataBase, offset);
      const tipoDia = tipoParaData
        ? tipoParaData(data, offset)
        : dayType(data, feriados);

      let noite = 0;
      if (ativo) {
        if (cruzaMeiaNoite) {
          noite += overlap(localIni, localFim, 0, jFim);
          noite += overlap(localIni, localFim, jIni, 1440);
        } else {
          noite += overlap(localIni, localFim, jIni, jFim);
        }
      }
      const total = localFim - localIni;
      const diurno = total - noite;
      if (noite > 0) segmentos.push({ data, tipoDia, noturno: true, minutos: noite });
      if (diurno > 0) segmentos.push({ data, tipoDia, noturno: false, minutos: diurno });
    }
  }
  return segmentos;
}

function timeToMinutes(value) {
  if (typeof value === 'number') return value;
  const [h, m] = String(value || '').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Escala os minutos dos segmentos para que a soma seja exatamente `totalAlvo`
 * (usa arredondamento inteiro por maior resto), preservando a proporção.
 */
export function alocarMinutosInteiros(segmentos = [], totalAlvo = 0) {
  const alvo = Math.max(0, Math.round(totalAlvo || 0));
  if (alvo <= 0 || segmentos.length === 0) return [];
  const soma = segmentos.reduce((acc, s) => acc + (s.minutos || 0), 0);
  if (soma <= 0) return [];
  const fator = alvo / soma;
  const itens = segmentos.map((s) => ({
    ...s,
    __float: (s.minutos || 0) * fator,
  }));
  const bases = itens.map((s) => Math.floor(s.__float));
  let resto = alvo - bases.reduce((acc, v) => acc + v, 0);
  const ordem = itens
    .map((s, i) => ({ i, frac: s.__float - Math.floor(s.__float) }))
    .sort((a, b) => b.frac - a.frac);
  for (let k = 0; k < ordem.length && resto > 0; k++) {
    bases[ordem[k].i] += 1;
    resto -= 1;
  }
  return itens
    .map((s, i) => ({ ...s, minutos: bases[i] }))
    .filter((s) => s.minutos > 0);
}
