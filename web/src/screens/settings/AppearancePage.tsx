import type { Appearance } from "../../appearance/appearance.ts";
import { useAppearance } from "../../appearance/context.ts";
import { AccentChoice, ModeChoice } from "../../ui/appearance/ThemeChoices.tsx";
import { Section, SegRow } from "./rows.tsx";

/** Mode, accent and how your messages look. Kept on this device. */
export function AppearancePage() {
  const { appearance, change } = useAppearance();
  return (
    <Section title="Theme">
      <div className="srow col">
        <span className="slab">Mode</span>
        <ModeChoice
          mode={appearance.theme}
          onChange={(theme) => {
            change({ theme });
          }}
        />
      </div>
      <div className="srow col">
        <span className="slab">Accent colour</span>
        <AccentChoice
          accent={appearance.accent}
          onChange={(accent) => {
            change({ accent });
          }}
        />
      </div>
      <SegRow<Appearance["bubble"]>
        label="Your messages"
        value={appearance.bubble}
        choices={[
          { value: "accent", label: "Accent" },
          { value: "neutral", label: "Neutral" },
        ]}
        onChange={(bubble) => {
          change({ bubble });
        }}
      />
    </Section>
  );
}
