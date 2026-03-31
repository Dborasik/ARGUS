// components/RescrapeModal.tsx
// Modal overlay that lets the user pick sources before kicking off a rescrape.
// Shown when clicking RESCRAPE in the TopBar / MobileTopBar after the first scrape.
// Pre-selects the same sources and modes that were used in the most recent scrape.

import { useState } from 'react'
import type { Source, ScrapeSourceConfig } from '../types'

interface Props {
  sources: Source[]
  lastSourceConfigs: ScrapeSourceConfig[]
  onConfirm: (configs: ScrapeSourceConfig[]) => void
  onCancel: () => void
}

export function RescrapeModal({ sources, lastSourceConfigs, onConfirm, onCancel }: Props) {
  // Pre-select last used IDs; fall back to enabled_default if no prior scrape.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => {
    if (lastSourceConfigs.length > 0) return new Set(lastSourceConfigs.map((c) => c.id))
    return new Set(sources.filter((s) => s.available && s.enabled_default).map((s) => s.id))
  })

  // Per-source mode — default to last used, or "clear" for newly selected sources.
  const [modes, setModes] = useState<Record<string, 'clear' | 'merge'>>(() =>
    Object.fromEntries(lastSourceConfigs.map((c) => [c.id, c.mode]))
  )

  const toggle = (id: string) =>
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const setMode = (id: string, mode: 'clear' | 'merge') =>
    setModes((prev) => ({ ...prev, [id]: mode }))

  const handleConfirm = () => {
    const configs: ScrapeSourceConfig[] = Array.from(selectedIds).map((id) => ({
      id,
      mode: modes[id] ?? 'clear',
    }))
    if (configs.length === 0) return
    onConfirm(configs)
  }

  return (
    <div style={styles.backdrop} onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div style={styles.box}>
        <div style={styles.heading}>
          <div style={styles.title}>RESCRAPE</div>
          <div style={styles.subtitle}>SELECT SOURCES AND SCRAPE MODE</div>
        </div>

        <div style={styles.sourceList}>
          {sources.map((source) => (
            <div
              key={source.id}
              style={{ ...styles.sourceRow, opacity: source.available ? 1 : 0.4 }}
            >
              <input
                type="checkbox"
                id={`rsrc-${source.id}`}
                checked={selectedIds.has(source.id)}
                disabled={!source.available}
                onChange={() => source.available && toggle(source.id)}
                style={styles.check}
              />
              <label htmlFor={`rsrc-${source.id}`} style={styles.info}>
                <span style={styles.name}>{source.name}</span>
                <span style={styles.desc}>{source.description}</span>
              </label>
              {!source.available && (
                <span style={styles.badge}>MISSING CREDS</span>
              )}
              {selectedIds.has(source.id) && source.available && (
                <div style={styles.modeToggle}>
                  {(['clear', 'merge'] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      style={{
                        ...styles.modeBtn,
                        ...((modes[source.id] ?? 'clear') === m ? styles.modeBtnActive : {}),
                      }}
                      onClick={() => setMode(source.id, m)}
                    >
                      {m.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        <div style={styles.actions}>
          <button
            type="button"
            className="hud-btn"
            style={styles.btnCancel}
            onClick={onCancel}
          >
            CANCEL
          </button>
          <button
            type="button"
            className="hud-btn"
            style={{
              ...styles.btnConfirm,
              ...(selectedIds.size === 0
                ? { opacity: 0.35, cursor: 'not-allowed' }
                : {}),
            }}
            disabled={selectedIds.size === 0}
            onClick={handleConfirm}
          >
            ↺ BEGIN RESCRAPE
          </button>
        </div>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 1500,
    background: 'rgba(5,6,8,0.85)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  box: {
    width: 'min(460px, calc(100vw - 32px))',
    background: 'var(--bg-panel)',
    border: '1px solid var(--border-lit)',
    display: 'flex', flexDirection: 'column',
  },
  heading: {
    padding: '16px 16px 12px',
    borderBottom: '1px solid var(--border)',
  },
  title: {
    fontFamily: 'var(--font-hud)', fontSize: 13,
    letterSpacing: 5, color: 'var(--accent)',
    textShadow: '0 0 16px var(--accent)',
  },
  subtitle: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    letterSpacing: 3, color: 'var(--text-dim)',
    marginTop: 4, textTransform: 'uppercase',
  },
  sourceList: {
    padding: '14px 16px',
    display: 'flex', flexDirection: 'column', gap: 10,
  },
  sourceRow: {
    display: 'flex', alignItems: 'center', gap: 10,
  },
  check: {
    accentColor: 'var(--accent)',
    cursor: 'pointer',
    flexShrink: 0,
  },
  info: {
    display: 'flex', flexDirection: 'column', gap: 2, flex: 1, cursor: 'pointer',
  },
  name: {
    fontFamily: 'var(--font-mono)', fontSize: 10,
    color: 'var(--text-pri)', letterSpacing: 2,
    textTransform: 'uppercase',
  },
  desc: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1,
  },
  badge: {
    fontFamily: 'var(--font-mono)', fontSize: 7,
    color: 'var(--amber)', letterSpacing: 2,
    border: '1px solid var(--amber)',
    padding: '2px 5px', flexShrink: 0,
  },
  modeToggle: {
    display: 'flex', flexShrink: 0,
  },
  modeBtn: {
    background: 'transparent',
    border: '1px solid var(--border-lit)',
    color: 'var(--text-dim)',
    fontFamily: 'var(--font-mono)', fontSize: 7,
    padding: '3px 6px', letterSpacing: 1,
    cursor: 'crosshair',
    marginLeft: -1,
  },
  modeBtnActive: {
    border: '1px solid var(--accent)',
    color: 'var(--accent)',
    zIndex: 1,
  },
  actions: {
    padding: '10px 16px 14px',
    borderTop: '1px solid var(--border)',
    display: 'flex', gap: 8, justifyContent: 'flex-end',
  },
  btnCancel: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '6px 14px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  btnConfirm: {
    background: 'transparent', border: '1px solid var(--accent)',
    color: 'var(--accent)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '6px 14px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
}
