import { parseMixed } from "@lezer/common"
import { parser as rawParser } from "./macaulay2.grammar"
import { parser as rawSimpleDocParser } from "./simpledoc.grammar"
import { macaulay2Highlight, simpleDocHighlight } from "./highlight.js"

const DOC_FUNCTIONS = new Set(["doc", "multidoc", "document"])

// The text between a `///` string's delimiters.  An unterminated string runs to
// the end of the input and has no closing delimiter.
function stringContents(node, input) {
  const to = node.to - node.from >= 6 && input.read(node.to - 3, node.to) == "///"
    ? node.to - 3 : node.to
  return [{ from: node.from + 3, to }].filter(r => r.from < r.to)
}

// `doc ///...///` holds a SimpleDoc docstring and `TEST ///...///` holds
// Macaulay2 code; any other `///` string is just a string.
function nestInMacaulay2(node, input, macaulay2, simpleDoc) {
  if (node.name != "TripleSlashString") return null
  const prev = node.node.prevSibling
  if (!prev) return null
  const isDoc = prev.name == "BuiltinFunction" &&
    DOC_FUNCTIONS.has(input.read(prev.from, prev.to))
  if (!isDoc && prev.name != "TEST") return null
  const overlay = stringContents(node, input)
  return overlay.length
    ? { parser: isDoc ? simpleDoc : macaulay2, overlay, bracketed: true } : null
}

// The Macaulay2 inside `@...@`.  SimpleDoc turns each `\@` into `@` before
// evaluating it, so the backslashes are left out of the ranges.
function inlineCodeContents(node, input) {
  const ranges = []
  const text = input.read(node.from + 1, node.to - 1)
  let from = node.from + 1
  for (let i = text.indexOf("\\@"); i >= 0; i = text.indexOf("\\@", i + 2)) {
    ranges.push({ from, to: node.from + 1 + i })
    from = node.from + 2 + i
  }
  ranges.push({ from, to: node.to - 1 })
  return ranges.filter(r => r.from < r.to)
}

// The parts of a docstring that SimpleDoc evaluates, or that installPackage
// runs, are Macaulay2.
function nestInSimpleDoc(node, input, macaulay2) {
  switch (node.name) {
    case "Code": case "ItemType": case "Key":
      return { parser: macaulay2 }
    case "InlineCode": {
      const overlay = inlineCodeContents(node, input)
      return overlay.length ? { parser: macaulay2, overlay, bracketed: true } : null
    }
  }
  return null
}

export const parser = rawParser.configure({ props: [macaulay2Highlight] })

export const simpleDocParser = rawSimpleDocParser.configure({ props: [simpleDocHighlight] })

// The default docstring parser, which parses the Macaulay2 in a docstring.
const nestedSimpleDocParser = simpleDocParser.configure({
  wrap: parseMixed((node, input) => nestInSimpleDoc(node, input, parser))
})

export function configureNesting({ macaulay2 = parser, simpleDoc = nestedSimpleDocParser } = {}) {
  return parseMixed((node, input) =>
    nestInMacaulay2(node, input, macaulay2, simpleDoc) ?? nestInSimpleDoc(node, input, macaulay2))
}

export { macaulay2Highlight, simpleDocHighlight }
