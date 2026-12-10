// The engines' small marks, drawn as the Mac's ClaudeMark.swift, OpenAIMark.swift,
// GeminiMark.swift and AntigravityMark.swift: Claude's starburst in its orange, OpenAI's
// blossom for Codex in the text colour, Gemini's sparkle in its gradient, Antigravity's arch
// in its blurred colours (from Google's press kit), OpenCode's frame, Cursor's cube and, for
// Copilot CLI, GitHub's mark. Else a terminal: also for Grok Build, whose maker asks for
// permission before its logo is used.
import { useId } from "react";
import { Icon } from "./Icon.tsx";
import antigravity from "./marks/antigravity.svg?raw";

const CLAUDE =
  "M9.684 23.285L15.397 20.095L15.484 19.805L15.397 19.66L15.107 19.66L14.15 19.602L10.902 19.515L8.06 19.37L5.305 19.225L4.609 19.08L4 18.21L4.058 17.775L4.638 17.398L5.479 17.456L7.306 17.601L10.061 17.775L12.062 17.891L15.02 18.239L15.484 18.239L15.542 18.036L15.397 17.92L15.281 17.804L12.41 15.89L9.336 13.86L7.712 12.671L6.842 12.091L6.407 11.511L6.233 10.293L7.016 9.423L8.089 9.51L8.35 9.568L9.423 10.409L11.743 12.178L14.73 14.44L15.165 14.788L15.339 14.672L15.368 14.585L15.165 14.266L13.57 11.25L11.83 8.234L11.047 6.987L10.844 6.233C10.757 5.943 10.728 5.653 10.728 5.363L11.598 4.145L12.12 4L13.338 4.174L13.802 4.58L14.556 6.32L15.745 9.017L17.63 12.671L18.21 13.773L18.5 14.759L18.587 15.049L18.79 15.049L18.79 14.904L18.935 12.816L19.225 10.293L19.515 7.045L19.602 6.117L20.066 5.015L20.936 4.435L21.69 4.754L22.27 5.595L22.183 6.117L21.864 8.35L21.11 11.859L20.675 14.237L20.936 14.237L21.226 13.918L22.415 12.352L24.416 9.858L25.286 8.843L26.33 7.77L26.997 7.248L28.244 7.248L29.143 8.611L28.737 10.032L27.461 11.656L26.388 13.019L24.851 15.078L23.923 16.731L24.01 16.847L24.213 16.847L27.693 16.093L29.549 15.774L31.753 15.397L32.768 15.861L32.884 16.325L32.478 17.311L30.1 17.891L27.316 18.471L23.169 19.428L23.111 19.457L23.169 19.544L25.025 19.718L25.837 19.776L27.809 19.776L31.463 20.066L32.42 20.646L32.971 21.429L32.884 22.009L31.405 22.763L29.433 22.299L24.793 21.197L23.227 20.82L22.995 20.82L22.995 20.936L24.329 22.241L26.736 24.416L29.81 27.229L29.955 27.925L29.578 28.505L29.172 28.447L26.504 26.417L25.46 25.547L23.14 23.575L22.995 23.575L22.995 23.778L23.517 24.561L26.359 28.824L26.504 30.129L26.301 30.535L25.547 30.825L24.764 30.651L23.082 28.331L21.342 25.721L19.979 23.343L19.834 23.459L18.993 32.217L18.616 32.652L17.746 33L17.021 32.42L16.615 31.55L17.021 29.752L17.485 27.432L17.862 25.576L18.21 23.285L18.413 22.531L18.413 22.473L18.21 22.473L16.47 24.88L13.86 28.447L11.772 30.651L11.279 30.854L10.409 30.419L10.496 29.607L10.96 28.94L13.86 25.228L15.6 22.937L16.76 21.603L16.731 21.458L16.644 21.458L8.988 26.446L7.625 26.62L7.045 26.04L7.103 25.17L7.393 24.88L9.713 23.285Z";
