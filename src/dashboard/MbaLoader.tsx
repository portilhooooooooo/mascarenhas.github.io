import './mbaLoader.css';

type MbaLoaderVariant = 'block' | 'overlay' | 'inline';

/**
 * Carregamento institucional do workspace: uma folha cujas linhas são
 * "redigidas" em cobre, em sequência. Superfície sólida — sem translucidez,
 * desfoque ou gradiente. Cores vêm dos tokens, então Sol e Lua funcionam.
 */
export function MbaLoader({
  label = 'Carregando',
  detail,
  variant = 'block',
  className = '',
}: {
  label?: string;
  detail?: string;
  variant?: MbaLoaderVariant;
  className?: string;
}) {
  return <div
    className={['mba-loader', `mba-loader--${variant}`, className].filter(Boolean).join(' ')}
    role="status" aria-live="polite">
    <svg className="mba-loader-folio" viewBox="0 0 40 48" aria-hidden="true">
      <path className="mba-loader-sheet" d="M8 4.5h18l7.5 7.5v30a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-35.5a2 2 0 0 1 2-2Z"/>
      <path className="mba-loader-fold" d="M26 4.5V10a2 2 0 0 0 2 2h5.5"/>
      {[[17, 27], [23, 28], [29, 25], [35, 20]].map(([y, x2], index) => <g key={y}>
        <line className="mba-loader-track" x1="12" x2={x2} y1={y} y2={y}/>
        <line className={`mba-loader-ink mba-loader-ink-${index + 1}`} x1="12" x2={x2} y1={y} y2={y} pathLength={1}/>
      </g>)}
    </svg>
    {variant === 'inline'
      ? <span className="mba-loader-label">{label}</span>
      : <div className="mba-loader-copy">
          <strong className="mba-loader-label">{label}</strong>
          {detail ? <span className="mba-loader-detail">{detail}</span> : null}
        </div>}
  </div>;
}
