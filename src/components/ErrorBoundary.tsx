import React from 'react';
import { ShieldAlert } from 'lucide-react';
import { PixelAccentStrip } from './PixelAssets';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let message = 'Something went wrong while syncing your LinkGuard workspace.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error) {
        message = parsed.error.includes('Missing or insufficient permissions')
          ? 'Your account does not have permission to access this data.'
          : String(parsed.error);
      }
    } catch {
      if (error.message) message = error.message;
    }
    return { hasError: true, message };
  }

  componentDidCatch(error: Error) {
    console.error('LinkGuard ErrorBoundary caught:', error);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen lg-grid-bg flex items-center justify-center p-6">
        <div className="max-w-md w-full border border-slate-950 dark:border-slate-600 bg-white dark:bg-[#0F172A] shadow-[6px_6px_0px_#F43F5E]">
          <div className="p-6 space-y-3">
            <div className="inline-flex items-center gap-2 font-mono text-xs font-bold uppercase text-rose-600 dark:text-rose-400">
              <ShieldAlert className="w-4 h-4" />
              Workspace Error
            </div>
            <h1 className="text-xl font-extrabold text-slate-950 dark:text-white">
              Unable to complete that action
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-2 bg-slate-950 dark:bg-sky-500 text-white dark:text-slate-950 font-mono text-xs font-bold uppercase px-4 py-2 cursor-pointer hover:bg-indigo-600 transition-colors"
            >
              Try Again
            </button>
          </div>
          <PixelAccentStrip height={8} />
        </div>
      </div>
    );
  }
}
