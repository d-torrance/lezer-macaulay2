import { styleTags, tags as t } from "@lezer/highlight"

export const macaulay2Highlight = styleTags({
  Integer: t.integer,
  Float: t.float,
  String: t.string,
  TripleSlashString: t.string,
  LineComment: t.lineComment,
  BlockComment: t.blockComment,
  ShebangComment: t.lineComment,
  Identifier: t.variableName,
  BuiltinConstant: t.constant(t.variableName),
  BuiltinType: t.typeName,
  BuiltinFunction: t.standard(t.variableName),
  // Operator nodes, named after Macaulay2's own operator groups (see the
  // "operators" documentation node).  Every tag here is a child of t.operator,
  // so a theme that styles only t.operator (one-dark does) colours all of them.
  ArithmeticOp: t.arithmeticOperator,
  ComparisonOp: t.compareOperator,
  EqualityOp: t.compareOperator,
  AssignmentOp: t.definitionOperator,
  AugmentedAssignmentOp: t.updateOperator,
  AccessOp: t.derefOperator,
  FunctionOp: t.function(t.punctuation),
  FunctorOp: t.operator,
  Operator: t.operator,
  QuotedOperator: t.operator,
  "if then else when list do": t.controlKeyword,
  "for while in from to": t.controlKeyword,
  "return break continue": t.controlKeyword,
  "try catch throw trap except shield": t.controlKeyword,
  "global local symbol threadVariable threadLocal": t.modifier,
  "time timing elapsedTime elapsedTiming profile TEST breakpoint step finish": t.keyword,
  "and or xor not SPACE": t.operatorKeyword,
  "new of": t.keyword,
})

export const simpleDocHighlight = styleTags({
  Keyword: t.heading,
  CommentLine: t.lineComment,
  Prose: t.content,
  Verbatim: t.monospace,
  Escape: t.escape,
  Math: t.special(t.string),
  InlineCode: t.special(t.brace),
  ItemName: t.definition(t.variableName),
  Separator: t.separator,
  Abbreviation: t.lineComment,
  Marker: t.list
})
