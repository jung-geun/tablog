import type { ExtendedRecordMap } from "notion-types"
import { getBlockById } from "./unwrapBlock"
import { getNotionRichTextPlainText } from "./richText"

/** Body text shared by embeddings and full-text search. Embedding input: keep the output stable. */
export function articlePlainText(recordMap: ExtendedRecordMap, rootId: string): string {
  const root = getBlockById(recordMap, rootId)
  if (!root) throw new Error("Published article body is unavailable for embedding")
  const visited = new Set<string>([root.id])
  const paragraphs: string[] = []
  const walk = (ids: string[] | undefined) => {
    for (const id of ids ?? []) {
      if (visited.has(id)) continue
      visited.add(id)
      const block = getBlockById(recordMap, id)
      if (!block) continue
      // Child pages/linked collections are separate documents, not this body.
      if (block.type === "page" || block.type === "collection_view" || block.type === "collection_view_page") continue
      for (const value of Object.values(block.properties ?? {})) {
        const text = getNotionRichTextPlainText(value).replace(/[‣⁍]/g, "").trim()
        if (text) paragraphs.push(text)
      }
      if (block.type === "transclusion_reference") {
        const pointer = block.format?.transclusion_reference_pointer.id
        if (pointer) walk([pointer])
      } else walk(block.content)
    }
  }
  walk(root.content)
  return paragraphs.join("\n\n")
}
