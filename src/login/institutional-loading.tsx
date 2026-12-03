import { useEffect, useState } from 'react';

/** Full-screen loading shared by the Microsoft sign-in redirect and the portfolio-switch reload. */
export const STATUS_STEP_MS = 1200;

type LoadingContext = { portfolioSwitch: boolean; portfolioLabel: string };

/** auth.js consumes the portfolio-switch marker before React mounts and exposes it here. */
function readContext(): LoadingContext {
  const current = (window as Window & { MBA_INSTITUTIONAL_LOADING?: Partial<LoadingContext> }).MBA_INSTITUTIONAL_LOADING;
  return {
    portfolioSwitch: current?.portfolioSwitch === true,
    portfolioLabel: typeof current?.portfolioLabel === 'string' ? current.portfolioLabel : '',
  };
}

function statusLines({ portfolioSwitch, portfolioLabel }: LoadingContext): [string, string] {
  if (portfolioSwitch) {
    return [
      portfolioLabel ? `Abrindo ${portfolioLabel}` : 'Trocando de carteira',
      'Carregando os dados da carteira',
    ];
  }
  return ['Validando seu acesso', 'Preparando seu espaço'];
}

export function InstitutionalLoading({ visible }: { visible: boolean }) {
  const [context] = useState(readContext);
  const [step, setStep] = useState(0);
  const lines = statusLines(context);

  useEffect(() => {
    if (!visible) { setStep(0); return; }
    const timer = window.setTimeout(() => setStep(1), STATUS_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [visible]);

  return (
    <div className={'mba-auth-transition' + (visible ? ' is-visible' : '')}
      role="status" aria-live="polite" aria-hidden={!visible}
      data-testid="auth-transition" data-loading-context={context.portfolioSwitch ? 'portfolio' : 'login'}>
      {visible ? <div className="mba-loading">
        <div className="mba-loading-brand">
          <strong>Mascarenhas Barbosa</strong>
          <small>BACKOFFICE</small>
        </div>
        <div className="mba-loading-center">
          <div className="mba-loading-mark" aria-hidden="true">
            <svg viewBox="2 2 86 49" fill="#B97A58" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true">
              <path d="M4.5 3H14.5L22 12.5L17 19.5Z" />
              <path d="M3 43L30 4.8L45.3 23.2L59.3 4.8L64 12.5L45.3 40L30 21.4L17.2 40.5Q24 45 31.3 40.5L25 32L30 24.5L44.7 43Q24 57.2 3 43Z" />
              <path d="M45.8 43L73.1 3H84L59.6 40.5Q66.7 45 74 40.5L67.7 31L73 24L86.5 43Q66 57.2 45.8 43Z" />
            </svg>
          </div>
          <div className="mba-loading-status-slot">
            <p key={step} className={'mba-loading-status' + (step === 0 ? ' is-first' : '')}>{lines[step]}</p>
          </div>
        </div>
      </div> : null}
    </div>
  );
}
