import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    message: ''
  };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected error occurred.'
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('KinoVault uncaught render error:', error, info.componentStack);
  }

  private handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  private handleReload = () => {
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="kv-error-boundary" role="alert">
          <div className="kv-error-card">
            <div className="kv-error-icon" aria-hidden="true">
              <AlertTriangle size={28} />
            </div>
            <h1>Something went wrong</h1>
            <p>
              KinoVault hit an unexpected snag while rendering this view. Your My List, watch history, and settings are
              safe.
            </p>
            {this.state.message ? <pre className="kv-error-detail">{this.state.message}</pre> : null}
            <div className="kv-error-actions">
              <button type="button" className="nf-play-btn" onClick={this.handleReload}>
                <RefreshCw size={16} />
                Reload KinoVault
              </button>
              <button type="button" className="nf-info-btn" onClick={this.handleReset}>
                <RotateCcw size={16} />
                Try recovering
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
