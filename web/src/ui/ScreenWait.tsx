import { Component, type ReactNode } from "react";

/** Empty space that says "Loading" only when the wait is long enough to notice. */
export function ScreenWait() {
  return (
    <div className="screen-wait" aria-busy="true">
      <span>Loading</span>
    </div>
  );
}

interface GuardProps {
  // A failed load; anything else is the screen's own error, left to the page.
  isLoadError: (error: Error) => boolean;
  children?: ReactNode;
}

/** Offers a reload when a screen's code is gone, as after an update of the daemon. */
export class LoadGuard extends Component<GuardProps, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!this.props.isLoadError(error)) throw error;
    return (
      <div className="screen-wait failed" role="alert">
        <span>This part of Nest could not load.</span>
        <button
          className="b"
          onClick={() => {
            window.location.reload();
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}
