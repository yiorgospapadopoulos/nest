import { createContext } from "react";

export type ReadFile = (path: string) => Promise<Blob | null>;

/** Reads a file a message names from the chat's folder, for the images it shows (B144). */
export const ReadFileContext = createContext<ReadFile | null>(null);

export type CopyText = (text: string) => Promise<void>;

/** Copies a code block's text (B144): through the Mac app in its panes, else the browser's. */
export const CopyTextContext = createContext<CopyText>((text) =>
  navigator.clipboard.writeText(text),
);
