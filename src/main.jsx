import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './index.css';

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, retryKey: 0 };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error) {
    console.error('UI Error Caught:', error);
    // Pemulihan otomatis 1x bila ekstensi browser (Translate / Password Manager) mengubah DOM saat transisi halaman
    if (this.state.retryKey < 1) {
      setTimeout(() => {
        this.setState((prev) => ({ hasError: false, retryKey: prev.retryKey + 1 }));
      }, 30);
    }
  }

  render() {
    if (this.state.hasError && this.state.retryKey >= 1) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: '#f2f3f0',
          }}
        >
          <div
            style={{
              maxWidth: 380,
              width: '100%',
              background: '#fff',
              border: '1px solid #d9dad5',
              borderRadius: 6,
              padding: 24,
              textAlign: 'center',
            }}
          >
            <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 8 }}>
              Memuat Ulang Tampilan
            </div>
            <div style={{ color: '#6a6f6c', fontSize: 13.5, marginBottom: 16 }}>
              Terjadi gangguan sinkronisasi tampilan. Klik tombol di bawah untuk melanjutkan.
            </div>
            <button
              type="button"
              className="btn btn-block"
              onClick={() => window.location.reload()}
            >
              Muat Ulang Sekarang
            </button>
          </div>
        </div>
      );
    }

    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>
);
