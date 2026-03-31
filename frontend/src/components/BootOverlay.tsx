// components/BootOverlay.tsx
// Shown on first load. Displays source selection, a live system log driven
// by actual backend events, a progress bar, and an entry button gated on
// scan progress.

import { useEffect, useRef, useState } from 'react'
import type { ScrapeProgress, Source, ScrapeSourceConfig } from '../types'
import type { ScrapeState } from '../hooks/useScrape'

interface Props {
  progress: ScrapeProgress | null
  state: ScrapeState
  errorMsg: string | null
  initialized: boolean
  sources: Source[]
  onEnter: () => void
  onBegin: (configs: ScrapeSourceConfig[]) => void
}

export function BootOverlay({ progress, state, errorMsg, initialized, sources, onEnter, onBegin }: Props) {
  const logRef = useRef<HTMLDivElement>(null)
  // Tracks whether the "N countries queued" header line has been emitted for
  // the current scan so it only appears once even as progress events stream in.
  const firstRunningEventRef = useRef(true)
  // True once we're in "live" mode: either a new scan was started via handleBegin,
  // or the mount probe found an in-progress scan and we reconnected via SSE.
  // Used to gate terminal-state log entries (done/error) in the progress effect so
  // they only fire for real SSE events — not for probe-set state on page refresh.
  const isLiveRef = useRef(false)
  // Tracks the last source ID we logged a "switching to" line for, so we only
  // log it once per source transition.
  const lastLoggedSourceRef = useRef<string | null>(null)

  // Source selection state — initialized to all available+enabled_default sources
  // once the sources prop arrives.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())

  // When sources load, pre-select all that are available and enabled by default.
  useEffect(() => {
    if (sources.length === 0) return
    setSelectedIds(new Set(sources.filter(s => s.available && s.enabled_default).map(s => s.id)))
  }, [sources])

  function appendLog(cls: string, text: string) {
    if (!logRef.current) return
    const el = document.createElement('div')
    el.className = `log-line log-${cls}`
    el.textContent = text
    logRef.current.appendChild(el)
    logRef.current.scrollTop = logRef.current.scrollHeight
  }

  // Mount: emit the one line that is unconditionally true, and reset state.
  useEffect(() => {
    if (logRef.current) {
      logRef.current.textContent = ''
      logRef.current.scrollTop = 0
    }
    firstRunningEventRef.current = true
    isLiveRef.current = false
    lastLoggedSourceRef.current = null
    appendLog('info', '> ARGUS v1.0.0 initializing...')
  }, [])

  // Probe result: log the real backend state once the mount probe resolves.
  useEffect(() => {
    if (!initialized) return
    if (state === 'idle') {
      appendLog('ok', '> Backend online — awaiting scan command.')
    } else if (state === 'running') {
      isLiveRef.current = true
      appendLog('info', '> Active scan detected — reconnecting...')
    } else if (state === 'done' && progress) {
      appendLog('ok', `> Scan complete — ${progress.total_cameras} cameras indexed.`)
    } else if (state === 'error') {
      appendLog('warn', '> Previous scan failed — ready for new scan.')
    }
  }, [initialized]) // eslint-disable-line react-hooks/exhaustive-deps

  // SSE progress: log each real event emitted by the backend.
  useEffect(() => {
    if (!progress) return
    if (progress.status === 'running') {
      // Log source transition once per source
      if (
        progress.current_source_id &&
        progress.current_source_id !== lastLoggedSourceRef.current
      ) {
        lastLoggedSourceRef.current = progress.current_source_id
        if (progress.sources_total > 1) {
          appendLog('info', `> Source ${progress.sources_completed + 1}/${progress.sources_total}: ${progress.current_source_name ?? progress.current_source_id}`)
        }
        firstRunningEventRef.current = true
      }
      if (firstRunningEventRef.current && progress.total_countries > 0) {
        appendLog('ok', `> Country index acquired — ${progress.total_countries} countries queued.`)
        firstRunningEventRef.current = false
      }
      if (progress.current_country_name) {
        appendLog('info', `> Scanning ${progress.current_country_name} (${progress.current_country_code})...`)
      }
    } else if (progress.status === 'done' && isLiveRef.current) {
      appendLog('ok', `> Scan complete — ${progress.total_cameras} cameras indexed [OK]`)
    } else if (progress.status === 'error' && isLiveRef.current) {
      appendLog('warn', `> Scan error — ${progress.error ?? 'unknown error'}`)
    }
  }, [progress])

  // Intercept begin to log the connection attempt and arm live-mode logging.
  const handleBegin = () => {
    firstRunningEventRef.current = true
    isLiveRef.current = true
    lastLoggedSourceRef.current = null
    const ids = Array.from(selectedIds)
    appendLog('info', `> Initiating scrape [${ids.join(', ')}]...`)
    onBegin(ids.map(id => ({ id, mode: 'clear' as const })))
  }

  const toggleSource = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }

  const pct = progress
    ? progress.total_countries > 0
      ? Math.round((progress.completed_countries / progress.total_countries) * 100)
      : 0
    : 0

  const canEnter = state === 'running' || state === 'done' || state === 'error'
  const canBegin = state === 'idle'

  // Source selection shown when idle (or error with no data) and after probe.
  const showSources = canBegin && initialized && sources.length > 0

  // Dynamic progress label
  const sourceName = progress?.current_source_name?.toUpperCase() ?? 'SOURCE'
  const progressLabel = state === 'idle'
    ? 'READY'
    : state === 'error'
    ? 'ERROR'
    : state === 'done'
    ? 'COMPLETE'
    : `SCRAPING ${sourceName} — ${progress?.current_country_code ?? '...'}`

  const showSourceCounter = (progress?.sources_total ?? 0) > 1

  return (
    <div style={styles.overlay}>
      <div style={styles.logo}>ARGUS</div>
      <div style={styles.sub}>
        AUTOMATED REGISTRY OF GLOBAL<br />USER-ACCESSIBLE STREAMS
      </div>

      {/* Source selection panel — only visible before scraping begins */}
      {showSources && (
        <div style={styles.sourceBox}>
          <div style={styles.sourceLabel}>SOURCES</div>
          {sources.map(source => (
            <div
              key={source.id}
              style={{
                ...styles.sourceRow,
                opacity: source.available ? 1 : 0.4,
              }}
            >
              <input
                type="checkbox"
                id={`src-${source.id}`}
                checked={selectedIds.has(source.id)}
                disabled={!source.available}
                onChange={() => source.available && toggleSource(source.id)}
                style={styles.sourceCheck}
              />
              <label htmlFor={`src-${source.id}`} style={styles.sourceInfo}>
                <span style={styles.sourceName}>{source.name}</span>
                <span style={styles.sourceDesc}>{source.description}</span>
              </label>
              {!source.available && (
                <span style={styles.missingCreds}>
                  MISSING CREDS
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {/* System log */}
      <div style={styles.logBox}>
        <div style={styles.logLabel}>SYSTEM LOG</div>
        <div ref={logRef} style={styles.logInner} />
      </div>

      {/* Progress bar */}
      <div style={styles.progressWrap}>
        <div style={styles.progressLabel}>
          <span>{progressLabel}</span>
          <span style={{ color: 'var(--accent)' }}>
            {state === 'running' ? `${pct}%` : state === 'done' ? '100%' : ''}
          </span>
        </div>
        <div style={styles.progressBar}>
          <div
            style={{
              ...styles.progressFill,
              width: state === 'done' ? '100%' : `${pct}%`,
            }}
          />
        </div>
        {progress && (
          <div style={styles.progressSub}>
            {progress.total_cameras} CAMERAS INDEXED
            {showSourceCounter && (
              <> &nbsp;|&nbsp; SOURCE {progress.sources_completed + 1}/{progress.sources_total}</>
            )}
            &nbsp;|&nbsp; {progress.completed_countries}/{progress.total_countries} COUNTRIES
          </div>
        )}
      </div>

      {errorMsg && (
        <div style={{ ...styles.sub, color: 'var(--red)', marginTop: 8 }}>
          ⚠ {errorMsg}
        </div>
      )}

      {/* Action buttons */}
      <div style={styles.btnRow}>
        {canBegin && (
          <button
            type="button"
            className="hud-btn"
            style={selectedIds.size === 0 ? { ...styles.btn, ...styles.btnDisabled } : styles.btn}
            disabled={selectedIds.size === 0}
            onClick={handleBegin}
          >
            BEGIN SCRAPE →
          </button>
        )}
        {canEnter && (
          <button
            type="button"
            className="hud-btn"
            style={{ ...styles.btn, borderColor: 'var(--accent)', color: 'var(--accent)' }}
            onClick={onEnter}
          >
            ENTER PLATFORM →
          </button>
        )}
      </div>
      <div style={styles.version}>v1.0.0</div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed', inset: 0, zIndex: 2000,
    background: 'rgba(5,6,8,0.97)',
    display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center',
    gap: 20,
  },
  logo: {
    fontFamily: 'var(--font-hud)', fontWeight: 900,
    fontSize: 28, letterSpacing: 10,
    color: 'var(--accent)',
    textShadow: '0 0 40px var(--accent)',
  },
  sub: {
    fontFamily: 'var(--font-mono)', fontSize: 10,
    letterSpacing: 5, color: 'var(--text-sec)',
    textTransform: 'uppercase',
    textAlign: 'center', lineHeight: 1.9,
  },
  sourceBox: {
    width: 'min(520px, calc(100vw - 32px))', background: 'var(--bg-panel)',
    border: '1px solid var(--border-lit)',
    padding: '28px 16px 12px',
    position: 'relative', display: 'flex', flexDirection: 'column', gap: 10,
  },
  sourceLabel: {
    position: 'absolute', top: 8, left: 12,
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 3,
  },
  sourceRow: {
    display: 'flex', alignItems: 'center', gap: 10,
  },
  sourceCheck: {
    accentColor: 'var(--accent)',
    cursor: 'pointer',
    flexShrink: 0,
  },
  sourceInfo: {
    display: 'flex', flexDirection: 'column', gap: 2, flex: 1, cursor: 'pointer',
  },
  sourceName: {
    fontFamily: 'var(--font-mono)', fontSize: 10,
    color: 'var(--text-pri)', letterSpacing: 2,
    textTransform: 'uppercase',
  },
  sourceDesc: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1,
  },
  missingCreds: {
    fontFamily: 'var(--font-mono)', fontSize: 7,
    color: 'var(--amber)', letterSpacing: 2,
    border: '1px solid var(--amber)',
    padding: '2px 5px',
    flexShrink: 0,
  },
  logBox: {
    width: 'min(520px, calc(100vw - 32px))', background: 'var(--bg-panel)',
    border: '1px solid var(--border-lit)',
    padding: '28px 16px 14px',
    position: 'relative', height: 130, overflow: 'hidden',
  },
  logLabel: {
    position: 'absolute', top: 8, left: 12,
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 3,
  },
  logInner: {
    display: 'flex', flexDirection: 'column', gap: 3,
    height: '100%', overflowY: 'auto',
  },
  progressWrap: { width: 'min(520px, calc(100vw - 32px))' },
  progressLabel: {
    display: 'flex', justifyContent: 'space-between',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-sec)', letterSpacing: 2,
    marginBottom: 6,
  },
  progressBar: {
    height: 3, background: 'var(--bg-surface)',
    border: '1px solid var(--border-lit)',
    position: 'relative', overflow: 'hidden',
  },
  progressFill: {
    position: 'absolute', left: 0, top: 0, bottom: 0,
    background: 'var(--accent)',
    boxShadow: '0 0 10px var(--accent)',
    transition: 'width 0.4s ease',
  },
  progressSub: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 2,
    marginTop: 5,
  },
  btnRow: { display: 'flex', gap: 12, marginTop: 8 },
  btn: {
    background: 'transparent',
    border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)',
    fontFamily: 'var(--font-mono)', fontSize: 10,
    padding: '10px 32px', letterSpacing: 3,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  btnDisabled: {
    opacity: 0.35,
    cursor: 'not-allowed',
  },
  version: {
    position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 3,
  },
  btnLocked: {
    background: 'transparent',
    border: '1px solid var(--border)',
    color: 'var(--text-dim)',
    fontFamily: 'var(--font-mono)', fontSize: 10,
    padding: '10px 32px', letterSpacing: 3,
    cursor: 'not-allowed', textTransform: 'uppercase',
    opacity: 0.45,
  },
}
