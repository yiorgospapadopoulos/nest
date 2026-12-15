import type { ReactNode } from "react";
import { tokens } from "../../../format.ts";
import { Menu } from "../../ui/Menu.tsx";
import type { MenuEntry } from "../../ui/menuItems.ts";
import { Helped } from "../rows.tsx";
import "./accounts.css";

// The Accounts page is one grid down the whole page (B177.8.9): who it is, this week's
// tokens, its 5 hour and weekly limits, and what can be done with it.

interface SectionProps {
  title: string;
  // Shown while the pointer rests on the title.
  help?: string;
  // Beside the title, quieter.
  note?: ReactNode;
  // Names the page's columns, once, on its first heading.
  columns?: boolean;
  tools?: ReactNode;
  children: ReactNode;
}

export function AccountsSection({ title, help, note, columns, tools, children }: SectionProps) {
  return (
    <section className="dks-sec" aria-label={title}>
      <div className={columns === true ? "dka-r head" : "dka-r head wide"}>
        <h2>
          <Helped help={help}>{title}</Helped>
          {note}
        </h2>
        {columns === true && (
          <>
            <span className="dka-tok">Tokens this week</span>
            <span>Limits</span>
          </>
        )}
        <span className="dka-end">{tools}</span>
      </div>
      {children}
    </section>
  );
}

/** The week's tokens, once they are read. */
export function WeekTokens({ count }: { count: number | null }) {
  return <span className="dka-tok">{count !== null && tokens(count)}</span>;
}

/** A row's "more" menu. */
export function RowMenu({
  name,
  items,
  disabled = false,
}: {
  name: string;
  items: MenuEntry[] | (() => MenuEntry[]);
  disabled?: boolean;
}) {
  return (
    <Menu label={`Actions for ${name}`} align="end" items={items}>
      {(trigger) => (
        <button
          {...trigger}
          type="button"
          className="dka-menu"
          aria-label={`Actions for ${name}`}
          title="More"
          disabled={disabled}
        >
          <svg className="dka-more" viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="3" cy="8" r="1.4" />
            <circle cx="8" cy="8" r="1.4" />
            <circle cx="13" cy="8" r="1.4" />
          </svg>
        </button>
      )}
    </Menu>
  );
}
