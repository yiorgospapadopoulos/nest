import { use, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { HeaderSlotContext } from "./headerSlot.ts";

/** A page's controls in the header beside its title, or on the page where there is none. */
export function HeaderTools({ children }: { children: ReactNode }) {
  const slot = use(HeaderSlotContext);
  return slot === null ? children : createPortal(children, slot);
}
