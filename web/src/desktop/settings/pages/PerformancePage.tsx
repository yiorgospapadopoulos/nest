import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { PerfMetric, PerfSection, PerfSeries, PerfView } from "../../../api/types.ts";
import { engineSplit, isOneEngineOf } from "../../../screens/settings/perfText.ts";
import { useActions } from "../../../store/context.ts";
import { Fireflies } from "../../../ui/Fireflies.tsx";
import { Icon } from "../../../ui/Icon.tsx";
import { Button } from "../../ui/controls.tsx";
import { HeaderTools } from "../header.tsx";
import { flowBands, linePath, linePoints, perfHeader, runPlace, weekday } from "../parts1/words.ts";
import { Helped } from "../rows.tsx";
import "../parts1/parts1.css";

/**
 * Performance (B115): what a new chat's context holds, the turns of each day, then every
 * section's numbers against the previous run's. The daemon writes every label and number;
 * the Mac app's own section is measured on the Mac only, so it has no Run here.
 */
export function PerformancePage() {
  const actions = useActions();
  const [view, setView] = useState<PerfView | null>(null);
  const [failed, setFailed] = useState(false);
  const [asking, setAsking] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const live = useRef(true);

  const reload = useCallback(
    () =>
      actions.perf().then((found) => {
        if (!live.current) return;
        setFailed(found === null);
        if (found !== null) setView(found);
      }),
    [actions],
  );

  useEffect(() => {
    live.current = true;
    void reload();
    const tick = window.setInterval(() => {
      setNow(new Date());
    }, 60_000);
    return () => {
      live.current = false;
      window.clearInterval(tick);
    };
  }, [reload]);

  // A run started or finished somewhere: read the results again.
  useEffect(
    () =>
      actions.onEvent((event) => {
        if (event.type === "perf.run") void reload();
      }),
    [actions, reload],
  );

  const act = useCallback(
    async (call: () => Promise<PerfView | null>) => {
      setAsking(true);
      const found = await call();
      if (!live.current) return;
      setAsking(false);
      if (found === null) void reload();
      else setView(found);
    },
    [reload],
  );
  const run = useCallback((ids: string[]) => void act(() => actions.runPerf(ids)), [act, actions]);

  const running = asking || view?.running != null;
  const ran = view?.running?.sections ?? [];
  const isRunning = (s: PerfSection) =>
    view?.running != null && s.runner === "daemon" && (ran.length === 0 || ran.includes(s.id));
  const neverRun = view !== null && view.last_run === null && view.running === null;

  const sections = view?.sections ?? [];
  const context = sections.find((s) => s.id === "context");
  const total = context?.metrics.find((metric) => metric.id === "total");
  const section = (s: PerfSection) => (
    <SectionView
      key={s.id}
      section={s}
      legend={s.id === "turns" && !neverRun}
      running={isRunning(s)}
      canRun={s.runner === "daemon" && !running}
      onRun={run}
    />
  );
  // The days and the turns come first; what changed goes under the turns.
  const first = ["activity", "turns"];
  const rest = sections.filter((s) => !first.includes(s.id) && s.id !== "context");
  const named = (id: string) => sections.filter((s) => s.id === id).map(section);

  return (
    <>
      <HeaderTools>
        <span className="dkp-last" aria-live="polite">
          {perfHeader(view, now)}
        </span>
        <Button
          disabled={running || (view?.runs ?? 0) === 0}
          onClick={() => void act(() => actions.clearPerf())}
        >
          Clear old runs
        </Button>
        <Button
          kind="primary"
          disabled={running || view === null}
          onClick={() => {
            run([]);
          }}
        >
          {running ? "Running" : "Run all"}
        </Button>
      </HeaderTools>
      {view === null && !failed && (
        <div className="dkp-loading">
          <Fireflies />
        </div>
      )}
      {view !== null && (
        <div className="dkp">
          {neverRun && (
            <p className="dkp-never">
              Nothing measured yet. Run all measures every section on the daemon.
            </p>
          )}
          {context !== undefined && total?.value != null && (
            <ContextFlow section={context} total={total} />
          )}
          <div className="dkp-grid">
            {named("activity")}
            <div>
              {named("turns")}
              {!neverRun && <Changes changes={view.changes} />}
            </div>
            {rest.filter((s) => !s.advanced).map(section)}
            {context !== undefined && section(context)}
            {rest.filter((s) => s.advanced).map(section)}
          </div>
        </div>
      )}
    </>
  );
}

