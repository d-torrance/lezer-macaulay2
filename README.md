# lezer-macaulay2

A [Lezer](https://lezer.codemirror.net/) parser for the
[Macaulay2](https://macaulay2.com/) language. Lezer is the incremental,
error-tolerant parser system used by [CodeMirror 6](https://codemirror.net/),
so this package can drive Macaulay2 syntax highlighting and structural editing
in a browser.

## Installation

```sh
npm install lezer-macaulay2
```

## Usage

```js
import { parser } from "lezer-macaulay2"

const tree = parser.parse("for i from 1 to 10 do print i")
console.log(tree.toString())
```

The exported `parser` is configured with highlighting tags. To use it in a
CodeMirror 6 language, and to also parse docstrings and `TEST` blocks, define
the language first and then nest the language's own parser with the parse
wrapper that `configureNesting()` returns:

```js
import { LRLanguage, LanguageSupport } from "@codemirror/language"
import { parser, simpleDocParser, configureNesting } from "lezer-macaulay2"

const unnested = LRLanguage.define({
  parser,
  languageData: { commentTokens: { line: "--", block: { open: "-*", close: "*-" } } }
})
const simpleDoc = simpleDocParser.configure({
  wrap: configureNesting({ macaulay2: unnested.parser })
})

export const macaulay2Support = new LanguageSupport(unnested.configure({
  wrap: configureNesting({ macaulay2: unnested.parser, simpleDoc })
}))
```

`configureNesting`'s `macaulay2` option is the parser to nest for Macaulay2
code, and its `simpleDoc` option the parser to nest for docstrings. Passing the
language's parser, `unnested.parser`, is what makes the language's data (what
toggling comments, bracket closing, and autocompletion look up, such as
`commentTokens`) and any props you add (such as indentation or folding rules)
apply in `TEST` bodies and in the code inside docstrings too. With
`configureNesting()` alone, it nests this package's parsers, which have
neither.

`macaulay2Highlight` (the `styleTags` props) is also exported if you want to
configure the parser yourself, and `simpleDocParser` and `simpleDocHighlight`
are their SimpleDoc counterparts, for parsing a docstring on its own.

## What it parses

The whole Macaulay2 language: numbers, strings, comments, function
application, the full operator table with Macaulay2's own precedences, control
constructs (`if`, `for`, `while`, `try`, `new`, `return`, …), lists, sequences,
and `symbol` quoting. The
[Macaulay2 language grammar](https://github.com/Macaulay2/M2/wiki/Macaulay2-language-grammar)
on the Macaulay2 wiki describes the syntax in full.
Two kinds of string are parsed as code: the body of `TEST ///…///` as
Macaulay2, and docstrings (`doc ///…///`) as
[SimpleDoc](https://github.com/Macaulay2/M2/wiki/SimpleDoc-language-grammar),
along with the Macaulay2 inside them.

Builtin names and operators get their own highlighting tags, so themes can
color them.

The parser is built for highlighting and editing, not for checking code, so it
accepts some clause combinations that Macaulay2 rejects, such as `if a do b` or
`for i` on its own.

## Development

To work on the parser itself, clone this repository and run `npm install`.
The usual workflow is then:

```sh
npm run update         # refresh the builtins and operator table (needs M2)
npm run build          # generate the grammar and bundle to dist/
npm test               # run the tests in test/
npm run check:corpus   # parse every package in a Macaulay2 checkout
npm run check:mem      # check that the grammar builds under a memory cap
```

## License

[MIT](LICENSE)
