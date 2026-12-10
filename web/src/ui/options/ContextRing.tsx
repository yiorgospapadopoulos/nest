// The share of the context used, as a small ring that fills clockwise from the top.
const RADIUS = 5.5;
const ROUND = 2 * Math.PI * RADIUS;

export function ContextRing({ percent, high }: { percent: number; high: boolean }) {
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * ROUND;
  return (
    <svg className={high ? "op-ring high" : "op-ring"} viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r={RADIUS} />
      <circle
        cx="7"
        cy="7"
        r={RADIUS}
        strokeDasharray={`${String(filled)} ${String(ROUND)}`}
        transform="rotate(-90 7 7)"
      />
    </svg>
  );
}
