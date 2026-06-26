// Generates src/macaulay2.grammar from src/macaulay2.grammar.template + src/operator-info.json
import { readFileSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const opInfo = JSON.parse(readFileSync(join(root, 'src/operator-info.json'), 'utf8'))
const template = readFileSync(join(root, 'src/macaulay2.grammar.template'), 'utf8')

function isWord(s) { return /^[a-zA-Z]/.test(s) }
function tok(s) { return isWord(s) ? `kw<"${s}">` : JSON.stringify(s) }
function longestFirst(syms) {
  return [...syms].sort((a, b) => b.length - a.length || a.localeCompare(b))
}

// Each precedence level is faithful to M2's operator table (one numeric level
// per group, no merging).  Cause A of the design notes confirmed that the full
// per-level operator machine is cheap to build; the merging hacks were never
// what caused the OOM.  We track every level actually referenced together with
// its associativity so the @precedence block is exact.
const precAssoc = new Map() // number -> 'left' | 'right' | null
function useP(n, assoc = null) {
  if (!precAssoc.has(n) || (precAssoc.get(n) == null && assoc != null)) {
    precAssoc.set(n, assoc)
  }
  return `p${n}`
}

// Synthetic, grammar-specific levels (not from M2's getParsing):
//   ADJ      adjacency / function application  (tree-sitter operator_info.adjacent)
//   ADJ_IDX  adjacency before [ or <|          (lower-precedence indexing form)
const ADJ = opInfo.adjacent           // 61
const ADJ_IDX = 56                    // golys-specific, matches tree-sitter

// `,` (sequence) is not a binary operator here: it builds a CommaList instead.
const COMMA_PREC = 10

// --- BinaryExpr (one faithful alternative per group) ---
function genBinaryExpr() {
  const rules = []
  const alts = []
  const groups = opInfo.binary
    .filter(g => g.precedence !== COMMA_PREC)
    .sort((a, b) => a.precedence - b.precedence)

  // Both operands are the single `expr` nonterminal (which includes the control
  // constructs); the `!pN` markers carry M2's precedence.  Because the control
  // constructs sit at the loosest `pctl` level and their clause bodies extend
  // right, `1 + if p then a else b` parses as `1 + (if ...)` and `if x then y
  // else z + w` as `if x then y else (z + w)` — without parentheses.  Using one
  // shared `expr` (rather than a separate right-operand nonterminal) is what
  // keeps the LR table from exploding.
  for (const g of groups) {
    const syms = longestFirst(g.symbols)
    const p = useP(g.precedence, g.associativity)
    if (syms.length === 1) {
      alts.push(`  expr !${p} ${tok(syms[0])} expr`)
    } else {
      const name = `binOp${g.precedence}`
      rules.push(`${name} { ${syms.map(tok).join(' | ')} }`)
      alts.push(`  expr !${p} ${name} expr`)
    }
  }
  return [...rules, '', `BinaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- PostfixExpr (one faithful alternative per group) ---
function genPostfixExpr() {
  const rules = []
  const alts = []
  for (const g of [...opInfo.postfix].sort((a, b) => a.precedence - b.precedence)) {
    const syms = longestFirst(g.symbols)
    const p = useP(g.precedence)
    if (syms.length === 1) {
      alts.push(`  expr !${p} ${tok(syms[0])}`)
    } else {
      const name = `postfixOp${g.precedence}`
      rules.push(`${name} { ${syms.map(tok).join(' | ')} }`)
      alts.push(`  expr !${p} ${name}`)
    }
  }
  return [...rules, '', `PostfixExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- UnaryExpr (one faithful alternative per group) ---
// M2's control/debug keywords share precedence 12 (PREC.CONTROL).  Like
// tree-sitter, they are routed away from the generic prefix table and given the
// loosest, right-greedy `pctl` level so `return a + b` is `return (a + b)`.
const CONTROL_PREC = 12
function genUnaryExpr() {
  const rules = []
  const alts = []

  // Control/debug prefix keywords (M2 precedence 12), at the loosest right-greedy
  // `pctl` level like tree-sitter's debug_clause.  Every keyword may take an
  // operand (`return a`, `throw e`) — that form lives in `expr` as a UnaryExpr.
  // A single `DebugExpr` rule with an OPTIONAL operand handles both `return`
  // (bare) and `return a`.  At the loosest `pctl` level the parser prefers
  // shifting the operand, so `return a` reads as `DebugExpr(return, a)` rather
  // than application `(return) a`, and a single rule means no bare/with-operand
  // reduce/reduce conflict.  Referenced as an `expr` alternative (see template).
  const debugKw = longestFirst([...new Set(opInfo.unary
    .filter(u => !u.binary && u.precedence === CONTROL_PREC)
    .flatMap(g => g.symbols))])
  if (debugKw.length) {
    rules.push(`debugKw { ${debugKw.map(s => `kw<"${s}">`).join(' | ')} }`)
    rules.push(`DebugExpr { !pctl debugKw expr? }`)
  }

  // Operator prefixes (`-`, `not`, `#`, ...).  Operand is `expr` (not `rhs`):
  // allowing control as a prefix operand too pushes the LR build past 4 GB, and
  // `- if ...` is vanishingly rare.  Control as a binary RIGHT operand (above)
  // is the case that matters (`1 + if ...`, `x -> if ...`).
  const prefixGroups = opInfo.unary
    .filter(u => !(!u.binary && u.precedence === CONTROL_PREC))
    .filter(g => g.precedence !== COMMA_PREC)
    .sort((a, b) => a.precedence - b.precedence)

  for (const g of prefixGroups) {
    const syms = longestFirst(g.binary
      ? g.symbols.filter(s => !isWord(s))
      : g.symbols)
    if (!syms.length) continue
    const p = useP(g.precedence, g.binary ? null : precAssoc.get(g.precedence) ?? null)
    if (syms.length === 1) {
      alts.push(`  !${p} ${tok(syms[0])} expr`)
    } else {
      const name = `unaryOp${g.precedence}`
      rules.push(`${name} { ${syms.map(tok).join(' | ')} }`)
      alts.push(`  !${p} ${name} expr`)
    }
  }

  return [...rules, '', `UnaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// Generate sections first so precAssoc is fully populated.
const binarySection  = genBinaryExpr()
const postfixSection = genPostfixExpr()
const unarySection   = genUnaryExpr()

// Adjacency levels are referenced from the static template (Application rule).
useP(ADJ, 'right')
useP(ADJ_IDX, 'right')

// --- @precedence block ---
// Lezer reads @precedence from highest binding power to lowest (earlier entries
// win).  M2's larger precedence numbers bind tighter, so emit numeric levels
// DESCENDING.  `trailer` sits above everything so optional trailing clauses
// (`else`, ...) shift greedily; `pctl` sits below everything so control
// constructs are the loosest, right-extending operands.
function genPrecedenceBlock() {
  const lines = [...precAssoc.keys()]
    .sort((a, b) => b - a)
    .map(n => {
      const assoc = precAssoc.get(n)
      const nm = `p${n}`
      if (assoc === 'left') return `  ${nm} @left`
      if (assoc === 'right') return `  ${nm} @right`
      return `  ${nm}`
    })
  return `@precedence {\n  trailer @right,\n${lines.join(',\n')},\n  pctl @right\n}`
}

const generated = template
  .replace('// @inject:precedence', genPrecedenceBlock())
  .replace('// @inject:operators', [binarySection, postfixSection, unarySection].join('\n\n'))

writeFileSync(join(root, 'src/macaulay2.grammar'), generated)
console.log('Generated src/macaulay2.grammar')
