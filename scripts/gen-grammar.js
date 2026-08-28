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

// --- Operator node buckets ---
// Operators are grouped into a handful of named nodes so `styleTags` can reach
// them, the way @lezer/python and @lezer/javascript do (ArithOp, CompareOp,
// LogicOp, BitOp, UpdateOp, ...).  Without a node there is nothing to tag, and a
// theme such as one-dark -- which colours `t.operator` -- leaves every symbolic
// operator uncoloured while `and`/`or` (specialized keywords) get a colour.
//
// Buckets are keyed by M2 precedence level.  Where a level has no analogue in
// those languages (the range `..`, coercion `:`, output `<<`, the postfix
// operators) it gets the generic `Operator` node, still tagged `t.operator`, so
// everything is coloured consistently.  Every specific operator tag is a CHILD
// of `t.operator` in @lezer/highlight, so a theme that styles only `t.operator`
// covers the lot.
//
// Word-shaped operators (`and`, `or`, `xor`, `not`) are deliberately NOT wrapped:
// they are already specialized keyword nodes tagged `t.operatorKeyword`, which is
// exactly how @lezer/python handles `and`/`or`/`not`.
const BUCKET = {
  70: 'DerefOp',                                   // element access, subscripts
  66: 'ArithOp',  59: 'ArithOp',  58: 'ArithOp',   // composition, direct sum, *
  57: 'ArithOp',  54: 'ArithOp',  52: 'ArithOp',   // quotient, tensor, cdot
  50: 'ArithOp',  44: 'ArithOp',                   // additive, exterior power
  48: 'Operator',                                  // range
  46: 'BitOp',    42: 'BitOp',    38: 'BitOp',     // intersection, union, concat
  39: 'Operator',                                  // coercion
  35: 'CompareOp',
  31: 'LogicOp',  29: 'LogicOp',  27: 'LogicOp',   // and, xor, or
  25: 'LogicOp',  23: 'LogicOp',  21: 'LogicOp',   // implications
  19: 'LogicOp',                                   // entailment
  18: 'Operator',                                  // output <<
  13: 'AssignOp',                                  // refined per symbol below
  // prefix-only levels
  61: 'DerefOp',  36: 'CompareOp', 34: 'LogicOp',
  28: 'LogicOp',  26: 'LogicOp',  22: 'LogicOp',  20: 'LogicOp',
  // postfix levels
  72: 'Operator', 68: 'Operator', 64: 'Operator',
}

// M2 puts every assignment in one precedence level; python and javascript split
// plain definition from augmented update, and javascript names the arrow.
const ARROWS = new Set(['->', '=>'])
// Spelled out rather than inferred from a trailing `=`: `:=` ends in `=` but
// defines a symbol, it does not update one, and `>>` sits in the assignment
// level while actually attaching options to a function.
const DEFINITIONS = new Set(['=', ':=', '<-'])
function bucketFor(prec, sym) {
  if (prec === 13) {
    if (ARROWS.has(sym)) return 'Arrow'
    if (DEFINITIONS.has(sym)) return 'AssignOp'
    if (sym.endsWith('=')) return 'UpdateOp'
    return 'Operator'
  }
  return BUCKET[prec] || 'Operator'
}

// Split a group's symbols into (bucket -> symbols), keeping word operators out:
// they stay bare `kw<...>` alternatives so they remain operatorKeyword nodes.
function byBucket(prec, syms) {
  const out = new Map()
  for (const sym of syms) {
    if (isWord(sym)) continue
    const b = bucketFor(prec, sym)
    if (!out.has(b)) out.set(b, [])
    out.get(b).push(sym)
  }
  return out
}

// Emit `name[@name=Bucket] { ... }` rules for a group and return the pieces to
// reference from the enclosing expression rule.
function bucketRules(prefix, prec, syms, rules) {
  const refs = []
  for (const sym of syms) if (isWord(sym)) refs.push(tok(sym))
  for (const [bucket, group] of byBucket(prec, syms)) {
    const name = `${prefix}${prec}${bucket}`
    rules.push(`${name}[@name=${bucket}] { ${longestFirst(group).map(tok).join(' | ')} }`)
    refs.push(name)
  }
  return refs
}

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
    for (const ref of bucketRules('binOp', g.precedence, longestFirst(g.symbols), rules))
      alts.push(`  expr !${p} ${ref} expr`)
  }
  return [...rules, '', `BinaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- PostfixExpr (one faithful alternative per group) ---
function genPostfixExpr() {
  const rules = []
  const alts = []
  for (const g of [...opInfo.postfix].sort((a, b) => a.precedence - b.precedence)) {
    const p = useP(g.precedence)
    for (const ref of bucketRules('postfixOp', g.precedence, longestFirst(g.symbols), rules))
      alts.push(`  expr !${p} ${ref}`)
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
    for (const ref of bucketRules('unaryOp', g.precedence, syms, rules))
      alts.push(`  !${p} ${ref} expr`)
  }

  return [...rules, '', `UnaryExpr {\n${alts.join(' |\n')}\n}`].join('\n')
}

// --- Identifier character classes ---
// M2 identifiers may contain any non-ASCII character, but a character that
// STARTS a unicode operator must be excluded or the lexer swallows it: with
// `\u{b7}` in the continuation class, `a·b` is one identifier instead of the
// binary `·` that M2 parses (verified against M2 1.26).  Build the complement of
// the unicode operator starts over [0x80, 0xFFFF] so the exclusion follows
// operator-info.json rather than being hard-coded.
function genIdentifier() {
  const starts = [...new Set(opInfo.binary.flatMap(g => g.symbols)
    .concat(opInfo.postfix.flatMap(g => g.symbols))
    .concat(opInfo.unary.flatMap(g => g.symbols))
    .map(s => s.codePointAt(0))
    .filter(c => c >= 0x80))].sort((a, b) => a - b)

  const esc = c => `\\u{${c.toString(16)}}`
  let ranges = '', from = 0x80
  for (const c of [...starts, 0x10000]) {
    if (c > from) ranges += `${esc(from)}-${esc(c - 1)}`
    from = c + 1
  }
  return `Identifier { $[a-zA-Z${ranges}] ($[a-zA-Z0-9'$${ranges}])* }`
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
