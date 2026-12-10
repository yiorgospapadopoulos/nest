import { useState, type PointerEvent, type ReactNode } from "react";
import { clampSidebar } from "../layout/sidebar.ts";
import { useShell } from "./context.ts";
import { perFrame } from "./perFrame.ts";

/**
 * A left sidebar with its right edge to drag (B45). Only this box follows the drag, once a
 * frame; the width is saved, and the rest of the window hears of it, on release.
 */
export function ResizableSide({
  className,
  label,
  children,
}: {
  className: string;
  label: string;
  children: ReactNode;
}) {
  const shell = useShell();
  const [dragged, setDragged] = useState<number | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const startX = event.clientX;
    const startWidth = shell.desk.sidebarWidth;
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    let width = startWidth;
    const live = perFrame(setDragged);
    const move = (e: globalThis.PointerEvent) => {
      width = clampSidebar(startWidth + e.clientX - startX, window.innerWidth);
      live.next(width);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      live.stop();
      if (width !== startWidth) shell.setSidebarWidth(width);
      setDragged(null);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };
  return (
    <aside
      className={className}
      style={{ width: dragged ?? shell.desk.sidebarWidth }}
      aria-label={label}
    >
      {children}
      <div
        className="dk-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Sidebar width"
        onPointerDown={onPointerDown}
      />
    </aside>
  );
}
