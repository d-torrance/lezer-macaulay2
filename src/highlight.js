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
