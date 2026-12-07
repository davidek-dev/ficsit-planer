/**
 * Kleiner Rechner ohne eval: + − × ÷ ^ %, Klammern, Komma oder Punkt als Dezimalzeichen,
 * Funktionen (wurzel/sqrt, auf/ceil, ab/floor, rund/round, min, max) und "ans" für das letzte Ergebnis.
 */
export class CalcError extends Error {}

type Tok = { t: 'num'; v: number } | { t: 'op'; v: string } | { t: 'id'; v: string };

const FUNCS: Record<string, (...a: number[]) => number> = {
  sqrt: Math.sqrt, wurzel: Math.sqrt,
  ceil: Math.ceil, auf: Math.ceil,
  floor: Math.floor, ab: Math.floor,
  round: Math.round, rund: Math.round,
  min: Math.min, max: Math.max, abs: Math.abs,
};

function tokenize(src: string): Tok[] {
  const s = src.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s+/g, '');
  const out: Tok[] = [];
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/[0-9.,]/.test(c)) {
      let j = i;
      while (j < s.length && /[0-9.,]/.test(s[j])) j++;
      const raw = s.slice(i, j);
      // Ein Trennzeichen = Dezimalzeichen (Komma oder Punkt). Mehrere gleiche Punkte = Tausender (1.234.567)
      let norm = raw;
      if ((raw.match(/[.,]/g) ?? []).length > 1) {
        const last = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
        const dots = (raw.match(/\./g) ?? []).length;
        const commas = (raw.match(/,/g) ?? []).length;
        if (commas === 0 || dots === 0) norm = raw.replace(/[.,]/g, ''); // nur Tausender
        else norm = raw.slice(0, last).replace(/[.,]/g, '') + '.' + raw.slice(last + 1);
      } else norm = raw.replace(',', '.');
      const v = Number(norm);
      if (!Number.isFinite(v) || norm === '.' ) throw new CalcError(`Zahl „${raw}“ verstehe ich nicht`);
      out.push({ t: 'num', v });
      i = j;
    } else if (/[a-zäöü]/i.test(c)) {
      let j = i;
      while (j < s.length && /[a-zäöü]/i.test(s[j])) j++;
      out.push({ t: 'id', v: s.slice(i, j).toLowerCase() });
      i = j;
    } else if ('+-*/^()%;'.includes(c)) {
      out.push({ t: 'op', v: c === ';' ? ',' : c });
      i++;
    } else {
      throw new CalcError(`Zeichen „${c}“ verstehe ich nicht`);
    }
  }
  return out;
}

export function evaluate(src: string, ans = 0): number {
  if (!src.trim()) throw new CalcError('Leer');
  // Argumente in Funktionen mit Semikolon trennen, weil das Komma Dezimalzeichen ist
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const isOp = (v: string) => peek()?.t === 'op' && peek()!.v === v;
  const expect = (v: string) => { if (!isOp(v)) throw new CalcError(`„${v}“ fehlt`); p++; };

  function expr(): number {
    let v = term();
    while (isOp('+') || isOp('-')) { const o = toks[p++].v; const r = term(); v = o === '+' ? v + r : v - r; }
    return v;
  }
  function term(): number {
    let v = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const o = toks[p++].v; const r = unary();
        if (o === '/' && r === 0) throw new CalcError('Division durch 0');
        v = o === '*' ? v * r : v / r;
      } else if (peek() && (peek()!.t === 'num' || peek()!.t === 'id' || isOp('('))) {
        v *= unary(); // 2(3+4) oder 2 ans
      } else return v;
    }
  }
  // Vorzeichen bindet schwächer als ^ (−2^2 = −4), der Exponent darf ein Vorzeichen haben
  function unary(): number {
    if (isOp('-')) { p++; return -unary(); }
    if (isOp('+')) { p++; return unary(); }
    return power();
  }
  function power(): number {
    const b = postfix();
    if (isOp('^')) { p++; return b ** unary(); }
    return b;
  }
  function postfix(): number {
    let v = atom();
    while (isOp('%')) { p++; v /= 100; }
    return v;
  }
  function atom(): number {
    const t = peek();
    if (!t) throw new CalcError('Ausdruck endet zu früh');
    if (t.t === 'num') { p++; return t.v; }
    if (t.t === 'id') {
      p++;
      if (t.v === 'ans') return ans;
      if (t.v === 'pi') return Math.PI;
      const f = FUNCS[t.v];
      if (!f) throw new CalcError(`„${t.v}“ kenne ich nicht`);
      expect('(');
      const args = [expr()];
      while (isOp(',')) { p++; args.push(expr()); }
      expect(')');
      return f(...args);
    }
    if (isOp('(')) { p++; const v = expr(); expect(')'); return v; }
    throw new CalcError(`Unerwartet: „${t.v}“`);
  }
  const v = expr();
  if (p < toks.length) throw new CalcError(`Unerwartet: „${toks[p].v}“`);
  if (!Number.isFinite(v)) throw new CalcError('Ergebnis ist keine Zahl');
  return v;
}

/** Zahl so, dass man sie wieder eingeben kann: Komma als Dezimalzeichen, ohne Tausenderpunkte */
export function plainNumber(v: number): string {
  const r = Math.round(v * 1e6) / 1e6;
  return String(r).replace('.', ',');
}