const OPENAI =
  "M9.82 9.47L9.82 7.71C9.82 7.56 9.87 7.45 10 7.37L13.55 5.33C14.03 5.05 14.61 4.92 15.21 4.92C17.44 4.92 18.85 6.65 18.85 8.49C18.85 8.62 18.85 8.77 18.83 8.92L15.15 6.76C14.93 6.63 14.7 6.63 14.48 6.76L9.82 9.47ZM18.1 16.35L18.1 12.13C18.1 11.87 17.99 11.68 17.77 11.55L13.11 8.84L14.63 7.97C14.76 7.89 14.87 7.89 15 7.97L18.55 10.01C19.57 10.61 20.26 11.87 20.26 13.1C20.26 14.51 19.42 15.81 18.1 16.35ZM8.72 12.63L7.2 11.74C7.07 11.67 7.01 11.55 7.01 11.41L7.01 7.32C7.01 5.33 8.53 3.82 10.6 3.82C11.38 3.82 12.1 4.08 12.72 4.55L9.05 6.67C8.83 6.8 8.72 6.98 8.72 7.24L8.72 12.63ZM12 14.53L9.82 13.3L9.82 10.7L12 9.47L14.18 10.7L14.18 13.3L12 14.53ZM13.4 20.18C12.62 20.18 11.9 19.92 11.28 19.45L14.95 17.33C15.17 17.2 15.28 17.02 15.28 16.76L15.28 11.37L16.82 12.26C16.95 12.33 17.01 12.45 17.01 12.59L17.01 16.68C17.01 18.67 15.47 20.18 13.4 20.18ZM9 16.03L5.45 13.99C4.43 13.39 3.74 12.13 3.74 10.9C3.74 9.47 4.59 8.19 5.91 7.65L5.91 11.89C5.91 12.15 6.03 12.33 6.25 12.46L10.89 15.16L9.37 16.03C9.24 16.11 9.13 16.11 9 16.03ZM8.79 19.08C6.69 19.08 5.15 17.5 5.15 15.55C5.15 15.4 5.17 15.25 5.19 15.1L8.85 17.22C9.07 17.35 9.3 17.35 9.52 17.22L14.18 14.53L14.18 16.29C14.18 16.44 14.13 16.55 14 16.63L10.45 18.67C9.96 18.95 9.39 19.08 8.79 19.08ZM13.4 21.29C15.65 21.29 17.53 19.69 17.96 17.57C20.04 17.04 21.38 15.08 21.38 13.1C21.38 11.8 20.82 10.53 19.81 9.62C19.91 9.23 19.96 8.84 19.96 8.45C19.96 5.79 17.81 3.81 15.32 3.81C14.82 3.81 14.33 3.88 13.85 4.05C13.01 3.23 11.86 2.71 10.6 2.71C8.35 2.71 6.47 4.31 6.04 6.43C3.96 6.96 2.62 8.92 2.62 10.9C2.62 12.2 3.18 13.47 4.19 14.38C4.09 14.77 4.04 15.16 4.04 15.55C4.04 18.21 6.19 20.2 8.68 20.2C9.18 20.2 9.67 20.12 10.15 19.95C10.99 20.77 12.14 21.29 13.4 21.29Z";

const GEMINI =
  "M14 28C14 26.06 13.63 24.24 12.88 22.54C12.16 20.84 11.16 19.36 9.9 18.09C8.64 16.84 7.16 15.84 5.46 15.12C3.76 14.37 1.94 14 0 14C1.94 14 3.76 13.64 5.46 12.91C7.16 12.17 8.64 11.16 9.9 9.9C11.16 8.64 12.16 7.16 12.88 5.46C13.63 3.76 14 1.94 14 0C14 1.94 14.36 3.76 15.09 5.46C15.83 7.16 16.84 8.64 18.09 9.9C19.36 11.16 20.84 12.17 22.54 12.91C24.24 13.64 26.06 14 28 14C26.06 14 24.24 14.37 22.54 15.12C20.84 15.84 19.36 16.84 18.09 18.09C16.84 19.36 15.83 20.84 15.09 22.54C14.36 24.24 14 26.06 14 28Z";
// Cursor's cube, from its brand assets (cursor.com/brand, CUBE_2D).
const CURSOR =
  "M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z";
