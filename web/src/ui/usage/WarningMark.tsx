/** The filled warning sign beside a limit that is nearly full. */
export function WarningMark() {
  return (
    <svg className="us-warnmark" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 1 11.4 10.8H.6z" fill="currentColor" />
      <path d="M6 4.6v2.8M6 8.9v.1" />
    </svg>
  );
}
