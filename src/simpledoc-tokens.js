import { ExternalTokenizer, ContextTracker } from "@lezer/lr"
import {
  dedent, CommentLine,
  sectionsKeyword, codeKeyword, verbatimKeyword, proseKeyword, itemsKeyword, menuKeyword,
  proseTree, itemStart, entryStart, linkMarker, textMarker, codeLine, verbatimLine,
  ItemName, Separator, ItemType, Abbreviation, Key
} from "./simpledoc.grammar.terms"

// SimpleDoc's keyword tables (NodeFunctions and the like in SimpleDoc.m2),
// grouped by how each keyword's body is read rather than by table.
const KEYWORDS = {
  Node: sectionsKeyword, Description: sectionsKeyword,
  Synopsis: sectionsKeyword, Consequences: sectionsKeyword,

  Key: codeKeyword, SeeAlso: codeKeyword, SourceCode: codeKeyword,
  BaseFunction: codeKeyword, Example: codeKeyword, Code: codeKeyword,

  Headline: verbatimKeyword, Heading: verbatimKeyword, Usage: verbatimKeyword,
  Citation: verbatimKeyword, ExampleFiles: verbatimKeyword,
  Pre: verbatimKeyword, CannedExample: verbatimKeyword,

  Text: proseKeyword, Caveat: proseKeyword, Acknowledgement: proseKeyword,
  Contributors: proseKeyword, References: proseKeyword, Item: proseKeyword,

  Inputs: itemsKeyword, Outputs: itemsKeyword,

  Subnodes: menuKeyword, Tree: menuKeyword
}

const OPENERS = new Set([
  sectionsKeyword, codeKeyword, verbatimKeyword, proseKeyword, itemsKeyword, menuKeyword,
  itemStart, entryStart
])

const NEWLINE = 10, SPACE = 32, TAB = 9, CR = 13, DASH = 45, AT = 64

// The characters getIndentLevel in SimpleDoc.m2 steps over.
const isIndent = c => c == SPACE || c == TAB || c == CR

// getIndentLevel's rule: a tab moves to the next multiple of 8 and a carriage
// return back to column 0.
function advanceColumn(col, c) {
  return c == TAB ? 8 * Math.floor((col + 8) / 8) : c == CR ? 0 : col + 1
}

// The offset (<= 0) of the start of the current line, or null if anything but
// indentation precedes the stream position on it.  Peeking before the parsed
// range gives -1, so the start of a mounted docstring counts as a line start.
function lineStartOffset(input) {
  let k = 0
  while (isIndent(input.peek(k - 1))) k--
  const before = input.peek(k - 1)
  return before == NEWLINE || before < 0 ? k : null
}

// The indent of the line holding the stream position, which must be preceded
// only by indentation.
function lineIndent(input) {
  let col = 0
  for (let k = lineStartOffset(input) ?? 0; k < 0; k++) col = advanceColumn(col, input.peek(k))
  return col
}

// The rest of the current line, without its trailing whitespace.
function restOfLine(input) {
  let s = ""
  for (let i = 0, c; (c = input.peek(i)) >= 0 && c != NEWLINE; i++) s += String.fromCharCode(c)
  return s.replace(/[ \t\r]+$/, "")
}

// The indent of the next line that SimpleDoc would see, starting from the
// newline (or end of input) at offset i: blank lines and comment lines, which
// SimpleDoc deletes, are passed over.  The end of the input counts as -1, which
// closes every open section.
function nextIndent(input, i) {
  for (;;) {
    if (input.peek(i) < 0) return -1
    i++
    let col = 0, c
    while (isIndent(c = input.peek(i))) { col = advanceColumn(col, c); i++ }
    if (c == DASH && input.peek(i + 1) == DASH) {
      while ((c = input.peek(i)) >= 0 && c != NEWLINE) i++
    } else if (c >= 0 && c != NEWLINE) {
      return col
    }
  }
}

