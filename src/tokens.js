import { ExternalTokenizer } from "@lezer/lr"
import {
  BlockComment, TripleSlashString, ShebangComment,
  appSpace, appIndex, sep, QuotedOperator, RangeInteger,
  Boolean, Nothing, BuiltinConstant, BuiltinType, BuiltinFunction
} from "./macaulay2.grammar.terms"
import { ALL_OPS, INFIX_ONLY, CONTINUE_WORDS, DEBUG_KW, KEYWORDS } from "./operator-data.js"
import { CONSTANTS, DATATYPES, FUNCTIONS } from "./builtins.js"

// Runs before the grammar's @specialize, so keywords must be skipped here.
export function builtinName(word) {
  if (KEYWORDS.has(word)) return -1
  // The only values of class Boolean and Nothing, tagged as literals.
  if (word == "true" || word == "false") return Boolean
  if (word == "null") return Nothing
  if (CONSTANTS.has(word)) return BuiltinConstant
  if (DATATYPES.has(word)) return BuiltinType
  if (FUNCTIONS.has(word)) return BuiltinFunction
  return -1
}

export const blockCommentTokens = new ExternalTokenizer(input => {
  if (input.next != 45 /* - */ || input.peek(1) != 42 /* * */) return
  input.advance(2)
  for (;;) {
    if (input.next < 0) break
    if (input.next == 42 && input.peek(1) == 45) { input.advance(2); break }
    input.advance()
  }
  input.acceptToken(BlockComment)
})

export const tripleSlashTokens = new ExternalTokenizer(input => {
  if (input.next != 47 || input.peek(1) != 47 || input.peek(2) != 47) return
  input.advance(3)
  for (;;) {
    if (input.next < 0) break
    if (input.next == 47 && input.peek(1) == 47 &&
        input.peek(2) == 47 && input.peek(3) == 47) {
      input.advance(2); continue
    }
    if (input.next == 47 && input.peek(1) == 47 && input.peek(2) == 47) {
      input.advance(3); break
    }
    input.advance()
  }
  input.acceptToken(TripleSlashString)
})

export const shebangTokens = new ExternalTokenizer(input => {
  if (input.next != 35 /* # */ || input.peek(1) != 33 /* ! */) return
  // Only at the very start of the file, as in M2.
  if (input.pos > 0) return
  while (input.next >= 0 && input.next != 10) input.advance()
  input.acceptToken(ShebangComment)
})

// `1..22` must lex as `1 .. 22`, but the Float rule matches the longest run and
// takes `1.`, leaving `.22`.  Lezer token rules have no negative lookahead, so
// handle just that case here: a decimal digit run immediately followed by `..`
// is an Integer, and the `..` that follows is the range operator.  The term is
// separate from the `Integer` token rule (Lezer forbids redefining it) but
// carries @name=Integer, so the two are indistinguishable in the tree.  Everything
// else -- `1.`, `1.5`, `1p100`, `0xff` -- is left to the declarative rules.
export const rangeIntTokens = new ExternalTokenizer((input, stack) => {
  if (!stack.canShift(RangeInteger)) return
  let i = 0
  while (isDigit(input.peek(i))) i++
  if (!i) return
  // Radix-prefixed literals never reach a `.` here (`0x1F..3` already lexes
  // correctly), so only a plain decimal run needs splitting.
  if (input.peek(0) == 48 /* 0 */ && i == 1) {
    const d = input.peek(1)
    if (d == 98 || d == 66 || d == 111 || d == 79 || d == 120 || d == 88) return
  }
  if (input.peek(i) == 46 /* . */ && input.peek(i + 1) == 46)
    input.acceptToken(RangeInteger, i)
})

// The longest operator from the table matching at offset `k`, or null.  ALL_OPS
// is ordered longest-first, so the first hit is the longest.
function matchOperator(input, k) {
  for (const op of ALL_OPS) {
    let i = 0
    while (i < op.length && input.peek(k + i) == op.charCodeAt(i)) i++
    if (i == op.length) return op
  }
  return null
}

// The name quoted by `symbol`/`global`/`local`/`threadLocal`/`threadVariable`
// when it is an OPERATOR rather than an identifier -- `symbol ==`, `symbol _`,
// `global <<`.  This token is only shiftable directly after a quote keyword, so
// no further context is needed; matching longest-first keeps `symbol ==>` from
// being read as `symbol ==`.
export const quotedOpTokens = new ExternalTokenizer((input, stack) => {
  if (!stack.canShift(QuotedOperator)) return
  // `symbol ;`.  Not in ALL_OPS, which would make a newline before `;` continue.
  if (input.next == SEMI) return input.acceptToken(QuotedOperator, 1)
  const op = matchOperator(input, 0)
  if (op) return input.acceptToken(QuotedOperator, op.length)
  // Word-shaped operators and the other keywords are quotable too (`symbol and`,
  // `symbol not`, `symbol symbol`).  They are @specialize'd, so they never reach
  // the Identifier branch of QuoteExpr and have to be accepted here.  An ordinary
  // word is left alone, so `symbol x` still yields an Identifier.
  let i = 0, word = ""
  while (isIdentChar(input.peek(i)) && word.length < 20) {
    word += String.fromCharCode(input.peek(i)); i++
  }
  if (word && !isIdentChar(input.peek(i)) && KEYWORDS.has(word))
    input.acceptToken(QuotedOperator, i)
})

