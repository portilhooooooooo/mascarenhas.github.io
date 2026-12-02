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
        <div className="mba-loading-mark" aria-hidden="true">
          <img src="/favicon-copper.svg?v=20261116-cobre" alt="" />
        </div>
        <div className="mba-loading-brand">
          <strong>Mascarenhas Barbosa</strong>
          <small>CENTRAL DE PRODUTOS</small>
        </div>
        <div className="mba-loading-track" aria-hidden="true"><span /></div>
        <p key={step} className={'mba-loading-status' + (step === 0 ? ' is-first' : '')}>{lines[step]}</p>
      </div> : null}
    </div>
  );
}
