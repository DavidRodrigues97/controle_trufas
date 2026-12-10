// Cálculo da distribuição entre sócios no fechamento do mês.

export interface SocioSaldo {
  id: number;
  nome: string;
  percentual: number;
  total_recebido: number; // soma de tudo que já recebeu (aportes contam negativo)
}

export interface Sugestao {
  socio_id: number;
  nome: string;
  valor: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Divide `valor` entre os sócios.
 *  - 'igualar': como na planilha — quem recebeu menos até agora (ou pagou gastos
 *    do bolso) recebe mais, para que todos fiquem com a parte do seu percentual.
 *  - 'percentual': divide só o valor do mês pelo percentual de cada um.
 */
export function sugerirDistribuicao(socios: SocioSaldo[], valor: number, modo: 'igualar' | 'percentual' = 'igualar'): Sugestao[] {
  const somaPct = socios.reduce((s, x) => s + Number(x.percentual), 0) || 1;
  if (!socios.length || valor <= 0) return socios.map((s) => ({ socio_id: s.id, nome: s.nome, valor: 0 }));

  let brutos: number[];
  if (modo === 'percentual') {
    brutos = socios.map((s) => (valor * s.percentual) / somaPct);
  } else {
    // alvo de cada um = pct * (total já distribuído + valor novo); ninguém recebe negativo
    let ativos = socios.map((_, i) => i);
    brutos = socios.map(() => 0);
    for (let iter = 0; iter < socios.length; iter++) {
      const pctAtivos = ativos.reduce((s, i) => s + Number(socios[i].percentual), 0);
      const totalAtivos = ativos.reduce((s, i) => s + Number(socios[i].total_recebido), 0) + valor;
      const neg: number[] = [];
      for (const i of ativos) {
        brutos[i] = (totalAtivos * socios[i].percentual) / pctAtivos - Number(socios[i].total_recebido);
        if (brutos[i] < 0) neg.push(i);
      }
      if (!neg.length) break;
      neg.forEach((i) => (brutos[i] = 0));
      ativos = ativos.filter((i) => !neg.includes(i));
    }
  }
  // arredonda para centavos e joga a diferença no maior valor
  const res = brutos.map((b, i) => ({ socio_id: socios[i].id, nome: socios[i].nome, valor: r2(b) }));
  const dif = r2(valor - res.reduce((s, x) => s + x.valor, 0));
  if (dif !== 0) {
    const maior = res.reduce((m, x) => (x.valor > m.valor ? x : m), res[0]);
    maior.valor = r2(maior.valor + dif);
  }
  return res;
}

/**
 * Valor sugerido para distribuir no fechamento:
 * lucro do mês menos o percentual de segurança, sem passar do que há em caixa.
 * Arredonda para baixo, em centavos.
 */
export function valorADistribuir(lucroMes: number, pctSeguranca: number, caixa: number): number {
  const pct = Math.min(100, Math.max(0, pctSeguranca || 0));
  const bruto = Math.min(lucroMes * (1 - pct / 100), caixa);
  return bruto > 0 ? Math.floor(bruto * 100 + 1e-6) / 100 : 0;
}
