import { useLayoutEffect, useRef, type RefObject } from "react";

// A field grows with its text up to this, then scrolls.
export const FIELD_MAX = 160;

const lines = (text: string) => text.split("\n").length;

/**
 * Keeps a text field as tall as its text (B177.8.17). Reading the height of text laid out
 * from nothing costs two layouts, so it is done only when the field may have to shrink;
 * while text is added, the field grows once its text no longer fits. `key` is whose text it
 * is: another's is measured anew.
 */
export function useGrowingField(
  fieldRef: RefObject<HTMLTextAreaElement | null>,
  text: string,
  key: string,
): void {
  const before = useRef<{ key: string; length: number; lines: number } | null>(null);
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (el === null) return;
    const now = { key, length: text.length, lines: lines(text) };
    const last = before.current;
    before.current = now;
    const mayShrink = last?.key !== key || now.length < last.length || now.lines < last.lines;
    if (mayShrink) el.style.height = "0px";
    const needs = el.scrollHeight;
    if (mayShrink || needs > el.clientHeight) {
      el.style.height = `${String(Math.min(needs, FIELD_MAX))}px`;
    }
  }, [fieldRef, text, key]);
}
