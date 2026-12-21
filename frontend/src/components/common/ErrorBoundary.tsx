// The crash screen: shown when a screen throws while drawing. New look since 18 Dec 2026 (old look task 3): design
// tokens only, and plain elements rather than shared HMS parts, so the crash screen cannot itself fail because of a
// broken shared part. Same words and the same three ways out: Reload, Home, Re-login.
import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, LogIn, Home } from 'lucide-react';
import { T } from '../../styles/tokens';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

const BTN: React.CSSProperties = {
  height: T['control-h'], padding: `0 ${T['sp-4']}`, borderRadius: T['r-control'], fontSize: T['fs-md'], fontWeight: 600,
  fontFamily: T['font-ui'], cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px',
};

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('North Hospital HMS Uncaught Error caught by ErrorBoundary:', error, errorInfo);
    this.setState({ error, errorInfo });
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetSession = () => {
    try {
      localStorage.removeItem('token');
      localStorage.removeItem('user');
    } catch {
      // Ignore
    }
    window.location.href = '/login';
  };

  private handleGoHome = () => {
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      return (
        <main role="alert" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: T['sp-6'], background: T.page, fontFamily: T['font-ui'], color: T.text }}>
          <section style={{ width: '100%', maxWidth: '520px', background: T.surface, border: `1px solid ${T['border-card']}`, borderRadius: T['r-lg'], boxShadow: T['sh-1'], padding: T['sp-6'], textAlign: 'center' }}>
            <div aria-hidden="true" style={{ display: 'inline-flex', padding: T['sp-3'], borderRadius: T['r-lg'], background: T['st-danger-bg'], border: `1px solid ${T['st-danger-border']}`, marginBottom: T['sp-4'] }}>
              <AlertTriangle size={32} color={T['st-danger-text']} />
            </div>

            <h1 style={{ margin: 0, fontSize: T['fs-xl'], fontWeight: 700, color: T['text-strong'] }}>
              Clinical workspace encountered an issue
            </h1>

            <p style={{ margin: `${T['sp-2']} 0 ${T['sp-5']}`, color: T['text-secondary'], lineHeight: 1.5 }}>
              The current screen ran into an unexpected error. Your clinical data stored in the hospital registry has been preserved.
            </p>

            {this.state.error && (
              <div style={{ background: T['surface-subtle'], border: `1px solid ${T['border-card']}`, borderRadius: T['r-md'], padding: `${T['sp-3']} ${T['sp-4']}`, fontSize: T['fs-sm'], color: T['st-danger-text'], textAlign: 'left', marginBottom: T['sp-5'], fontFamily: T['font-mono'], overflowX: 'auto', maxHeight: '120px' }}>
                {this.state.error.name}: {this.state.error.message}
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: T['sp-3'] }}>
              <button type="button" onClick={this.handleReload} style={{ ...BTN, width: '100%', background: T.primary, color: T['on-primary'], border: `1px solid ${T.primary}` }}>
                <RefreshCw size={16} aria-hidden="true" />
                <span>Reload workspace</span>
              </button>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: T['sp-3'] }}>
                <button type="button" onClick={this.handleGoHome} style={{ ...BTN, background: T.surface, color: T.text, border: `1px solid ${T['border-field']}` }}>
                  <Home size={16} aria-hidden="true" /> Home
                </button>

                <button type="button" onClick={this.handleResetSession} style={{ ...BTN, background: T.surface, color: T['st-danger-text'], border: `1px solid ${T['st-danger-border']}` }}>
                  <LogIn size={16} aria-hidden="true" /> Re-login
                </button>
              </div>
            </div>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
