// Generates src/macaulay2.grammar from src/macaulay2.grammar.template + src/operator-info.json
import { readFileSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const opInfo = JSON.parse(readFileSync(join(root, 'src/operator-info.json'), 'utf8'))
const template = readFileSync(join(root, 'src/macaulay2.grammar.template'), 'utf8')

// Core's unicode synonyms (`⊗` for `**`, `→` for `->`, ...) parse exactly like
// their targets, so add each to its target's groups.
const SYNONYMS = opInfo.synonyms
for (const g of [...opInfo.binary, ...opInfo.postfix, ...opInfo.unary])
  for (const [syn, target] of Object.entries(SYNONYMS))
    if (g.symbols.includes(target)) g.symbols.push(syn)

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

// `,` (sequence) is not a binary operator here: it builds a Sequence node instead.
const COMMA_PREC = 10

// M2 parses a prefix operand at max(context, ubp) (d/parser.d), so `x^-a*b` is
// `(x^(-a))*b`.  An LR state can't see the outer `^`, so these rows' right
// operands get an extra signed form that reduces at the row's own level.  Only
// `-`/`+`: other prefix operators hardly occur there, and each costs build memory.
const TIGHT_ROWS = [70, 58]
const tightName = p => `unaryAt${p}`

// --- Operator node buckets ---
// Operators are grouped into named nodes so `styleTags` can reach them: without
// a node there is nothing to tag, and a theme such as one-dark -- which colours
// `t.operator` -- would leave every symbolic operator plain.
//
// The groups and their names are Macaulay2's own, taken from the "operators"
// documentation node (Macaulay2Doc/ov_language.m2) and from the compiler's term
// "augmented assignment" (d/binding.d, d/lex.d).
//
// They deliberately do NOT follow @lezer/javascript's ArithOp/BitOp/LogicOp
// naming, because M2 operators are polymorphic in a way JavaScript's are not.
// `|` carries 28 methods: `12 | 10` is bitwise-or (14), `"ab" | "cd"` is string
// concatenation, `{1,2} | {3}` is list concatenation, and Matrix | Matrix is
// horizontal concatenation.  A syntactic node cannot know the operand types, so
// no single semantic bucket is right for it.  M2's documentation groups
// operators by symbol into "arithmetic" and "miscellaneous", which is the
// type-agnostic grouping a parser can actually honour.
//
// (M2 does have bitwise arithmetic -- its docs call `^^` "the bitwise logical
// exclusive-or" and `~` the bitwise complement -- so the point is polymorphism,
// not absence.)
//
// Word-shaped operators (`and`, `or`, `xor`, `not` -- M2 calls these predicates)
// are NOT wrapped: they are already specialized keyword nodes tagged
// t.operatorKeyword, which is how @lezer/python treats and/or/not too.
const M2_CATEGORIES = {
  AssignmentOp: ['=', ':=', '<-'],
  EqualityOp:   ['==', '!=', '===', '=!='],
  ComparisonOp: ['<', '<=', '>', '>=', '?'],
  FunctionOp:   ['->', '@@', '\\', '\\\\'],
  AccessOp:     ['_', '.', '.?', '#', '#?', '@@?'],
  ArithmeticOp: ['!', '+', '-', '*', '·', '/', '//', '%', '^', '&', '++',
                 '**', '^**', '⊠', '⧢', '~', '(*)', ':'],
  FunctorOp:    ['^~', '^!', '^*', '_!', '_*', '|_'],
  // "miscellaneous operators" and "built in operators" both land in the generic
  // Operator node; M2 gives neither group a narrower name.
  Operator:     ['..', '..<', '<<', '>>', '|', '||', '@', '^^', '??', '|-',
                 '<==>', '===>', '==>', '<===', '<==', '^<', '^<=', '^>', '^>=',
                 '_<', '_<=', '_>', '_>=', '_~', '=>', ',', ';'],
}
const CATEGORY_OF = new Map()
for (const [node, syms] of Object.entries(M2_CATEGORIES))
  for (const sym of syms) CATEGORY_OF.set(sym, node)

// Anything left that ends in `=` is an augmented assignment (`+=`, `@@?=`,
// `^**=`).  The explicit categories are consulted FIRST, because several
// operators end in `=` without being augmented: `:=` assigns, `<=`/`>=`/`==`
// compare, and `^<=`/`_>=` are documented operators in their own right.
function bucketFor(sym) {
  if (sym in SYNONYMS) sym = SYNONYMS[sym]
  return CATEGORY_OF.get(sym) || (sym.endsWith('=') ? 'AugmentedAssignmentOp' : 'Operator')
}

// Split a group's symbols into (node -> symbols), keeping word operators out:
// they stay bare `kw<...>` alternatives so they remain operatorKeyword nodes.
function byBucket(syms) {
  const out = new Map()
  for (const sym of syms) {
    if (isWord(sym)) continue
    const b = bucketFor(sym)
    if (!out.has(b)) out.set(b, [])
    out.get(b).push(sym)
  }
  return out
}

// Emit `name[@name=Node] { ... }` rules for a group and return the pieces to
// reference from the enclosing expression rule.
function bucketRules(prefix, prec, syms, rules) {
  const refs = []
  for (const sym of syms) if (isWord(sym)) refs.push(tok(sym))
  for (const [node, group] of byBucket(syms)) {
    const name = `${prefix}${prec}${node}`
    rules.push(`${name}[@name=${node}] { ${longestFirst(group).map(tok).join(' | ')} }`)
    refs.push(name)
  }
  return refs
}

// One production per row, not per bucket: a smaller LR table.
function rowOperator(prefix, prec, syms, rules) {
  const refs = bucketRules(prefix, prec, syms, rules)
  if (refs.length == 1) return refs[0]
  rules.push(`${prefix}${prec} { ${refs.join(' | ')} }`)
  return `${prefix}${prec}`
}

// The operators that define a plain name on their left: `x = e`, `x := e`, and
// `x -> e`.  `x <- e` assigns to the symbol that `x` evaluates to, and the
// augmented operators update an existing variable, so neither defines `x`.  Their
// row's right operand is `loose`, where a definition may begin (`a = b = c`).
const DEFINING = ['=', ':=', '->']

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
    const p = useP(g.precedence, g.associativity)
    const assignment = g.symbols.includes('=')
    const rhs = TIGHT_ROWS.includes(g.precedence)
      ? `(expr | ${tightName(g.precedence)})`
      : assignment ? 'loose' : 'expr'
    const op = rowOperator('binOp', g.precedence, longestFirst(g.symbols), rules)
    alts.push(`  ${assignment ? 'assignmentTarget' : 'expr'} !${p} ${op} ${rhs}`)
    if (assignment) {
      rules.push(`assignmentTarget { expr !${p} | parameters }`)
      const defining = g.symbols.filter(s => DEFINING.includes(SYNONYMS[s] ?? s))
      const defOp = rowOperator('definitionOp', g.precedence, longestFirst(defining), rules)
      rules.push(`definitionExpr[@name=BinaryExpr] { Definition !${p} ${defOp} loose }`)
    }
  }
  return [...rules, '', `BinaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- PostfixExpr (one faithful alternative per group) ---
function genPostfixExpr() {
  const rules = []
  const alts = []
  for (const g of [...opInfo.postfix].sort((a, b) => a.precedence - b.precedence)) {
    const p = useP(g.precedence)
    alts.push(`  expr !${p} ${rowOperator('postfixOp', g.precedence, longestFirst(g.symbols), rules)}`)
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

  let signRef
  for (const g of prefixGroups) {
    const syms = longestFirst(g.binary
      ? g.symbols.filter(s => !isWord(s))
      : g.symbols)
    if (!syms.length) continue
    const p = useP(g.precedence, g.binary ? null : precAssoc.get(g.precedence) ?? null)
    for (const ref of bucketRules('unaryOp', g.precedence, syms, rules)) {
      alts.push(`  !${p} ${ref} expr`)
      if (syms.includes('-')) signRef = ref
    }
  }

  for (const p of TIGHT_ROWS)
    rules.push(`${tightName(p)}[@name=UnaryExpr] { !p${p} ${signRef} expr }`)

  return [...rules, '', `UnaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- Identifier character classes ---
// Any non-ASCII character may appear in an identifier except M2's "math
// operator" characters (isMathOperator in d/ctype.d), each of which is a token
// of its own: an operator, or else a one-character identifier (`mathSymbol`).
const MATH_RANGES = [
  [0xa0, 0xbf], [0xd7, 0xd7], [0xf7, 0xf7],
  [0x2180, 0x23ff], [0x27c0, 0x27ff], [0x2900, 0x2bff],
]

const esc = c => `\\u{${c.toString(16)}}`

// [lo, hi] minus the ranges in `holes`, as a Lezer character-set body.
function complement(lo, hi, holes) {
  let ranges = '', from = lo
  const inside = holes.filter(([a, b]) => a <= hi && b >= lo)
  for (const [a, b] of [...inside, [hi + 1, hi + 1]].sort((x, y) => x[0] - y[0])) {
    if (a > from) ranges += `${esc(from)}-${esc(a - 1)}`
    from = Math.max(from, b + 1)
  }
  return ranges
}

function genIdentifier() {
  const letters = complement(0x80, 0x10ffff, MATH_RANGES)
  const operatorChars = [...new Set([...opInfo.binary, ...opInfo.postfix, ...opInfo.unary]
    .flatMap(g => g.symbols)
    .filter(s => [...s].length == 1 && s.codePointAt(0) >= 0x80)
    .map(s => s.codePointAt(0)))]
  const math = MATH_RANGES.map(([a, b]) => complement(a, b, operatorChars.map(c => [c, c])))
  return [
    `identifier { $[a-zA-Z${letters}] ($[a-zA-Z0-9'$${letters}])* }`,
    `mathSymbol[@name=Identifier] { $[${math.join('')}] }`,
  ].join('\n\n  ')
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
// DESCENDING.  `def` only settles Definition against Identifier (see `loose` in
// the template).  `trailer` sits above the operators so optional trailing clauses
// (`else`, ...) shift greedily; `pctl` sits below everything so control
// constructs are the loosest, right-extending operands; `loopElse` is lower
// still (see loopExpr in the template).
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
  return `@precedence {\n  def,\n  trailer @right,\n${lines.join(',\n')},\n  pctl @right,\n  loopElse\n}`
}

const generated = template
  .replace('// @inject:precedence', genPrecedenceBlock())
  .replace('// @inject:identifier', genIdentifier())
  .replace('// @inject:operators', [binarySection, postfixSection, unarySection].join('\n\n'))

writeFileSync(join(root, 'src/macaulay2.grammar'), generated)
console.log('Generated src/macaulay2.grammar')

// --- src/operator-data.js -----------------------------------------------------
// The external tokenizer needs to know, at a newline, whether the next token can
// START a statement or only CONTINUE the current one.  That answer is derivable
// from the same operator table the grammar is built from, so we emit it here
// rather than duplicating the operator list by hand in tokens.js.
function genOperatorData(grammarText) {
  const keywords = [...new Set(
    [...grammarText.matchAll(/kw<"([^"]+)">/g)].map(m => m[1]))].sort()
  const binary  = opInfo.binary.flatMap(g => g.symbols)
  const postfix = opInfo.postfix.flatMap(g => g.symbols)
  const unary   = new Set(opInfo.unary.flatMap(g => g.symbols))

  // Every operator spelling, longest first, so the scanner can take the longest
  // match before deciding.  `|-` must beat `|`: the former is prefix deduction
  // (can start a statement), the latter is infix union (cannot).
  const allOps = longestFirst(new Set(
    [...binary, ...postfix, ...unary].filter(s => !isWord(s))))

  // Operators with no prefix form: seeing one after a newline means the previous
  // line was incomplete.  `(*)` is excluded because `(` overwhelmingly opens a
  // new statement and postfix `(*)` alone on a line does not occur.
  const infixOnly = allOps.filter(s => !unary.has(s) && !s.startsWith('('))

  // Word-shaped tokens that continue a construct instead of starting one: the
  // binary keyword operators (`and`, `or`, `xor`) plus the clause keywords of
  // the control constructs.  Used both for adjacency and for statement breaks.
  const clauseKw = ['then', 'else', 'from', 'to', 'when', 'do',
                    'in', 'of', 'list', 'except']
  const wordBinary = binary.filter(isWord)
  const continueWords = [...new Set([...clauseKw, ...wordBinary])].sort()

  // M2 precedence-12 prefix keywords (`return`, `throw`, ...).  They take an
  // optional operand, so adjacency must not steal it.
  const debugKw = [...new Set(opInfo.unary
    .filter(u => !u.binary && u.precedence === CONTROL_PREC)
    .flatMap(g => g.symbols))].sort()

  const arr = a => `[\n  ${a.map(s => JSON.stringify(s)).join(',\n  ')}\n]`
  return `// GENERATED by scripts/gen-grammar.js from src/operator-info.json -- do not edit.
// Operator-table facts the external tokenizer in tokens.js needs at runtime.

// Every non-word operator spelling, longest first (take the longest match first).
export const ALL_OPS = ${arr(allOps)}

// Operators that have no prefix form, so they can only continue an expression.
export const INFIX_ONLY = new Set(${arr(infixOnly)})

// Word tokens that continue a construct rather than starting a new statement.
export const CONTINUE_WORDS = new Set(${arr(continueWords)})

// Prefix keywords taking an optional operand (M2 precedence ${CONTROL_PREC}).
export const DEBUG_KW = new Set(${arr(debugKw)})

// Every word @specialize'd by the grammar, read back out of the generated file
// so the two cannot drift.  A quote keyword can quote any of them (symbol and,
// symbol if, even symbol symbol), and because a specialized word is never an
// Identifier, the quoted-name scanner has to accept them itself.
export const KEYWORDS = new Set(${arr(keywords)})
`
}

writeFileSync(join(root, 'src/operator-data.js'), genOperatorData(generated))
console.log('Generated src/operator-data.js')