function Change({ metric }: { metric: PerfMetric }) {
  if (metric.change === null) return null;
  return <span className={`dkp-change ${metric.change.tone}`}>{metric.change.text}</span>;
}

// The parts of a new chat's context, in the order they are drawn.
const CONTEXT_PARTS = [
  ["system_prompt", "blue"],
  ["tools", "teal"],
  ["mcp_tools", "orange"],
  ["memory", "violet"],
  ["skills", "yellow"],
  ["nest_prompt", "pink"],
  ["nest_tools", "lime"],
] as const;
const FLOW_WIDTH = 396;

/** A new chat's context, and the parts it comes from as bands of their size. */
function ContextFlow({ section, total }: { section: PerfSection; total: PerfMetric }) {
  const parts = CONTEXT_PARTS.flatMap(([id, color]) => {
    const metric = section.metrics.find((m) => m.id === id);
    return metric?.value == null || metric.value <= 0
      ? []
      : [{ metric, value: metric.value, color: `var(--lane-${color})` }];
  });
  const { height, bands } = flowBands(
    parts.map((part) => part.value),
    FLOW_WIDTH,
  );
  return (
    <section className="dkp-flow" aria-label={total.label}>
      <div className="dkp-total">
        <h2>{total.label}</h2>
        <b>{total.text}</b>
        <span>
          {total.sub} <Change metric={total} />
        </span>
      </div>
      <svg
        viewBox={`0 0 ${String(FLOW_WIDTH)} ${String(height)}`}
        height={height}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {parts.map(({ metric, color }, index) => (
          <path key={metric.id} d={bands[index]?.path} style={{ fill: color }} />
        ))}
      </svg>
      <div className="dkp-parts" style={{ height }}>
        {parts.map(({ metric }, index) => (
          <div key={metric.id} style={{ top: bands[index]?.middle }} title={hint(metric)}>
            <span>{metric.label.replace(" (estimate)", "")}</span>
            <b>{metric.text}</b>
            <Change metric={metric} />
          </div>
        ))}
      </div>
    </section>
  );
}

/** What the row leaves out: its quiet words, its parts and the previous run's value. */
function hint(metric: PerfMetric): string | undefined {
  const words = [
    metric.label.includes("(estimate)") ? "An estimate" : null,
    metric.sub,
    ...(metric.parts ?? []).map((part) => `${part.label} ${part.text}`),
    metric.previous_text === null ? null : `Previous run ${metric.previous_text}`,
  ].filter((part) => part !== null);
  return words.length === 0 ? undefined : words.join(", ");
}

/** A section's title with its Run, then its days or its numbers, or why it has none. */
function SectionView({
  section,
  legend,
  running,
  canRun,
  onRun,
}: {
  section: PerfSection;
  legend: boolean;
  running: boolean;
  canRun: boolean;
  onRun: (ids: string[]) => void;
}) {
  const ran = section.ran_at !== null;
  const { series } = section;
  const drawn = ["total", ...CONTEXT_PARTS.map(([id]) => id)] as string[];
  const metrics =
    section.id === "context"
      ? // The flow above has the others; a part at zero is not in it.
        section.metrics.filter((m) => !drawn.includes(m.id) || m.value === null || m.value === 0)
      : section.metrics;
  return (
    <section aria-label={section.title}>
      <div className="dkp-sech">
        <h2>
          <Helped help={section.note ?? undefined}>
            {series !== null && ran ? "Turns a day" : section.title}
          </Helped>
        </h2>
        {section.live && (
          <span className="dkp-live" title="A run uses a little of your Claude usage">
            <svg viewBox="0 0 10 12" aria-label="Uses your Claude usage">
              <path d="M6 1 2 7h3l-1 4 4-6H5z" />
            </svg>
          </span>
        )}
        {legend && (
          <span className="dkp-legend" aria-hidden="true">
            <i />
            Previous
            <i className="now" />
            This run
          </span>
        )}
        {running ? (
          <Fireflies size={9} label="Running" />
        ) : (
          section.runner === "daemon" && (
            <Button
              kind="plain"
              aria-label={`Run ${section.title}`}
              disabled={!canRun}
              onClick={() => {
                onRun([section.id]);
              }}
            >
              <Icon name="play" />
              Run
            </Button>
          )
        )}
      </div>
      {section.error !== null ? (
        <p className="dkp-error">{section.error}</p>
      ) : (
        !ran && !running && <p className="dkp-empty">Not run yet</p>
      )}
      {ran && series !== null && <Days series={series} />}
      {ran && series !== null && <Averages metrics={metrics} />}
      {ran &&
        series === null &&
        metrics
          .filter((m) => !metrics.some((all) => isOneEngineOf(m, all)))
          .map((m) => <MetricRow key={m.id} metric={m} engines={engineSplit(m, metrics)} />)}
    </section>
  );
}

