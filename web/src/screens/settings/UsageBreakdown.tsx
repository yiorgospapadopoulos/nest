import type { UsagePeriod } from "../../api/types.ts";
import { tokens } from "../../format.ts";
import { ProjectBars } from "../../ui/usage/ProjectBars.tsx";
import { Loading, PageFrame, Row, Section } from "./rows.tsx";
import { chatParts } from "./usageSplit.ts";
import { periodTitle, pixieRows, probesLine, projectRows } from "./usageText.ts";
import { useUsage } from "./useUsage.ts";

/** What used the shown period's tokens: projects, pixies and chats, and their kinds (B84). */
export function UsageBreakdown({ onBack }: { onBack: () => void }) {
  const today = new Date();
  const { unit, date, period } = useUsage(today);
  return (
    <PageFrame
      title={`${periodTitle(unit, date, today)} tokens`}
      back="Usage"
      onBack={onBack}
      extra={period !== null && <b className="stot">{tokens(period.tokens.total)}</b>}
    >
      {period === null ? <Loading title="Projects" /> : <Breakdown period={period} />}
    </PageFrame>
  );
}

function Breakdown({ period }: { period: UsagePeriod }) {
  const { tokens: all } = period;
  const pixies = pixieRows(period.pixies ?? []);
  const projects = projectRows(period);
  const probes = probesLine(period.probes);
  const line = (label: string, value: number) => (
    <Row key={label} label={label}>
      <span className="sval num">{tokens(value)}</span>
    </Row>
  );
  return (
    <>
      <Section title="Projects">
        {projects.length === 0 ? (
          <div className="srow note">No tokens in this period</div>
        ) : (
          <div className="pad">
            <ProjectBars projects={projects} />
          </div>
        )}
      </Section>
      {pixies.length > 0 && (
        <Section title="Pixies">{pixies.map((p) => line(p.name, p.tokens))}</Section>
      )}
      <Section title="Chats">{chatParts(period).map((p) => line(p.label, p.tokens))}</Section>
      <Section title="By kind">
        {line("Cache read", all.cache_read_input_tokens)}
        {line("Cache write", all.cache_creation_input_tokens)}
        {line("Output", all.output_tokens)}
        {line("Input", all.input_tokens)}
      </Section>
      {probes !== null && <p className="note uprobe">{probes}</p>}
    </>
  );
}
