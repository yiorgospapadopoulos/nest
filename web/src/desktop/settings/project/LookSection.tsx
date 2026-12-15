import type { CSSProperties } from "react";
import type { Mascot, RepoConfig } from "../../../api/types.ts";
import { PIXIE_COLORS } from "../../../generated/mascots.ts";
import { MASCOTS } from "../../../screens/pixies/options.ts";
import { Sprite } from "../../pixies/Sprite.tsx";
import { Dropdown, SettingsRow, SettingsSection } from "../rows.tsx";
import type { SaveProject } from "./useProjectSaver.ts";
import { iconPatch } from "./worktree.ts";

// The default colour; saved as no colour, so it follows the default.
const STANDARD = "#8B7CF6";

/** The project's icon on its tab: its initials, or a sprite in a colour. */
export function LookSection({ repo, save }: { repo: RepoConfig; save: SaveProject }) {
  const color = repo.icon_color ?? STANDARD;
  const initials = repo.icon === null;
  const icon = (mascot: Mascot | null, iconColor: string | null) => {
    save(
      repo.name,
      (r) =>
        iconPatch(
          { icon: r.icon, icon_color: r.icon_color },
          { icon: mascot, icon_color: iconColor },
        ),
      "Could not save the project icon",
    );
  };
  return (
    <SettingsSection title="Look">
      <SettingsRow label="Tab icon">
        <Dropdown
          label="Tab icon"
          title={initials ? "Initials" : "Pixie sprite"}
          items={() => [
            {
              title: "Initials",
              checked: initials,
              onSelect: () => {
                icon(null, repo.icon_color);
              },
            },
            {
              title: "Pixie sprite",
              checked: !initials,
              onSelect: () => {
                icon(repo.icon ?? MASCOTS[0] ?? null, repo.icon_color);
              },
            },
          ]}
        />
      </SettingsRow>
      {!initials && (
        <SettingsRow label="Sprite">
          <span className="dkp-sprites" role="radiogroup" aria-label="Sprite">
            {MASCOTS.map((mascot) => (
              <button
                key={mascot}
                type="button"
                role="radio"
                aria-checked={repo.icon === mascot}
                aria-label={`Sprite ${mascot}`}
                title={mascot.charAt(0).toUpperCase() + mascot.slice(1)}
                className={repo.icon === mascot ? "dkp-sprite on" : "dkp-sprite"}
                onClick={() => {
                  icon(mascot, repo.icon_color);
                }}
              >
                <Sprite mascot={mascot} color={color} size={16} />
              </button>
            ))}
          </span>
        </SettingsRow>
      )}
      <SettingsRow label="Colour">
        <span
          className={initials ? "dkp-swatches off" : "dkp-swatches"}
          role="radiogroup"
          aria-label="Colour"
        >
          {PIXIE_COLORS.map((preset) => (
            <button
              key={preset}
              type="button"
              role="radio"
              aria-checked={!initials && color.toUpperCase() === preset}
              aria-label={`Colour ${preset}`}
              title={preset}
              disabled={initials}
              className="dkp-swatch"
              style={{ "--c": preset } as CSSProperties}
              onClick={() => {
                icon(repo.icon, preset === STANDARD ? null : preset);
              }}
            />
          ))}
        </span>
      </SettingsRow>
    </SettingsSection>
  );
}
