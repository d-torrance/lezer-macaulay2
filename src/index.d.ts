import { LRParser } from "@lezer/lr"
import { NodePropSource } from "@lezer/common"

/// A Lezer parser for the Macaulay2 language, configured with highlighting
/// tags. Pass it to `LRLanguage.define({ parser })` to use it in CodeMirror 6.
export declare const parser: LRParser

/// The `styleTags` props the exported parser is configured with. Only needed if
/// you want to configure the raw parser yourself.
export declare const macaulay2Highlight: NodePropSource

/// A Lezer parser for SimpleDoc, the docstring language of `doc ///...///`,
/// configured with highlighting tags. The exported `parser` already mounts it
/// on docstrings; use it directly only to parse a docstring on its own.
export declare const simpleDocParser: LRParser

/// The `styleTags` props the exported SimpleDoc parser is configured with.
export declare const simpleDocHighlight: NodePropSource