/** A number, with this run's place beside the previous one's; each engine's is in the hover. */
function MetricRow({ metric, engines }: { metric: PerfMetric; engines: string[] }) {
  const place = runPlace(metric.value, metric.previous);
  const title = [hint(metric), ...engines].filter((part) => part !== undefined).join(", ");
  return (
    <div className="dkp-metric" title={title === "" ? undefined : title}>
      <span>{metric.label}</span>
      {place === null ? <span /> : <Track place={place} tone={metric.change?.tone ?? "same"} />}
      <b>{metric.text}</b>
      <Change metric={metric} />
    </div>
  );
}

const TRACK = 62;

function Track({ place, tone }: { place: number; tone: string }) {
  const at = place * TRACK;
  return (
    <svg viewBox={`0 0 ${String(TRACK)} 10`} className={`dkp-track ${tone}`} aria-hidden="true">
      <path d={`M0 5H${String(TRACK)}`} />
      <path className="moved" d={`M${String(TRACK / 2)} 5H${String(at)}`} />
      <circle className="before" cx={TRACK / 2} cy="5" r="3.2" />
      <circle className="now" cx={at} cy="5" r="4" />
    </svg>
  );
}

const DAYS_BOX = { left: 10, right: 386, top: 18, bottom: 142 };

/** Each day's number on a line. */
function Days({ series }: { series: PerfSeries }) {
  const values = series.points.map((point) => point.value);
  const points = linePoints(values, DAYS_BOX);
  const line = linePath(values, DAYS_BOX);
  const last = points.at(-1);
  if (last === undefined) return null;
  return (
    <svg viewBox="0 0 396 160" className="dkp-days" role="img" aria-label={series.label}>
      <path className="area" d={`${line}V${String(DAYS_BOX.bottom)}H${String(DAYS_BOX.left)}Z`} />
      <path className="line" d={line} />
      {series.points.map((point, index) => {
        const { x, y } = points[index] ?? last;
        return (
          <g key={point.day}>
            <title>{`${point.day}: ${String(Math.round(point.value))}`}</title>
            <circle cx={x} cy={y} r="2.6" />
            <text x={x} y={y - 8}>
              {Math.round(point.value)}
            </text>
            <text className="day" x={x} y="157">
              {weekday(point.day)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

// The averages under the days, and the longer period each one's hover adds.
const AVERAGES = [
  ["turns_14", "14 days", null],
  ["turns_90", "90 days", null],
  ["chats_14", "Chats", "chats_90"],
  ["tokens_14", "Tokens", "tokens_90"],
] as const;

function Averages({ metrics }: { metrics: PerfMetric[] }) {
  const find = (id: string | null) => metrics.find((metric) => metric.id === id);
  const shown: ReactNode[] = AVERAGES.flatMap(([id, label, longer]) => {
    const metric = find(id);
    if (metric === undefined) return [];
    const long = find(longer);
    const help = [metric, ...(long === undefined ? [] : [long])]
      .map((m) => `${m.label}: ${m.text}`)
      .join(". ");
    return [
      <span key={id}>
        <Helped help={help}>{label}</Helped>
        <b>{metric.text}</b>
      </span>,
    ];
  });
  return <div className="dkp-averages">{shown}</div>;
}

/** What changed since the previous run, worst first, as the daemon tells it. */
function Changes({ changes }: { changes: PerfView["changes"] }) {
  return (
    <section aria-label="What changed" className="dkp-changes">
      <div className="dkp-sech">
        <h2>What changed</h2>
      </div>
      {changes.length === 0 && (
        <p className="dkp-empty">Nothing changed much since the previous run</p>
      )}
      {changes.map((change) => (
        <div key={change.text}>
          <i className={change.tone} aria-hidden="true" />
          <span>{change.text}</span>
        </div>
      ))}
    </section>
  );
}