// --- SPACE scanner ------------------------------------------------------------
// Ported from tree-sitter-macaulay2's external `_space` scanner, and named after
// SPACE, the M2 method key under which methods for adjacent objects are
// installed: Macaulay2 has an implicit "application by adjacency" operator
// (`f x`, `f(x)`, `f[x]`, ...), so the space between two tokens carries meaning.
// This tokenizer decides, from the following character and the parser's set of
// shiftable tokens, whether the space between two tokens is:
//   * a statement separator (`sep`) — a newline or `;` where a statement ends,
//   * indexing adjacency (`appIndex`) — before `[` or `<|`,
//   * ordinary application adjacency (`appSpace`), or
//   * nothing (a line continuation / operator gap, handled by @skip).
const SP = 32, TAB = 9, NL = 10, CR = 13, SEMI = 59

function isAlpha(c) { return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) }
function isDigit(c) { return c >= 48 && c <= 57 }
function isIdentChar(c) {
  return isAlpha(c) || isDigit(c) || c == 39 /* ' */ || c == 36 /* $ */
}

// `CONTINUE_WORDS`, `DEBUG_KW`, `ALL_OPS` and `INFIX_ONLY` are derived from
// operator-info.json by scripts/gen-grammar.js.  `CONTINUE_WORDS` holds the
// identifier-like words that must *not* be eaten as an application operand
// because they continue a larger construct (then/else/...) or are word-shaped
// binary operators (and/or/xor); prefix/locality words (not, symbol, ...) are
// deliberately absent, so they remain valid operands of application.
//
// `DEBUG_KW` holds the control/debug keywords (DebugExpr), which take an optional
// operand that extends right (`return f x` = return of `f x`).  Because a bare
// `return` reduces to an expression, the parser would otherwise let `appSpace`
// fire and read `return a` as application `(return) a`.  Suppressing adjacency in
// the gap DIRECTLY after one of these keywords attaches the operand instead.

// Skip whitespace, newlines, `;` and comments starting at offset `k`, returning
// the offset of the next significant character (or -1 at EOF / past the budget).
// Used only for LOOKAHEAD: the `sep` token itself never covers a comment, so
// comments still surface as their own nodes.
const LOOKAHEAD_BUDGET = 4096
function skipTrivia(input, k) {
  const limit = k + LOOKAHEAD_BUDGET
  while (k < limit) {
    const d = input.peek(k)
    if (d < 0) return -1
    if (d == SP || d == TAB || d == NL || d == CR || d == SEMI) { k++; continue }
    if (d == 45 /* - */ && input.peek(k + 1) == 45) {           // -- line comment
      k += 2
      while (k < limit && input.peek(k) >= 0 && input.peek(k) != NL) k++
      continue
    }
    if (d == 45 /* - */ && input.peek(k + 1) == 42 /* * */) {   // -* block *-
      k += 2
      while (k < limit) {
        const e = input.peek(k)
        if (e < 0) return -1
        if (e == 42 && input.peek(k + 1) == 45) { k += 2; break }
        k++
      }
      continue
    }
    return k
  }
  return -1
}

// Does the text at offset `k` CONTINUE the statement that just ended, rather than
// start a new one?  Two cases, both read off M2's operator table:
//
//   * a clause/binary keyword (`else`, `then`, `and`, ...) — CONTINUE_WORDS, and
//   * an operator with no prefix form (`|`, `==`, `=>`, `..`) — INFIX_ONLY.
//
// M2 does not end a statement at a newline when the next line cannot begin one,
// so `if p then (a)\nelse (b)` and `x\n| y` are single expressions.  Operators
// that are both prefix and infix (`-`, `*`, `<<`, `|-`) are absent from
// INFIX_ONLY and so DO start a new statement, matching M2.
function continuesStatement(input, k) {
  if (k < 0) return false
  const c = input.peek(k)

  if (isAlpha(c)) {
    let i = k, word = ""
    while (isIdentChar(input.peek(i)) && word.length < 15) {
      word += String.fromCharCode(input.peek(i)); i++
    }
    return !isIdentChar(input.peek(i)) && CONTINUE_WORDS.has(word)
  }

  // `///` opens a raw string, not a `//` quotient; `.5` is a float, not element
  // access.  Both would otherwise match an INFIX_ONLY operator.
  if (c == 47 /* / */ && input.peek(k + 1) == 47 && input.peek(k + 2) == 47) return false
  if (c == 46 /* . */ && isDigit(input.peek(k + 1))) return false

  // Longest match over the whole operator table, THEN ask whether that operator
  // has a prefix form.  Matching longest-first is what keeps prefix `|-` from
  // being read as infix `|`.
  const op = matchOperator(input, k)
  return op ? INFIX_ONLY.has(op) : false
}

