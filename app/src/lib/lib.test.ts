import { describe, expect, it } from 'vitest';
import { parseData, parseValor, similaridadeNome } from './format';
import { acharCliente, lerComprovante } from './comprovante';
import { sugerirDistribuicao, valorADistribuir } from './distribuicao';

describe('format', () => {
  it('valores', () => {
    expect(parseValor('R$ 1.234,56')).toBe(1234.56);
    expect(parseValor('-R$ 10,00')).toBe(-10);
    expect(parseValor('10.50')).toBe(10.5);
    expect(parseValor('-12,5')).toBe(-12.5);
  });
  it('datas', () => {
    expect(parseData('10/12/2026 14:32')).toBe('2026-12-10');
    expect(parseData('10 DEZ 2026 - 14:32:11')).toBe('2026-12-10');
    expect(parseData('1 de novembro de 2026')).toBe('2026-11-01');
    expect(parseData('05/07/26')).toBe('2026-07-05');
  });
  it('nomes', () => {
    expect(similaridadeNome('LUCIANA PEREIRADE ALMEIDA', 'Luciana Pereira de Almeida')).toBeGreaterThan(0.5);
    expect(similaridadeNome('JOAO PEDRO CAMARGO DIAS', 'João P C Dias')).toBeGreaterThan(0.8);
    expect(similaridadeNome('BEATRIZ MORAES LIMA', 'MARIA DA SILVA')).toBeLessThan(0.3);
  });
});

describe('comprovante', () => {
  const titulares = ['Carlos da Silva Teixeira'];

  it('PIX recebido estilo Inter', () => {
    const t = `Pix recebido
R$ 25,00
Data e hora
10/12/2026 às 14:32
Quem pagou
Nome
Paula Ferreira de Andrade Costa
CPF
***.123.456-**
Instituição
NU PAGAMENTOS
Quem recebeu
Nome
Carlos da Silva Teixeira
Instituição
BANCO INTER
ID da transação
E00416968202612101432abcDEF12345`;
    const d = lerComprovante(t, titulares);
    expect(d.valor).toBe(25);
    expect(d.data).toBe('2026-12-10');
    expect(d.pagador).toBe('PAULA FERREIRA DE ANDRADE COSTA');
    expect(d.recebedor).toBe('CARLOS DA SILVA TEIXEIRA');
    expect(d.direcao).toBe('entrada');
    expect(d.idTransacao).toBe('E00416968202612101432ABCDEF12345');
  });

  it('Comprovante Nubank (enviado para a conta da empresa)', () => {
    const t = `Comprovante de transferência
10 DEZ 2026 - 09:12:44
Valor R$ 15,00
Tipo de transferência Pix
Destino
Nome Carlos da Silva Teixeira
Instituição BCO INTER S.A.
Origem
Nome Renata dos Reis de Melo Prado
Instituição NU PAGAMENTOS - IP`;
    const d = lerComprovante(t, titulares);
    expect(d.valor).toBe(15);
    expect(d.pagador).toBe('RENATA DOS REIS DE MELO PRADO');
    expect(d.direcao).toBe('entrada');
  });

  it('PIX enviado para fornecedor', () => {
    const t = `Pix enviado
Valor: R$ 205,96
Data: 21/07/2026
Pagador: Carlos da Silva Teixeira
Favorecido: OLIANCHI COMERCIO DE ALIMENTOS LTDA`;
    const d = lerComprovante(t, titulares);
    expect(d.valor).toBe(205.96);
    expect(d.direcao).toBe('saida');
    expect(d.recebedor).toContain('OLIANCHI');
  });

  it('acha cliente por nome aproximado', () => {
    const clientes = [
      { id: 1, nome: 'Paula Ferreira', nomes_pix: ['PAULA FERREIRA DE ANDRADE COSTA'] },
      { id: 2, nome: 'Renata Prado', nomes_pix: [] },
    ];
    expect(acharCliente('Paula Ferreira de Andrade Costa', clientes)?.id).toBe(1);
    expect(acharCliente('RENATA DOS REIS DE MELO PRADO', clientes)?.id).toBe(2);
    expect(acharCliente('FULANO QUALQUER', clientes)).toBeNull();
  });
});

describe('distribuicao', () => {
  it('igualar como na planilha', () => {
    // Totais antes de uma distribuição real da planilha
    const socios = [
      { id: 1, nome: 'SOCIO A', percentual: 25, total_recebido: -227 + 487.76 - 35 },
      { id: 2, nome: 'SOCIO B', percentual: 25, total_recebido: -55.96 - 135.74 + 191.7 + 387.76 },
      { id: 3, nome: 'SOCIO C', percentual: 25, total_recebido: 316.9 + 70.86 },
      { id: 4, nome: 'SOCIO D', percentual: 25, total_recebido: 387.76 },
    ];
    const s = sugerirDistribuicao(socios, 511.52);
    expect(s.find((x) => x.nome === 'SOCIO A')!.valor).toBe(249.38);
    expect(s.find((x) => x.nome === 'SOCIO B')!.valor).toBe(87.38);
    expect(s.reduce((a, b) => a + b.valor, 0)).toBeCloseTo(511.52, 2);
  });
  it('percentual simples', () => {
    const s = sugerirDistribuicao([
      { id: 1, nome: 'A', percentual: 50, total_recebido: 0 },
      { id: 2, nome: 'B', percentual: 50, total_recebido: 999 },
    ], 100, 'percentual');
    expect(s.map((x) => x.valor)).toEqual([50, 50]);
  });
  it('lucro do mês menos a segurança, sem passar do caixa', () => {
    expect(valorADistribuir(1000, 10, 5000)).toBe(900);
    expect(valorADistribuir(1000, 10, 500)).toBe(500);
    expect(valorADistribuir(-50, 10, 500)).toBe(0);
    expect(valorADistribuir(333.33, 15, 1000)).toBe(283.33);
    expect(valorADistribuir(1000, 0, 5000)).toBe(1000);
  });
});
