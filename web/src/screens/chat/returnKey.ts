/**
 * Whether Return adds a line: on a touch screen with no fine pointer and no hover, as a
 * phone's keyboard Return, while the Send button sends. With a mouse or trackpad around,
 * Enter sends, as on the Mac. A hardware keyboard on a phone alone cannot be told apart.
 */
export function returnAddsLine(): boolean {
  const { matchMedia } = window as { matchMedia?: Window["matchMedia"] };
  return matchMedia?.("(any-pointer: fine), (any-hover: hover)").matches === false;
}