// GitHub's mark, from its logo files (brand.github.com, GitHub_Invertocat). GitHub retired
// Copilot's own icon in 2025, and lets this one show that a project works with GitHub.
const GITHUB =
  "M41.44 69.38C28.81 67.85 19.91 58.76 19.91 46.99C19.91 42.21 21.63 37.04 24.5 33.59C23.26 30.43 23.45 23.73 24.88 20.96C28.71 20.48 33.88 22.49 36.94 25.27C40.58 24.12 44.41 23.54 49.1 23.54C53.79 23.54 57.61 24.12 61.06 25.17C64.03 22.49 69.29 20.48 73.12 20.96C74.46 23.54 74.65 30.24 73.4 33.5C76.47 37.13 78.09 42.01 78.09 46.99C78.09 58.76 69.19 67.66 56.37 69.29C59.62 71.39 61.82 75.99 61.82 81.25L61.82 91.21C61.82 94.08 64.22 95.7 67.09 94.55C84.41 87.95 98 70.63 98 49.19C98 22.11 75.99 0 48.9 0C21.82 0 0 22.11 0 49.19C0 70.44 13.49 88.05 31.68 94.65C34.26 95.61 36.75 93.88 36.75 91.3L36.75 83.64C35.41 84.22 33.69 84.6 32.16 84.6C25.84 84.6 22.11 81.16 19.43 74.74C18.38 72.16 17.23 70.63 15.03 70.34C13.88 70.25 13.49 69.77 13.49 69.19C13.49 68.04 15.41 67.18 17.32 67.18C20.1 67.18 22.49 68.91 24.98 72.45C26.89 75.22 28.9 76.47 31.29 76.47C33.69 76.47 35.22 75.61 37.42 73.4C39.05 71.78 40.29 70.34 41.44 69.38Z";

// Drawn once and reused: its eleven blurs are too heavy to draw on every chat row.
const ANTIGRAVITY = `data:image/svg+xml,${encodeURIComponent(antigravity)}`;

export function EngineMark({ provider, size }: { provider: string; size: number }) {
  if (provider === "claude" || provider === "codex") {
    const claude = provider === "claude";
    return (
      <svg
        className="fr-mark"
        width={size}
        height={size}
        viewBox={claude ? "0 0 37 37" : "0 0 24 24"}
        aria-hidden="true"
      >
        <path d={claude ? CLAUDE : OPENAI} fill={claude ? "#d97757" : "currentColor"} />
      </svg>
    );
  }
  if (provider === "gemini") return <GeminiMark size={size} />;
  if (provider === "antigravity") {
    return <img className="fr-mark" src={ANTIGRAVITY} width={size} height={size} alt="" />;
  }
  if (provider === "opencode") return <OpenCodeMark size={size} />;
  if (provider === "cursor" || provider === "copilot") {
    const cursor = provider === "cursor";
    return (
      <svg
        className="fr-mark"
        width={size}
        height={size}
        viewBox={cursor ? "-86.64 -53.95 640 640" : "-11 -12 120 120"}
        aria-hidden="true"
      >
        <path className={cursor ? "mk-cursor" : "mk-github"} d={cursor ? CURSOR : GITHUB} />
      </svg>
    );
  }
  return (
    <span className="fr-mark" style={{ width: size, height: size }} aria-hidden="true">
      <Icon name="term" />
    </span>
  );
}

/** An id for this instance's gradient, so several marks on a page never share one. */
function useSvgId(): string {
  return `m${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

/** Google's sparkle with its gradient: the 28 unit mark inside a 36 unit box, as the others sit. */
function GeminiMark({ size }: { size: number }) {
  const id = useSvgId();
  return (
    <svg className="fr-mark" width={size} height={size} viewBox="-4 -4 36 36" aria-hidden="true">
      <defs>
        <linearGradient
          id={id}
          gradientUnits="userSpaceOnUse"
          x1="2.78"
          y1="11.38"
          x2="31.01"
          y2="20.93"
        >
          <stop offset="0.07" stopColor="#9168C0" />
          <stop offset="0.34" stopColor="#5684D1" />
          <stop offset="0.67" stopColor="#1BA1E3" />
        </linearGradient>
      </defs>
      <path d={GEMINI} fill={`url(#${id})`} />
    </svg>
  );
}

/** OpenCode's logo (opencode.ai/brand): 4 by 5 strokes, each on whole pixels of a Retina screen. */
function OpenCodeMark({ size }: { size: number }) {
  const stroke = Math.round(size / 3) / 2;
  const left = Math.floor(size - 4 * stroke) / 2;
  const top = Math.floor(size - 5 * stroke) / 2;
  return (
    <svg
      className="fr-mark"
      width={size}
      height={size}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      aria-hidden="true"
    >
      <g transform={`translate(${String(left)} ${String(top)}) scale(${String(stroke)})`}>
        <path className="mk-shade" d="M1 2H3V4H1Z" />
        <path className="mk-ink" d="M0 0H4V5H0ZM1 1V4H3V1Z" fillRule="evenodd" />
      </g>
    </svg>
  );
}
