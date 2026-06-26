import { parser as rawParser } from "./macaulay2.grammar"
import { macaulay2Highlight } from "./highlight.js"

export const parser = rawParser.configure({ props: [macaulay2Highlight] })
export { macaulay2Highlight }
