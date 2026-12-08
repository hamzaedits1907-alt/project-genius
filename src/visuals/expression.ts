// A small maths parser, because running model-written text as code is not an option.
const FN: Record<string, (x: number) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan, sqrt: Math.sqrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log: Math.log10, floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, cbrt: Math.cbrt,
  fact: (n) => { let f = 1; for (let i = 2; i <= Math.min(n, 170); i++) f *= i; return Number.isInteger(n) && n >= 0 ? f : NaN },
}
type Vars = Record<string, number>
type F = (x: number, v?: Vars) => number

/** `names` are the letters besides x that get their value later. */
export function evaluate(source: string, names: string[] = []): F {
  const src = source.replace(/^\s*(y|f\(x\))\s*=/, '').replaceAll('**', '^').replaceAll('·', '*').replaceAll('×', '*').replaceAll('÷', '/').replaceAll('−', '-').replaceAll('π', 'pi')
  const tokens = (src.match(/\d*\.?\d+(?:e[+-]?\d+)?|[a-z]+|\S/gi) ?? [])
    // "ax" is a times x
    .flatMap((t) => (!Object.hasOwn(FN, t) && t !== 'pi' && t.length > 1 && [...t].every((c) => c === 'x' || names.includes(c)) ? [...t] : [t]))
  let i = 0
  const fail = (): never => {
    throw new Error(`"${source}" okunamadı`)
  }
  const eat = (t: string) => tokens[i] === t && !!++i

  function sum(): F {
    let f = product()
    for (;;) {
      const a = f
      if (eat('+')) { const b = product(); f = (x, v) => a(x, v) + b(x, v) }
      else if (eat('-')) { const b = product(); f = (x, v) => a(x, v) - b(x, v) }
      else return f
    }
  }
  function product(): F {
    let f = unary()
    for (;;) {
      const a = f
      if (eat('*')) { const b = unary(); f = (x, v) => a(x, v) * b(x, v) }
      else if (eat('/')) { const b = unary(); f = (x, v) => a(x, v) / b(x, v) }
      else if (tokens[i] && /^[\da-z.(]/i.test(tokens[i])) { const b = power(); f = (x, v) => a(x, v) * b(x, v) } // 2x, 3(x-1)
      else return f
    }
  }
  function unary(): F {
    if (eat('-')) { const f = unary(); return (x, v) => -f(x, v) }
    eat('+')
    return power()
  }
  function power(): F {
    const a = atom()
    if (!eat('^')) return a
    const b = unary()
    return (x, v) => a(x, v) ** b(x, v)
  }
  function atom(): F {
    const t = tokens[i++] ?? fail()
    if (t === '(') {
      const f = sum()
      return eat(')') ? f : fail()
    }
    if (/^[\d.]/.test(t) && !isNaN(+t)) return () => +t
    if (t === 'x') return (x) => x
    if (names.includes(t)) return (_x, v) => v?.[t] ?? NaN
    if (t === 'pi') return () => Math.PI
    if (t === 'e') return () => Math.E
    const fn = Object.hasOwn(FN, t) ? FN[t] : fail()
    if (!eat('(')) fail()
    const f = sum()
    return eat(')') ? (x, v) => fn(f(x, v)) : fail()
  }
  const f = sum()
  return i < tokens.length ? fail() : f
}
