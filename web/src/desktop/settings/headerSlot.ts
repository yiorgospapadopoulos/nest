import { createContext } from "react";

/** The place in the page's header for a page's own controls; null until it is drawn. */
export const HeaderSlotContext = createContext<HTMLElement | null>(null);
