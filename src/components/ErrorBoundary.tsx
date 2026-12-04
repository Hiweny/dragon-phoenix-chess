import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error('页面异常：', error);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: '100dvh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 18,
            padding: 24,
            textAlign: 'center',
            color: '#e8e3d6',
          }}
        >
          <div style={{ fontSize: 40, fontFamily: 'serif', color: '#c9a961' }}>弈</div>
          <div style={{ fontSize: 16 }}>页面出了点小问题</div>
          <div style={{ fontSize: 12, opacity: 0.6, maxWidth: 320, lineHeight: 1.7 }}>
            {String(this.state.error?.message || this.state.error).slice(0, 120)}
          </div>
          <button
            onClick={() => {
              location.href = location.origin + location.pathname;
            }}
            style={{
              marginTop: 8,
              padding: '10px 22px',
              borderRadius: 999,
              border: '1px solid #c9a961',
              color: '#0b1112',
              background: '#c9a961',
              fontSize: 14,
              cursor: 'pointer',
            }}
          >
            重新进入
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
