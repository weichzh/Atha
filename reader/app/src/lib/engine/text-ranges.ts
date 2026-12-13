interface TextSegment {
  node: Text;
  start: number;
  end: number;
}

export function collectTextSegments(book: HTMLElement): { segments: TextSegment[]; fullText: string } {
  const segments: TextSegment[] = [];
  let fullText = "";
  const walker = document.createTreeWalker(book, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const text = node.textContent || "";
    const start = fullText.length;
    fullText += text;
    segments.push({ node, start, end: fullText.length });
  }
  return { segments, fullText };
}

export function domOffsetForNode(
  segments: TextSegment[],
  book: HTMLElement,
  container: Node,
  nodeOffset: number,
): number {
  if (container.nodeType === Node.TEXT_NODE) {
    const seg = segments.find((s) => s.node === container);
    if (seg) return Math.min(seg.end, seg.start + Math.max(0, nodeOffset));
  }
  const probe = document.createRange();
  probe.setStart(book, 0);
  try {
    probe.setEnd(container, nodeOffset);
  } catch {
    return 0;
  }
  let total = 0;
  for (const seg of segments) {
    if (probe.intersectsNode(seg.node)) {
      const text = seg.node.textContent || "";
      if (container === seg.node) {
        total += Math.min(text.length, nodeOffset);
        break;
      }
      const pos = container.compareDocumentPosition(seg.node);
      if (pos & Node.DOCUMENT_POSITION_PRECEDING || container.contains(seg.node)) {
        const nodeRange = document.createRange();
        nodeRange.selectNodeContents(seg.node);
        if (probe.compareBoundaryPoints(Range.END_TO_END, nodeRange) >= 0) {
          total += text.length;
        }
      }
    }
  }
  return total;
}

export function offsetRangeToDomRange(
  segments: TextSegment[],
  startOffset: number,
  endOffset: number,
): Range | null {
  if (segments.length === 0 || endOffset <= startOffset) return null;
  let startNode: Text | null = null;
  let startLocal = 0;
  let endNode: Text | null = null;
  let endLocal = 0;
  for (const seg of segments) {
    if (!startNode && startOffset >= seg.start && startOffset <= seg.end) {
      if (startOffset < seg.end || seg === segments.at(-1)) {
        startNode = seg.node;
        startLocal = startOffset - seg.start;
      }
    }
    if (endOffset >= seg.start && endOffset <= seg.end) {
      endNode = seg.node;
      endLocal = endOffset - seg.start;
      if (endLocal > 0 || startNode) break;
    }
  }
  if (!startNode || !endNode) return null;
  try {
    const range = document.createRange();
    range.setStart(startNode, startLocal);
    range.setEnd(endNode, endLocal);
    return range;
  } catch {
    return null;
  }
}

export function rangeRectAt(range: Range, x: number, y: number): DOMRect | undefined {
  return Array.from(range.getClientRects()).find(rect =>
    rect.width > 0 && rect.height > 0 && rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom);
}

export function markedTextRectAt(range: Range, x: number, y: number): DOMRect | undefined {
  const { startContainer, endContainer, startOffset, endOffset } = range;
  if (!(startContainer instanceof Text) || !(endContainer instanceof Text)) return;
  if (startContainer === endContainer) return rangeRectAt(range, x, y);
  const walker = document.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  walker.currentNode = startContainer;
  const fragment = document.createRange();
  for (let node: Text | null = startContainer; node; node = walker.nextNode() as Text | null) {
    const start = node === startContainer ? startOffset : 0;
    const end = node === endContainer ? endOffset : node.length;
    if (end > start) {
      fragment.setStart(node, start);
      fragment.setEnd(node, end);
      const hit = rangeRectAt(fragment, x, y);
      if (hit) return hit;
    }
    if (node === endContainer) break;
  }
}

export function resolveAnchorRange(
  { segments, fullText }: ReturnType<typeof collectTextSegments>,
  selectedText: string,
  start: number,
  end: number,
): Range | null {
  if (!selectedText) return null;
  const matchAt = (from: number, to: number) => {
    const text = fullText.slice(from, to);
    if (text === selectedText) return offsetRangeToDomRange(segments, from, to);
    if (!text.includes("\r") || text.replaceAll("\r", "\n") !== selectedText) return null;
    const range = offsetRangeToDomRange(segments, from, to);
    if (!range) return null;
    const wrapper = document.createElement("div");
    wrapper.append(range.cloneContents());
    return extractPlainTextFromMarkup(wrapper.innerHTML) === selectedText ? range : null;
  };
  if (start >= 0 && end <= fullText.length) {
    const exact = matchAt(start, end);
    if (exact) return exact;
  }
  const comparable = selectedText.includes("\n") && !selectedText.includes("\r")
    ? fullText.replaceAll("\r", "\n") : fullText;
  let unique: Range | null = null;
  for (let match = comparable.indexOf(selectedText); match >= 0; match = comparable.indexOf(selectedText, match + 1)) {
    const range = matchAt(match, match + selectedText.length);
    if (!range) continue;
    if (unique) return null;
    unique = range;
  }
  return unique;
}

export function extractPlainTextFromMarkup(fragmentHtml: string): string {
  const template = document.createElement("template");
  template.innerHTML = fragmentHtml;
  return template.content.textContent ?? "";
}

export function renderedAnchorTarget(book: HTMLElement, segments: TextSegment[], range: Range, reader: HTMLElement) {
  const hasArea = (rect: DOMRect) => rect.width > 0 && rect.height > 0;
  const fragment = document.createRange();
  const first = segments.findIndex(({ node }) => node === range.startContainer);
  for (let i = first; i >= 0 && i < segments.length; i += 1) {
    const { node, start } = segments[i];
    const from = i === first ? range.startOffset : 0;
    const last = node === range.endContainer;
    const to = last ? range.endOffset : node.length;
    const parent = node.parentElement;
    if (parent && getComputedStyle(parent).visibility === "visible") {
      let transparent = false;
      for (let element: HTMLElement | SVGElement | null = parent; element; element = element.parentElement) {
        if (Number(getComputedStyle(element).opacity) === 0) {
          transparent = true;
          break;
        }
        if (element === book) break;
      }
      fragment.setStart(node, from);
      fragment.setEnd(node, to);
      if (!transparent && Array.from(fragment.getClientRects()).some(hasArea)) {
        const part = node.data.slice(from, to);
        for (const { 0: glyph, index } of part.matchAll(/\S/gu)) {
          fragment.setStart(node, from + index);
          fragment.setEnd(node, from + index + glyph.length);
          if (Array.from(fragment.getClientRects()).some(hasArea)) {
            return {
              offset: start + from + index,
              isVisible: () => {
                const viewport = reader.getBoundingClientRect();
                return Array.from(fragment.getClientRects()).some(rect => hasArea(rect) &&
                  rect.left < viewport.right && rect.right > viewport.left &&
                  rect.top < viewport.bottom && rect.bottom > viewport.top);
              },
            };
          }
        }
      }
    }
    if (last) break;
  }
  return null;
}