class Frame {
  constructor(parent, indent) {
    this.parent = parent
    this.indent = indent
    this.hash = parent ? (parent.hash * 31 + indent + 1) | 0 : 0
  }
}

// The stack of indents of the open sections, items, and menu entries.  The
// top level has indent -1, so any line may start a section there.
export const indentation = new ContextTracker({
  start: new Frame(null, -1),
  shift(context, term, stack, input) {
    if (OPENERS.has(term)) return new Frame(context, lineIndent(input))
    if (term == dedent) return context.parent || context
    return context
  },
  hash: context => context.hash
})

// SimpleDoc ends a body at the first line indented no deeper than the line
// that opened it (splitByIndent).  Checking at the end of the body's last line,
// rather than at the start of the next one, keeps trailing blank and comment
// lines out of the section.
export const lineEnd = new ExternalTokenizer((input, stack) => {
  if (!stack.canShift(dedent)) return
  let i = 0
  while (isIndent(input.peek(i))) i++
  const c = input.peek(i)
  if (c != NEWLINE && c >= 0) return
  if (nextIndent(input, i) <= stack.context.indent) input.acceptToken(dedent)
}, { contextual: true })

// What a line is depends on the grammar state: a keyword where sections are
// expected, an item head, a menu entry, or a line of a code or verbatim body.
// So every token is guarded by canShift.
export const lineStart = new ExternalTokenizer((input, stack) => {
  if (lineStartOffset(input) == null) return
  const line = restOfLine(input)
  if (!line) return
  if (line.startsWith("--")) {
    input.acceptToken(CommentLine, line.length)
    return
  }
  const keyword = KEYWORDS[line]
  if (keyword != null && stack.canShift(keyword)) {
    input.acceptToken(keyword, line.length)
  } else if (line == "Tree" && stack.canShift(proseTree)) {
    input.acceptToken(proseTree, line.length)
  } else if (stack.canShift(itemStart)) {
    input.acceptToken(itemStart)
  } else if (stack.canShift(entryStart)) {
    input.acceptToken(entryStart)
  } else if (stack.canShift(textMarker) && line.startsWith(":")) {
    input.acceptToken(textMarker, 1)
  } else if (stack.canShift(textMarker) && line.startsWith("- ")) {
    input.acceptToken(textMarker, 2)
  } else if (stack.canShift(linkMarker) && (line.startsWith("* ") || line.startsWith("> "))) {
    input.acceptToken(linkMarker, 2)
  } else if (stack.canShift(codeLine)) {
    input.acceptToken(codeLine, line.length)
  } else if (stack.canShift(verbatimLine)) {
    input.acceptToken(verbatimLine, line.length)
  }
}, { contextual: true })

// The pieces of an item head, and a menu entry's documentation key.  An item
// head is split at its first `:` or `=>`, and its type at its first `--`, as
// `items` in SimpleDoc.m2 does.
export const midLine = new ExternalTokenizer((input, stack) => {
  if (isIndent(input.next)) return
  const line = restOfLine(input)
  if (!line) return
  // A head is one line, so a line after a bare `n:` is already the description.
  const onHeadLine = lineStartOffset(input) == null
  let m
  if (stack.canShift(Separator) && (m = /^(:|=>)/.exec(line))) {
    input.acceptToken(Separator, m[0].length)
  } else if (stack.canShift(ItemName) && (m = /[ \t]*(:|=>)/.exec(line)) && m.index > 0) {
    input.acceptToken(ItemName, m.index)
  } else if (onHeadLine && stack.canShift(ItemType) && !line.startsWith("--")) {
    const dashes = line.indexOf("--")
    input.acceptToken(ItemType, (dashes < 0 ? line : line.slice(0, dashes)).trimEnd().length)
  } else if (onHeadLine && stack.canShift(Abbreviation) && line.startsWith("--")) {
    input.acceptToken(Abbreviation, line.length)
  } else if (stack.canShift(Key) && line.charCodeAt(0) != AT) {
    input.acceptToken(Key, line.length)
  }
}, { contextual: true })
