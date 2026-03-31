// components/TopBar.tsx
import { useUtcClock } from '../hooks/useUtcClock'
import type { Camera, ScrapeProgress } from '../types'
import type { ScrapeState } from '../hooks/useScrape'

interface Props {
  cameras: Camera[]
  progress: ScrapeProgress | null
  state: ScrapeState
  autoPreview: boolean
  onAutoPreviewToggle: () => void
  onRescrape: () => void
  // AI props — only passed when AI is enabled
  aiEnabled?: boolean
  onBulkAnalyze?: () => void
}

export function TopBar({
  cameras,
  progress,
  state,
  autoPreview,
  onAutoPreviewToggle,
  onRescrape,
  aiEnabled = false,
  onBulkAnalyze,
}: Props) {
  const clock = useUtcClock()

  const online = cameras.filter((c) => c.stream_url).length
  const countries = new Set(cameras.map((c) => c.country_code).filter(Boolean)).size

  return (
    <header style={styles.bar}>
      {/* Logo */}
      <div style={styles.logo}>
        ARGUS
        <span style={styles.logoSub}>AUTOMATED REGISTRY OF GLOBAL USER-ACCESSIBLE STREAMS</span>
      </div>

      <div style={styles.divider} />

      {/* Live counters */}
      <div style={styles.cluster}>
        <StatusItem dot="green" label="FEEDS" value={cameras.length} />
        <StatusItem dot="amber" label="W/STREAM" value={online} />
        <StatusItem dot="accent" label="COUNTRIES" value={countries} />
      </div>

      <div style={styles.divider} />

      {/* Scrape state */}
      <div style={styles.cluster}>
        {state === 'running' && !progress && (
          <span style={{ ...styles.chip, color: 'var(--amber)' }}>
            ● CONNECTING<span className="blink">_</span>
          </span>
        )}
        {state === 'running' && progress && (
          <span style={{ ...styles.chip, color: 'var(--amber)' }}>
            ● SCRAPING {progress.current_country_code ?? '...'} &nbsp;
            {progress.completed_countries}/{progress.total_countries}
          </span>
        )}
        {state === 'done' && (
          <span style={{ ...styles.chip, color: 'var(--green)' }}>
            ● INDEXED
          </span>
        )}
        {state === 'error' && (
          <span style={{ ...styles.chip, color: 'var(--red)' }}>
            ● ERROR
          </span>
        )}
      </div>

      {/* Right actions */}
      <div style={styles.right}>
        {/* Auto-preview toggle */}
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
          title="Auto-preview: automatically enable stream when selecting a camera"
        >
          AUTO-PREVIEW {autoPreview ? 'ON' : 'OFF'}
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
          {state === 'running' ? '■ SCANNING' : '↺ RESCRAPE'}
        </button>
        {/* BULK ANALYZE — only shown when AI is enabled and cameras exist */}
        {aiEnabled && cameras.length > 0 && (
          <>
            <div style={styles.divider} />
            <button
              type="button"
              className="hud-btn"
              style={{ ...styles.btn, borderColor: 'var(--accent)', color: 'var(--accent)' }}
              onClick={onBulkAnalyze}
            >
              ⬡ BULK ANALYZE
            </button>
          </>
        )}
        <div style={styles.divider} />
        <div style={styles.clock}>{clock}</div>
      </div>
    </header>
  )
}

function StatusItem({
  dot,
  label,
  value,
}: {
  dot: 'green' | 'amber' | 'accent'
  label: string
  value: number
}) {
  const dotColor =
    dot === 'green'
      ? 'var(--green)'
      : dot === 'amber'
      ? 'var(--amber)'
      : 'var(--accent)'

  return (
    <div style={styles.statusItem}>
      <div
        style={{
          ...styles.dot,
          background: dotColor,
          boxShadow: `0 0 8px ${dotColor}`,
          animationDelay: dot === 'amber' ? '0.5s' : dot === 'accent' ? '1s' : '0s',
        }}
      />
      <span style={styles.label}>
        {label}&nbsp;<span style={styles.val}>{value}</span>
      </span>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    gridColumn: '1 / -1',
    background: 'var(--bg-panel)',
    borderBottom: '1px solid var(--border-lit)',
    display: 'flex', alignItems: 'center',
    padding: '0 16px', gap: 24,
    position: 'relative', overflow: 'hidden',
    flexShrink: 0,
  },
  logo: {
    fontFamily: 'var(--font-hud)', fontWeight: 900,
    fontSize: 14, letterSpacing: 6,
    color: 'var(--accent)', textShadow: '0 0 20px var(--accent)',
    whiteSpace: 'nowrap', display: 'flex', flexDirection: 'column',
  },
  logoSub: {
    fontFamily: 'var(--font-mono)', fontWeight: 400,
    fontSize: 7, letterSpacing: 2,
    color: 'var(--text-sec)', marginTop: -3,
  },
  divider: { width: 1, height: 22, background: 'var(--border-lit)', flexShrink: 0 },
  cluster: { display: 'flex', alignItems: 'center', gap: 16 },
  statusItem: { display: 'flex', alignItems: 'center', gap: 6 },
  dot: {
    width: 6, height: 6, borderRadius: '50%',
    animation: 'pulse-dot 2s ease-in-out infinite',
  },
  label: { fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-sec)', letterSpacing: 1 },
  val: { color: 'var(--text-pri)', fontWeight: 'bold' },
  chip: { fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: 2 },
  right: { marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 16 },
  btn: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '4px 10px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  clock: { fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--accent)', letterSpacing: 2 },
}
