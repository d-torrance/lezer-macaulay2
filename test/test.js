import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { NodeProp } from "@lezer/common"
import {
  parser as plainParser, simpleDocParser as plainSimpleDocParser, configureNesting
} from "../dist/index.js"
import { fileTests } from "@lezer/generator/test"
import { highlightTree, tagHighlighter, tags as t } from "@lezer/highlight"
import { readFileSync, readdirSync } from "fs"
import { join, dirname } from "path"
import { fileURLToPath } from "url"

const testDir = dirname(fileURLToPath(import.meta.url))

const parser = plainParser.configure({ wrap: configureNesting() })
const simpleDocParser = plainSimpleDocParser.configure({ wrap: configureNesting() })

function caseFiles(dir, parser) {
  for (const file of readdirSync(join(testDir, dir)).filter(f => f.endsWith(".txt"))) {
    describe(file.replace(/\.txt$/, ""), () => {
      for (const { name, run } of fileTests(
        readFileSync(join(testDir, dir, file), "utf8"), file
      ))
        it(name, () => run(parser))
    })
  }
}

describe("macaulay2", () => caseFiles("macaulay2", parser))
describe("simpledoc", () => caseFiles("simpledoc", simpleDocParser))

describe("bracket props", () => {
  for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"], ["<|", "|>"]])
    it(`${open} ${close}`, () => {
      const type = name => parser.nodeSet.types.find(t => t.name == name)
      assert.deepEqual(type(open).prop(NodeProp.closedBy), [close])
      assert.deepEqual(type(close).prop(NodeProp.openedBy), [open])
    })
})

describe("punctuation tags", () => {
  const highlighter = tagHighlighter([
    { tag: t.paren, class: "paren" }, { tag: t.squareBracket, class: "square" },
    { tag: t.brace, class: "brace" }, { tag: t.angleBracket, class: "angle" },
    { tag: t.separator, class: "separator" }
  ])
  const src = "f(a, [b], {c}, <|d|>); g"
  const classes = {}
  highlightTree(parser.parse(src), highlighter, (from, to, cls) => {
    for (let i = from; i < to; i++) classes[src[i]] = cls
  })
  for (const [chars, cls] of [["()", "paren"], ["[]", "square"], ["{}", "brace"],
                              ["<>", "angle"], [",;", "separator"]])
    it(`${chars} ${cls}`, () => { for (const c of chars) assert.equal(classes[c], cls) })
})

// Overlay mounts do not appear in a tree's string form, so look them up by
// position.
describe("mounted languages", () => {
  const innermost = (src, text) => parser.parse(src).resolveInner(src.indexOf(text) + 1, 1)
  const ancestors = node => {
    const names = []
    for (let n = node; n; n = n.parent) names.push(n.name)
    return names
  }

  it("doc holds SimpleDoc", () => {
    const src = "doc ///\n  Key\n    foo\n  Headline\n    bar\n///\n"
    assert.equal(innermost(src, "Key").name, "Keyword")
    assert.equal(innermost(src, "Headline").name, "Keyword")
    assert.deepEqual(ancestors(innermost(src, "foo")),
      ["Identifier", "Program", "Section", "Docstring", "TripleSlashString", "Application", "Program"])
  })

  it("multidoc and document hold SimpleDoc", () => {
    for (const f of ["multidoc", "document"])
      assert.equal(innermost(`${f} ///\nKey\n  foo\n///`, "Key").name, "Keyword")
  })

  it("TEST holds Macaulay2", () => {
    const src = "TEST ///\nassert(1 == 1)\n///\n"
    assert.equal(innermost(src, "assert").name, "BuiltinFunction")
  })

  it("other strings are strings", () => {
    const src = "f ///\nKey\n  foo\n///\n"
    assert.equal(innermost(src, "Key").name, "TripleSlashString")
  })

  it("@...@ holds Macaulay2", () => {
    const src = "doc ///\nText\n  See @TO foo@.\n///\n"
    assert.equal(innermost(src, "foo").name, "Identifier")
    assert.equal(innermost(src, "See").name, "Prose")
  })

  it("leaves the backslash of \\@ out of @...@", () => {
    const src = "doc ///\nText\n  @TO symbol \\@ @\n///\n"
    const tree = parser.parse(src)
    const quote = tree.resolveInner(src.indexOf("symbol") + 1, 1).parent
    assert.equal(quote.name, "QuoteExpr")
    assert.equal(quote.lastChild.name, "QuotedOperator")
  })

  it("an unterminated docstring still mounts", () => {
    assert.equal(innermost("doc ///\nKey\n  foo", "Key").name, "Keyword")
  })

  for (const src of ["doc ///", "doc //////", "TEST ///", "TEST //////"])
    it(`an empty docstring stays a string: ${src}`, () => {
      assert.equal(parser.parse(src).resolveInner(src.length, -1).name, "TripleSlashString")
    })

  it("the exported parser leaves them as strings", () => {
    const src = "TEST ///\nassert(1 == 1)\n///\n"
    assert.equal(plainParser.parse(src).resolveInner(src.indexOf("assert") + 1, 1).name,
      "TripleSlashString")
  })
})

// A CodeMirror language adds props to its own copy of the parser; they must
// reach the code that copy nests.
describe("configureNesting", () => {
  const prop = new NodeProp()
  const marked = plainParser.configure({ props: [prop.add({ ParenExpr: true })] })
  const simpleDoc = plainSimpleDocParser.configure({ wrap: configureNesting({ macaulay2: marked }) })
  const own = marked.configure({ wrap: configureNesting({ macaulay2: marked, simpleDoc }) })
  const parenHasProp = src =>
    own.parse(src).resolveInner(src.indexOf("(x)") + 1, 1).parent.type.prop(prop) === true

  it("reaches TEST blocks", () => assert(parenHasProp("TEST ///\n(x)\n///")))
  it("reaches docstring code", () => assert(parenHasProp("doc ///\nKey\n  (x)\n///")))
  it("reaches @...@", () => assert(parenHasProp("doc ///\nText\n  @TO (x)@\n///")))
})
