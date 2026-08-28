import { LRParser } from "@lezer/lr"
import { NodePropSource } from "@lezer/common"

/// A Lezer parser for the Macaulay2 language, configured with highlighting
/// tags. Pass it to `LRLanguage.define({ parser })` to use it in CodeMirror 6.
export declare const parser: LRParser

/// The `styleTags` props the exported parser is configured with. Only needed if
/// you want to configure the raw parser yourself.
export declare const macaulay2Highlight: NodePropSource
