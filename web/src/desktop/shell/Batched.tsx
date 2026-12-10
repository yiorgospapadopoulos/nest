import { useEffect, useRef, useState, type ReactNode } from "react";

interface Props<Item> {
  items: Item[];
  /** How many show at first, and how many more each time their end comes near. */
  size: number;
  /** Selects the ancestor that scrolls them. */
  scroller: string;
  /** One item's row, with its key. */
  children: (item: Item) => ReactNode;
}

/**
 * A long list drawn a batch at a time as it is scrolled. Each batch holds the rest of the
 * list, so showing more draws only the new rows. It starts over whenever it mounts.
 */
export function Batched<Item>({ items, size, scroller, children }: Props<Item>) {
  return (
    <>
      {items.slice(0, size).map(children)}
      {items.length > size && (
        <Rest items={items.slice(size)} size={size} scroller={scroller}>
          {children}
        </Rest>
      )}
    </>
  );
}

/** What is left of the list: a mark until it comes near the view, then the next batch. */
function Rest<Item>(props: Props<Item>) {
  const { scroller } = props;
  const mark = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const element = mark.current;
    if (near || element === null) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting === true) setNear(true);
      },
      { root: element.closest(scroller), rootMargin: "0px 0px 600px" },
    );
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [near, scroller]);
  return near ? (
    <Batched {...props} />
  ) : (
    <div ref={mark} aria-hidden="true" style={{ height: 1 }} />
  );
}