// Read the identifier-like word ending just before the current position, looking
// back across inline whitespace and block comments (so it works whether this
// tokenizer fires at the gap itself or again at the next token after @skip
// consumed them).
function precedingWord(input) {
  let k = -1
  for (;;) {
    while (input.peek(k) == SP || input.peek(k) == TAB) k--
    if (input.peek(k) != 45 /* - */ || input.peek(k - 1) != 42 /* * */) break
    // Back to the `-*` that opened this comment (comments don't nest).
    let j = k - 3
    const limit = k - LOOKAHEAD_BUDGET
    while (j > limit && input.peek(j) >= 0 &&
           !(input.peek(j) == 45 && input.peek(j + 1) == 42)) j--
    if (j <= limit || input.peek(j) < 0) break
    k = j - 1
  }
  let chars = []
  for (; isIdentChar(input.peek(k)) && chars.length < 16; k--)
    chars.push(input.peek(k))
  return String.fromCharCode(...chars.reverse())
}

export const spaceTokens = new ExternalTokenizer((input, stack) => {
  // Skip inline whitespace only; newlines are significant here.
  let n = 0
  while (input.peek(n) == SP || input.peek(n) == TAB) n++
  let c = input.peek(n)

  // Statement separator: newline or `;`, but only where one can be shifted.
  // Otherwise (e.g. a newline after a binary operator) leave it for @skip,
  // which treats it as a line continuation.
  if (c == NL || c == CR || c == SEMI) {
    if (!stack.canShift(sep)) return
    let m = n
    for (let d = input.peek(m);
         d == NL || d == CR || d == SP || d == TAB;
         d = input.peek(m)) m++
    // A newline before `else`, `and`, `|`, `=>`, ... is a line continuation, not
    // a statement boundary.  Leave it to @skip so the expression keeps going.
    if (continuesStatement(input, skipTrivia(input, m))) return
    input.acceptToken(sep, m)
    return
  }

  if (c < 0) return // EOF

  let canSpace = stack.canShift(appSpace)
  let canIndex = stack.canShift(appIndex)
  if (!canSpace && !canIndex) return

  // Don't let adjacency steal a debug keyword's optional operand.
  if (DEBUG_KW.has(precedingWord(input))) return

  // `<|` starts the lower-precedence indexing-style adjacency form.
  if (c == 60 /* < */) {
    if (input.peek(n + 1) == 124 /* | */) {
      if (canIndex) return input.acceptToken(appIndex, n)
      if (canSpace) return input.acceptToken(appSpace, n)
    }
    return
  }

  // `///` begins a raw string; adjacency before it is implicit application.
  if (c == 47 /* / */) {
    if (input.peek(n + 1) == 47 && input.peek(n + 2) == 47 && canSpace)
      return input.acceptToken(appSpace, n)
    return
  }

  // Identifier-like word: application unless it is a blocking continuation word.
  if (isAlpha(c)) {
    let i = n, word = ""
    while (isIdentChar(input.peek(i)) && word.length < 15) {
      word += String.fromCharCode(input.peek(i)); i++
    }
    if (!isIdentChar(input.peek(i)) && CONTINUE_WORDS.has(word)) return
    if (canSpace) return input.acceptToken(appSpace, n)
    return
  }

  // `[` is the bracket analogue of `<|`.
  if (c == 91 /* [ */) {
    if (canIndex) return input.acceptToken(appIndex, n)
    if (canSpace) return input.acceptToken(appSpace, n)
    return
  }

  // `(` is application, except `(*)` which is a postfix operator token.
  if (c == 40 /* ( */) {
    if (input.peek(n + 1) == 42 /* * */ && input.peek(n + 2) == 41 /* ) */) return
    if (canSpace) return input.acceptToken(appSpace, n)
    return
  }

  // A non-ASCII identifier is an ordinary operand: M2 identifiers may start with
  // any character above the ASCII range, and packages define methods with names
  // like `⋃`, so `linearSpan ⋃ L` is application, not a syntax error.  The
  // unicode characters that ARE operators (`·`, `⊠`, `⧢`) match the operator
  // table and are excluded.
  if (c >= 128 && !matchOperator(input, n)) {
    if (canSpace) return input.acceptToken(appSpace, n)
    return
  }

  // Numeric (including `.5`), list, and string operands.
  if ((isDigit(c) || c == 123 /* { */ || c == 34 /* " */ ||
       (c == 46 /* . */ && isDigit(input.peek(n + 1)))) && canSpace)
    input.acceptToken(appSpace, n)
})
