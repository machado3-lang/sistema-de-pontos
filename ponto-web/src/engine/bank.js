/**
 * Banco de horas — créditos, débitos, ajustes, piso/teto e controle
 * diário ou mensal (estilo Secullum/RHiD/EzPoint).
 *
 * Créditos:
 *  - tipos de dia configuráveis (`creditos_dias`);
 *  - faixa (todas / 1ª / última);
 *  - regra de quantidade: integral, excedente acima de X, tudo se atingir X,
 *    ou percentual do extra elegível;
 *  - multiplicador.
 * Débitos:
 *  - faltas de dia inteiro (`incluir_faltas`) e atrasos parciais
 *    (`incluir_atrasos`) separadamente.
 */

export function calcularBanco({ linhas = [], params = {}, saldoInicial = 0 } = {}) {
  const cfg = params?.banco_horas || {};
  if (!cfg.ativo) {
    return {
      ativo: false,
      saldoInicial,
      creditoMin: 0,
      debitoMin: 0,
      ajusteMin: 0,
      saldoFinal: Number(saldoInicial) || 0,
      porData: {},
    };
  }

  const limitePos = (Number(cfg.limite_positivo) || 0) * 60;
  const limiteNeg = (Number(cfg.limite_negativo) || 0) * 60;
  let saldo = Number(saldoInicial) || 0;
  let creditoMin = 0;
  let debitoMin = 0;
  let ajusteMin = 0;
  const porData = {};

  const creditosDiasPadrao = {
    dias_uteis: true,
    sabados: true,
    domingos: true,
    feriados: true,
    trabalho_em_folga: true,
  };
  const creditosDias = { ...creditosDiasPadrao, ...(cfg.creditos_dias || {}) };
  const modoCredito = cfg.credito_modo || 'integral';
  const limiarMin = Math.max(0, Number(cfg.credito_apos_min) || 0);
  const percentualCredito = Math.max(0, Math.min(100, Number(cfg.credito_percentual ?? 100)));
  const multiplicador = Number(cfg.multiplicador) || 1;

  for (let i = 0; i < linhas.length; i++) {
    const linha = linhas[i];
    const faltaDiaInteiro = Number(linha.faltaMin || 0);
    const atrasoParcial = Number(linha.atrasoMin || 0);
    const ajuste = Number(linha.bancoAjusteMin || 0);

    // Extra elegível por tipo de dia real.
    let extraElegivel = 0;
    const porTipo = linha.extrasPorTipoDia;
    if (porTipo && typeof porTipo === 'object' && Object.keys(porTipo).length > 0) {
      for (const [tipo, dados] of Object.entries(porTipo)) {
        if (creditosDias[tipo] === false) continue;
        extraElegivel += Number(dados?.minutos || 0);
      }
    } else {
      const tipo = linha.tipoHora || linha.tipoDia;
      if (!tipo || creditosDias[tipo] !== false) {
        extraElegivel = Number(linha.extraMin || 0);
      }
    }

    let credito = cfg.incluir_extras === false ? 0 : extraElegivel;

    if (cfg.extras_para_banco === 'primeira_faixa') {
      credito = Math.min(credito, Number(linha.extraFaixa1 || 0));
    } else if (cfg.extras_para_banco === 'ultima_faixa') {
      credito = Math.min(credito, Number(linha.extraFaixa2 || 0));
    }

    if (modoCredito === 'excedente') {
      credito = Math.max(0, credito - limiarMin);
    } else if (modoCredito === 'a_partir_limite') {
      credito = credito >= limiarMin ? credito : 0;
    } else if (modoCredito === 'percentual') {
      credito = credito * (percentualCredito / 100);
    }

    if (multiplicador > 0 && multiplicador !== 1) credito *= multiplicador;
    credito = Math.round(credito);

    let debito = 0;
    if (cfg.incluir_faltas !== false) debito += faltaDiaInteiro;
    if (cfg.incluir_atrasos !== false) debito += atrasoParcial;
    debito = Math.round(debito);

    let novo = saldo + credito - debito + ajuste;

    const proximo = linhas[i + 1];
    const fechaAgora = cfg.controle_saldo === 'mensal'
      ? (!proximo || String(linha.data).slice(0, 7) !== String(proximo.data).slice(0, 7))
      : true;

    if (fechaAgora) {
      if (novo > limitePos) {
        credito -= (novo - limitePos);
        novo = limitePos;
      }
      if (novo < -limiteNeg) {
        debito += (-limiteNeg - novo);
        novo = -limiteNeg;
      }
    }

    saldo = novo;
    creditoMin += credito;
    debitoMin += debito;
    ajusteMin += ajuste;

    porData[linha.data] = { credito, debito, ajuste, saldo };
    linha.bancoCreditoMin = credito;
    linha.bancoDebitoMin = debito;
    linha.bancoAjusteMin = ajuste;
    linha.bancoSaldoMin = saldo;
    linha.bancoMin = credito - debito + ajuste;
  }

  return {
    ativo: true,
    saldoInicial,
    creditoMin,
    debitoMin,
    ajusteMin,
    saldoFinal: saldo,
    porData,
  };
}
