/**
 * A ref for the newest answer of a list that scrolls in `column-reverse`: while someone
 * reads further up, the answer growing below does not move what they read. Browsers would
 * do it themselves (`overflow-anchor`), but WebKit counts the whole answer when the text it
 * held on to is drawn again, so the list turns that off. At its end the list stays there.
 */
export function heldPlace(answer: HTMLElement | null) {
  const scroller = answer?.parentElement?.parentElement;
  if (answer === null || scroller == null || typeof ResizeObserver === "undefined") return;
  let height: number | null = null;
  const observer = new ResizeObserver((entries) => {
    const next = entries.at(-1)?.borderBoxSize[0]?.blockSize;
    if (next === undefined) return;
    if (height === null || scroller.scrollTop > -1) {
      height = next;
      return;
    }
    // Scroll positions are whole pixels, so a fraction waits for the next line.
    const grown = Math.round(next - height);
    scroller.scrollTop -= grown;
    height += grown;
  });
  observer.observe(answer);
  return () => {
    observer.disconnect();
  };
}
