import React from 'react';
import { Eye, EyeOff, RefreshCw } from 'lucide-react';
import MulyonoSackLogo from './MulyonoSackLogo.jsx';

export default function LoginView({
  viewMode,
  setViewMode,
  loginId,
  setLoginId,
  loginPassword,
  setLoginPassword,
  showPass,
  setShowPass,
  rememberSession,
  setRememberSession,
  loginError,
  setLoginError,
  isLoggingIn = false,
  handleLoginSubmit,
}) {
  const isStaffMode = viewMode === 'login-staff';

  return (
    <div className="login-page">
      <div className="login-box">
        <div className="login-brand">
          <MulyonoSackLogo size={44} />
          <div>
            <div className="login-brand-name">Toko Sembako H. Mulyono</div>
            <div className="login-brand-sub">Catatan stok &amp; gudang</div>
          </div>
        </div>

        <div className="login-tabs">
          <button
            type="button"
            className={!isStaffMode ? 'active' : ''}
            onClick={() => {
              setViewMode('login-admin');
              setLoginError('');
            }}
          >
            Admin
          </button>
          <button
            type="button"
            className={isStaffMode ? 'active' : ''}
            onClick={() => {
              setViewMode('login-staff');
              setLoginError('');
            }}
          >
            Pegawai
          </button>
        </div>

        <form onSubmit={(e) => handleLoginSubmit(e, viewMode)}>
          {loginError && <div className="alert alert-error">{loginError}</div>}

          <div className="form-group">
            <label className="form-label" htmlFor="login-id">
              {isStaffMode ? 'ID pegawai / username / no. WA' : 'Username / no. WA'}
            </label>
            <input
              id="login-id"
              className="field"
              type="text"
              autoComplete="username"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
              autoFocus
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="login-pass">
              Kata sandi
            </label>
            <div className="password-wrap">
              <input
                id="login-pass"
                className="field"
                type={showPass ? 'text' : 'password'}
                autoComplete="current-password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
              />
              <button
                type="button"
                className="password-toggle"
                onClick={() => setShowPass(!showPass)}
                title={showPass ? 'Sembunyikan' : 'Tampilkan'}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <label className="remember-label">
            <input
              type="checkbox"
              checked={rememberSession}
              onChange={(e) => setRememberSession(e.target.checked)}
            />
            <span>Ingat saya</span>
          </label>

          <button
            type="submit"
            className="btn btn-block"
            disabled={isLoggingIn}
            style={{ opacity: isLoggingIn ? 0.78 : 1 }}
          >
            {isLoggingIn ? (
              <>
                <RefreshCw size={15} className="spin-anim" />
                <span>Sedang masuk...</span>
              </>
            ) : (
              'Masuk'
            )}
          </button>
        </form>

        <div className="login-help">Lupa kata sandi? Hubungi H. Mulyono.</div>
      </div>
      <div className="login-foot">&copy; 2026 Toko Agen Sembako H. Mulyono</div>
    </div>
  );
}
