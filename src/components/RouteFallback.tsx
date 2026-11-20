import { Component, type ErrorInfo, type ReactNode } from "react";

// Shown while a route's code chunk downloads. Fades in after a short delay so
// fast loads never flash a spinner.
export const RouteFallback = () => (
  <div
    role="status"
    aria-live="polite"
    className="flex min-h-screen items-center justify-center bg-background animate-in fade-in fill-mode-both delay-300 duration-300"
  >
    <div className="h-8 w-8 rounded-full border-2 border-muted-foreground/30 border-t-primary motion-safe:animate-spin" />
    <span className="sr-only">Loading page…</span>
  </div>
);

type BoundaryState = { failed: boolean };

// Catches a route chunk that still fails after lazyWithRetry's one reload, so
// the visitor sees a way out instead of a blank page. Navigating elsewhere
// (a new resetKey) clears the error.
type BoundaryProps = { children: ReactNode; resetKey: string };

export class RouteErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  componentDidUpdate(prev: BoundaryProps) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Route failed to render", error, info.componentStack);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" className="flex min-h-screen flex-col items-center justify-center gap-4 bg-background px-4 text-center">
        <h1 className="font-heading text-2xl font-semibold">This page couldn't load</h1>
        <p className="max-w-sm text-muted-foreground">Check your connection and try again.</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="rounded-md bg-primary px-5 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
        >
          Reload page
        </button>
      </div>
    );
  }
}
