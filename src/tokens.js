import { ExternalTokenizer } from "@lezer/lr"
import {
  BlockComment, TripleSlashString, ShebangComment,
  appSpace, appIndex, sep
} from "./macaulay2.grammar.terms"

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
  // Only emit at start of file or after a newline
  if (input.pos > 0 && input.peek(-1) != 10 /* \n */) return
  while (input.next >= 0 && input.next != 10) input.advance()
  input.acceptToken(ShebangComment)
})

// --- Adjacency / statement-gap scanner ---------------------------------------
// Ported from tree-sitter-macaulay2's external `_space` scanner.  Macaulay2 has
// an implicit "application by adjacency" operator (`f x`, `f(x)`, `f[x]`, ...).
// This tokenizer decides, from the following character and the parser's set of
// shiftable tokens, whether the gap between two tokens is:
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

// Identifier-like words that must *not* be eaten as an application operand
// because they continue a larger construct (then/else/...) or are word-shaped
// binary operators (and/or/xor).  Prefix/locality words (not, symbol, ...) are
// deliberately absent: they remain valid operands of application.
const BLOCKING = new Set([
  "then", "else", "from", "to", "when", "do",
  "in", "of", "list", "and", "or", "xor", "except"
])

// Control/debug keywords (DebugExpr) take an optional operand that extends right
// (`return f x` = return of `f x`).  Because a bare `return` reduces to an
// expression, the parser would otherwise let `appSpace` fire and read `return a`
// as application `(return) a`.  Suppressing adjacency in the gap DIRECTLY after
// one of these keywords makes the following token attach as the operand instead.
// (Keep in sync with operator-info.json's precedence-12 unary keywords.)
const DEBUG_KW = new Set([
  "break", "breakpoint", "catch", "continue", "elapsedTime", "elapsedTiming",
  "finish", "profile", "return", "shield", "step", "TEST", "throw", "time",
  "timing", "trap"
])

// Read the identifier-like word ending just before the current position, looking
// back across any inline whitespace (so it works whether this tokenizer fires at
// the gap itself or again at the next token after @skip consumed the spaces).
function precedingWord(input) {
  let k = -1
  while (input.peek(k) == SP || input.peek(k) == TAB) k--
  let chars = []
  for (; isIdentChar(input.peek(k)) && chars.length < 16; k--)
    chars.push(input.peek(k))
  return String.fromCharCode(...chars.reverse())
}

export const gapTokens = new ExternalTokenizer((input, stack) => {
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
         d == NL || d == CR || d == SEMI || d == SP || d == TAB;
         d = input.peek(m)) m++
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
    if (!isIdentChar(input.peek(i)) && BLOCKING.has(word)) return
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

  // Numeric, list, and string operands.
  if ((isDigit(c) || c == 123 /* { */ || c == 34 /* " */) && canSpace)
    input.acceptToken(appSpace, n)
})
