import { Component, type ErrorInfo, type ReactNode } from 'react';
import { reportError } from './monitoring';

export class ErrorBoundary extends Component<{ children: ReactNode; resetKey?: string }, { failed: boolean; key?: string }> {
  state = { failed: false, key: this.props.resetKey };

  static getDerivedStateFromError() { return { failed: true }; }

  static getDerivedStateFromProps(props: { resetKey?: string }, state: { key?: string }) {
    return props.resetKey !== state.key ? { failed: false, key: props.resetKey } : null;
  }

  componentDidCatch(error: Error, info: ErrorInfo) { reportError(error, info.componentStack ?? undefined); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="bookplate mx-auto my-12 max-w-md p-8 text-center" role="alert">
        <h1 className="text-3xl">Something went amiss</h1>
        <p className="mt-2 text-sm text-muted">This page stopped unexpectedly. Saved work is safe, and unsaved manuscript changes are kept on this device.</p>
        <button type="button" className="btn relative z-[1] mt-5" onClick={() => window.location.reload()}>Reload</button>
      </div>
    );
  }
}
