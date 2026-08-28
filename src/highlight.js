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
  // Operator buckets, mirroring @lezer/python and @lezer/javascript.  Every one
  // of these tags is a child of t.operator, so a theme that styles only
  // t.operator (one-dark does) colours all of them.
  ArithOp: t.arithmeticOperator,
  CompareOp: t.compareOperator,
  LogicOp: t.logicOperator,
  BitOp: t.bitwiseOperator,
  DerefOp: t.derefOperator,
  AssignOp: t.definitionOperator,
  UpdateOp: t.updateOperator,
  Arrow: t.function(t.punctuation),
  Operator: t.operator,
  QuotedOperator: t.operator,
  "if then else when list do": t.controlKeyword,
  "for while in from to": t.controlKeyword,
  "return break continue": t.controlKeyword,
  "try catch throw trap except shield": t.controlKeyword,
  "global local symbol threadVariable threadLocal": t.modifier,
  "time timing elapsedTime elapsedTiming profile TEST breakpoint step finish": t.keyword,
  "and or xor not": t.operatorKeyword,
  "new of": t.keyword,
})
