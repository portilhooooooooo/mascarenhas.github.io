import { StrictMode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { createRoot } from 'react-dom/client';
import './login.css';
import './institutional-loading.css';
import { InstitutionalLoading } from './institutional-loading';

type LoginState = { busy: boolean; error: string | null; status?: string };
type AuthWindow = Window & typeof globalThis & {
  MBA_AUTH?: {
    startMicrosoftLogin?: () => Promise<void> | void;
    getLoginState?: () => LoginState;
  };
};

const VIDEO_SRC = '/assets/mascarenhas-login.mp4?v=20261027-3b74ad84';
const VIDEO_POSTER = '/assets/mascarenhas-login-poster.jpg?v=20261027-3b74ad84';

function transitionIsActive(): boolean {
  return document.body.classList.contains('auth-loading')
    || document.body.classList.contains('auth-validating')
    || document.body.classList.contains('mba-auth-transition-hold');
}

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

// Institutional media from the approved 27 November prototype.
function InstitutionalVideo() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(true);
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (reduced) { video.pause(); return; }
    void video.play().catch(() => { setPaused(true); });
  }, [reduced]);
  const toggle = async () => {
    const video = videoRef.current;
    if (!video || reduced) return;
    if (video.paused) { try { await video.play(); } catch { setPaused(true); } }
    else video.pause();
  };
  return <figure className="bo-login-film" aria-label="Vídeo institucional do Mascarenhas Barbosa">
    <video ref={videoRef} autoPlay={!reduced} muted loop playsInline preload={reduced ? 'none' : 'metadata'}
      poster={VIDEO_POSTER} disablePictureInPicture aria-label="Vídeo institucional"
      onPlay={() => setPaused(false)} onPause={() => setPaused(true)}>
      <source src={VIDEO_SRC} type="video/mp4"/>
    </video>
    {!reduced ? <button className="bo-login-playback" type="button" onClick={() => void toggle()}>{paused ? 'Reproduzir vídeo' : 'Pausar vídeo'}</button> : null}
  </figure>;
}

function LoginPage() {
  const [authState, setAuthState] = useState<LoginState>(() =>
    (window as AuthWindow).MBA_AUTH?.getLoginState?.() || { busy: false, error: null }
  );
  const [validating, setValidating] = useState(transitionIsActive);
  const inFlight = useRef(false);

  useLayoutEffect(() => {
    document.body.dataset.reactLogin = 'true';
    document.getElementById('login-view')?.removeAttribute('hidden');
    const sync = () => setValidating(transitionIsActive());
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    const current = (window as AuthWindow).MBA_AUTH?.getLoginState?.();
    if (current) setAuthState(current);
    sync();
    const handleAuth = (event: Event) => {
      const detail = (event as CustomEvent<LoginState>).detail;
      if (detail) {
        setAuthState(detail);
        if (!detail.busy) inFlight.current = false;
      }
    };
    window.addEventListener('mba:auth-state', handleAuth);
    return () => {
      observer.disconnect();
      window.removeEventListener('mba:auth-state', handleAuth);
      delete document.body.dataset.reactLogin;
    };
  }, []);

  const startMicrosoftLogin = async () => {
    if (authState.busy || inFlight.current) return;
    const start = (window as AuthWindow).MBA_AUTH?.startMicrosoftLogin;
    if (!start) {
      setAuthState({ busy: false, error: 'Não foi possível iniciar o acesso. Atualize a página e tente novamente.' });
      return;
    }
    inFlight.current = true;
    try { await start(); }
    catch {
      inFlight.current = false;
      setAuthState({ busy: false, error: 'Não foi possível iniciar o acesso com Microsoft.' });
    }
  };

  const overlayRoot = document.getElementById('login-transition-root');
  const preparing = authState.busy || validating;
  return <>
    <div className="react-login-view bo-login-page">
      <header className="bo-login-masthead">
        <div className="bo-login-frame"><div className="bo-login-brand">
          <img src="/favicon-copper.svg" alt=""/>
          <span className="bo-login-brand-rule" aria-hidden="true"/>
          <span className="bo-login-brand-name"><strong>Mascarenhas Barbosa</strong><small>Central de Produtos</small></span>
        </div></div>
      </header>
      <main className="bo-login-main">
        <div className="bo-login-frame bo-login-composition">
          <section className="bo-login-access" aria-labelledby="access-title">
            <p className="bo-login-eyebrow">Acesso institucional</p>
            <h1 id="access-title">Backoffice<span aria-hidden="true">.</span></h1>
            <p className="bo-login-description">Acesse sua conta institucional.</p>
            <button className="bo-login-microsoft react-login-corporate" type="button"
              onClick={() => void startMicrosoftLogin()} disabled={preparing} aria-busy={authState.busy}>
              <svg viewBox="0 0 23 23" aria-hidden="true"><rect width="11" height="11" fill="#f25022"/><rect x="12" width="11" height="11" fill="#7fba00"/><rect y="12" width="11" height="11" fill="#00a4ef"/><rect x="12" y="12" width="11" height="11" fill="#ffb900"/></svg>
              {authState.busy ? 'Entrando…' : 'Entrar com Microsoft'}
            </button>
            {authState.error ? <p className="bo-login-status" role="alert">{authState.error}</p> : null}
          </section>
          <InstitutionalVideo/>
        </div>
      </main>
    </div>
    {overlayRoot ? createPortal(<InstitutionalLoading visible={preparing}/>, overlayRoot) : null}
  </>;
}

const mount = document.getElementById('login-view');
if (mount) createRoot(mount).render(<StrictMode><LoginPage/></StrictMode>);
