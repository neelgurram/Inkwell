/**
 * Turns the LaTeX a model reaches for into maths a person can read.
 *
 * The tutor is told to write maths as plain text, because there is no LaTeX
 * renderer here. It mostly does, and then sometimes does not — and when it does
 * not, what lands on screen is `\(\displaystyle \frac{dr}{dt}\)`, which reads
 * as the app being broken rather than as an equation.
 *
 * Asking more firmly is not a fix for something that fails intermittently, so
 * the markup is translated on the way in. Deliberately small: this handles the
 * handful of commands that actually turn up in a tutoring reply and leaves
 * anything else alone rather than mangling it.
 */

const GREEK: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', theta: 'θ',
  lambda: 'λ', mu: 'μ', pi: 'π', rho: 'ρ', sigma: 'σ', tau: 'τ', phi: 'φ',
  omega: 'ω', Delta: 'Δ', Sigma: 'Σ', Omega: 'Ω', Theta: 'Θ',
}

const SYMBOLS: Record<string, string> = {
  times: '×', cdot: '·', div: '÷', pm: '±', leq: '≤', geq: '≥', neq: '≠',
  approx: '≈', infty: '∞', int: '∫', sum: 'Σ', sqrt: '√', to: '→', rightarrow: '→',
}

/** `\frac{a}{b}` -> `a/b`, innermost first so nesting resolves. */
function unfrac(s: string): string {
  // Braces can nest, so the pattern only matches a frac whose two arguments
  // contain no braces of their own; repeating collapses the nesting outward.
  const simple = /\\d?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/
  let out = s
  for (let i = 0; i < 8 && simple.test(out); i++) {
    out = out.replace(simple, (_, a: string, b: string) => {
      const top = a.trim()
      const bottom = b.trim()
      // Parenthesise anything that is not a single term, or a/b+c reads wrong.
      // A term that is already a quotient needs them too: an unbracketed
      // 1/2/3 is technically right and still makes the reader stop and work
      // out which division came first.
      const wrap = (t: string) => (/[+\-\s/]/.test(t) ? `(${t})` : t)
      return `${wrap(top)}/${wrap(bottom)}`
    })
  }
  return out
}

export function plainMaths(input: string): string {
  let s = input

  // Math mode delimiters carry no meaning once the markup inside is gone.
  s = s.replace(/\\[[(]/g, '').replace(/\\[\])]/g, '')
  s = s.replace(/\$\$?/g, '')

  // Layout-only commands.
  s = s.replace(/\\(displaystyle|textstyle|left|right|!|,|;|:|quad|qquad)\b/g, ' ')
  s = s.replace(/\\\\/g, '\n')

  s = unfrac(s)

  // \sqrt{x} -> √(x); \text{...} keeps its words.
  s = s.replace(/\\sqrt\s*\{([^{}]*)\}/g, '√($1)')
  s = s.replace(/\\(?:text|mathrm|mathbf|operatorname)\s*\{([^{}]*)\}/g, '$1')

  s = s.replace(/\\([A-Za-z]+)/g, (whole, name: string) =>
    GREEK[name] ?? SYMBOLS[name] ?? name)

  // Superscripts and subscripts: r^{2} -> r^2, x_{i} -> x_i.
  s = s.replace(/([\^_])\s*\{([^{}]*)\}/g, '$1$2')

  // Whatever braces are left were grouping for the renderer, not content.
  s = s.replace(/[{}]/g, '')

  // The substitutions leave gaps behind them.
  s = s.replace(/[ \t]{2,}/g, ' ')
  s = s.replace(/[ \t]+([),.;:?!])/g, '$1')
  s = s.replace(/([(])[ \t]+/g, '$1')
  return s.replace(/[ \t]+$/gm, '')
}
