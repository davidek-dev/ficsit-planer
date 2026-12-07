import { describe, expect, it } from 'vitest';
import { CalcError, evaluate, plainNumber } from './calc-expr';

describe('Rechner', () => {
  it('rechnet Punkt vor Strich, Klammern, Potenzen', () => {
    expect(evaluate('2+3*4')).toBe(14);
    expect(evaluate('(2+3)*4')).toBe(20);
    expect(evaluate('2^3^2')).toBe(512);
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('10 ÷ 4 × 2 − 1')).toBe(4);
  });
  it('versteht Komma und Punkt als Dezimalzeichen und Tausenderpunkte', () => {
    expect(evaluate('1,5*2')).toBe(3);
    expect(evaluate('1.5*2')).toBe(3);
    expect(evaluate('1.234.567')).toBe(1234567);
    expect(evaluate('1.234,5')).toBe(1234.5);
  });
  it('Prozent, Funktionen, ans, implizite Multiplikation', () => {
    expect(evaluate('250%*60')).toBe(150);
    expect(evaluate('auf(812,4/120)')).toBe(7);
    expect(evaluate('max(3;7;5)')).toBe(7);
    expect(evaluate('wurzel(16)')).toBe(4);
    expect(evaluate('ans/2', 30)).toBe(15);
    expect(evaluate('2(3+4)')).toBe(14);
  });
  it('meldet Fehler verständlich', () => {
    expect(() => evaluate('1/0')).toThrow(CalcError);
    expect(() => evaluate('2+')).toThrow('Ausdruck endet zu früh');
    expect(() => evaluate('foo(2)')).toThrow('kenne ich nicht');
    expect(() => evaluate('(1+2')).toThrow('„)“ fehlt');
  });
  it('gibt Ergebnisse so aus, dass man sie wieder eingeben kann', () => {
    expect(plainNumber(1234.5)).toBe('1234,5');
    expect(plainNumber(1 / 3)).toBe('0,333333');
    expect(evaluate(plainNumber(1234.5))).toBe(1234.5);
  });
});
