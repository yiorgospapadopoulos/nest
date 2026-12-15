import { tokens } from "../../format.ts";
import { engineColor } from "../../screens/settings/usageSplit.ts";
import type { ProjectRow } from "../../screens/settings/usageText.ts";
import "./usage.css";

/** Each project's tokens as a bar split by engine, the longest for the busiest project. */
export function ProjectBars({ projects }: { projects: ProjectRow[] }) {
  const peak = Math.max(1, ...projects.map((p) => p.tokens));
  return (
    <div className="us-projects">
      {projects.map((project) => (
        <div key={project.name}>
          <span className="us-pname" title={project.name}>
            {project.name}
          </span>
          <span className="us-split" aria-hidden="true">
            <span style={{ width: `${String((100 * project.tokens) / peak)}%` }}>
              {project.engines.length === 0 ? (
                <i style={{ flexGrow: 1, background: "var(--t3)" }} />
              ) : (
                project.engines.map((part) => (
                  <i
                    key={part.provider}
                    style={{ flexGrow: part.tokens, background: engineColor(part.provider) }}
                  />
                ))
              )}
            </span>
          </span>
          <span className="us-num">{tokens(project.tokens)}</span>
        </div>
      ))}
    </div>
  );
}
