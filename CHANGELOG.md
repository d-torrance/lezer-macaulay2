## 0.3.1 (2026-12-04)

### Bug fixes

An empty `doc` or `TEST` docstring, such as `doc ///` at the end of input or `TEST //////`, no longer makes the parser throw when nesting is configured. It stays a plain `TripleSlashString`.

## 0.3.0 (2026-12-04)

### Breaking changes

`true` and `false` are now `Boolean` nodes, tagged `t.bool`, and `null` is a `Nothing` node, tagged `t.null`, rather than `BuiltinConstant`.

A name that an assignment or a function defines is now a `Definition` node, tagged `t.definition(t.variableName)`, rather than `Identifier`. This covers the target of `x = e` or `x := e`, the parameters in `x -> e` and `(x, y) -> e`, and the names in `(a, b) = e`. Targets such as `x_i` and `f(ZZ)` define no name, and neither do `<-` and the augmented assignment operators, so those are unchanged.

### Bug fixes

An unterminated string now runs to the end of input, like an unterminated block comment, rather than becoming a syntax error with the rest of the input parsed as code.

## 0.2.0 (2026-12-04)

### Breaking changes

Names that Macaulay2 itself defines are now `BuiltinConstant`, `BuiltinType`, or `BuiltinFunction` nodes rather than `Identifier`, so that they can be highlighted. The word lists come from Macaulay2's `Style` package.

`SPACE` now parses as a binary operator, as in `X SPACE Y := f`, rather than as an identifier.

Core's unicode operator synonyms (`⊗ ⊕ ≤ ≥ ≠ → ⇒ ← ≪ ≫ ∧ ∨ ⊢`) now parse exactly like the operators they stand for, rather than as identifiers.

Each character in Macaulay2's math-operator ranges is now a token of its own that ends an adjacent identifier, so `x∈S` is `x (∈ S)` and `x²y` is `x (² y)`.

### Bug fixes

A signed operand under `^`, `_`, `*`, or `/` now binds at that operator's level, so `x^-a*b` parses as `(x^(-a))*b` and `a/-b*c` as `(a/(-b))*c`.

In `if p then new T from d else e`, and likewise with `for` and `while` loops, the `else` now goes to the enclosing `if` or `try`.

Identifiers may now contain characters outside the Basic Multilingual Plane, such as `𝔞`.

`x.5` now parses as the application `x (.5)` rather than as a syntax error.

`symbol ;` is now accepted.

`#!` is now a comment only at the very start of the file.

A block comment between `return` (or another control keyword) and its operand no longer turns the operand into an application.

### New features

Strings passed to `doc`, `multidoc`, and `document` can now be parsed as SimpleDoc, and the bodies of `TEST` blocks as Macaulay2. The package exports a SimpleDoc parser, `simpleDocParser`, with its highlighting props, `simpleDocHighlight`, and a `configureNesting` function that returns a parse wrapper to configure both parsers with. The SimpleDoc parser covers sections, items, menus (including prose sections led by `Tree`), TeX formatting, and the Macaulay2 code in `Example` and `Code` blocks and `@...@`.

Brackets now carry `openedBy`/`closedBy` props, including `<|` and `|>`, for bracket matching.

Brackets, commas, and semicolons now appear in the tree and are highlighted.

## 0.1.0 (2026-08-28)

### New Features

Initial release.
