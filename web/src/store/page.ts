/**
 * The page itself, behind one object so tests can watch it: in a test's VM context jsdom's
 * own `location` cannot be replaced (B177.0.1).
 */
export const page = {
  reload(): void {
    window.location.reload();
  },
};
