// components/mobile/MobileTopBar.tsx
// Simplified top bar for mobile. Drops counters and logo subtitle.
// Keeps: ARGUS logo, scrape state chip, UTC clock, rescrape button.

import { useUtcClock } from '../../hooks/useUtcClock'
import type { ScrapeProgress } from '../../types'
import type { ScrapeState } from '../../hooks/useScrape'

interface Props {
  progress: ScrapeProgress | null
  state: ScrapeState
  autoPreview: boolean
  onAutoPreviewToggle: () => void
  onRescrape: () => void
}

export function MobileTopBar({ progress, state, autoPreview, onAutoPreviewToggle, onRescrape }: Props) {
  const clock = useUtcClock()

  return (
    <header style={styles.bar}>
      <div style={styles.logo}>ARGUS</div>

      <div style={styles.middle}>
        {state === 'running' && progress && (
          <span style={{ ...styles.chip, color: 'var(--amber)' }}>
            ● {progress.current_country_code ?? '...'}
            &nbsp;{progress.completed_countries}/{progress.total_countries}
          </span>
        )}
        {state === 'done' && (
          <span style={{ ...styles.chip, color: 'var(--green)' }}>● INDEXED</span>
        )}
        {state === 'error' && (
          <span style={{ ...styles.chip, color: 'var(--red)' }}>● ERROR</span>
        )}
      </div>

      <div style={styles.right}>
        {/* Auto-preview toggle — compact label only */}
        <button
          type="button"
          className="hud-btn"
          style={{
            ...styles.btn,
            ...(autoPreview
              ? { borderColor: 'var(--accent)', color: 'var(--accent)' }
              : {}),
          }}
          onClick={onAutoPreviewToggle}
        >
          {autoPreview ? '▶ AUTO' : '▷ AUTO'}
        </button>
        <div style={styles.divider} />
        <button
          type="button"
          className="hud-btn"
          style={{
            ...styles.btn,
            ...(state === 'running'
              ? { borderColor: 'var(--red)', color: 'var(--red)' }
              : {}),
          }}
          onClick={onRescrape}
          disabled={state === 'running'}
        >
          {state === 'running' ? '■' : '↺'}
        </button>
        <div style={styles.divider} />
        <div style={styles.clock}>{clock}</div>
      </div>
    </header>
  )
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    height: 42,
    background: 'var(--bg-panel)',
    borderBottom: '1px solid var(--border-lit)',
    display: 'flex', alignItems: 'center',
    padding: '0 14px', gap: 12,
    flexShrink: 0,
  },
  logo: {
    fontFamily: 'var(--font-hud)', fontWeight: 900,
    fontSize: 14, letterSpacing: 6,
    color: 'var(--accent)', textShadow: '0 0 20px var(--accent)',
    whiteSpace: 'nowrap',
  },
  middle: {
    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  chip: { fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: 2 },
  right: { display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' },
  divider: { width: 1, height: 18, background: 'var(--border-lit)', flexShrink: 0 },
  btn: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 12, padding: '3px 8px', letterSpacing: 1,
    cursor: 'crosshair',
  },
  clock: { fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--accent)', letterSpacing: 2 },
}
