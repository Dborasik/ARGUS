// components/BulkAnalysisModal.tsx
// Full-screen overlay for bulk scene analysis queue management.
// Workers keep running in the background when this modal is closed.

import { useState, useEffect, useRef, useMemo } from 'react'
import type { Camera, QueueStatus } from '../types'
import type { UseAnalysisQueueResult } from '../hooks/useAnalysisQueue'

interface Props {
  cameras: Camera[]
  queueStatus: QueueStatus
  logLines: string[]
  cameraStates: Map<string, string>
  addCamerasToQueue: UseAnalysisQueueResult['addCamerasToQueue']
  startWorkers: UseAnalysisQueueResult['startWorkers']
  stopWorkers: UseAnalysisQueueResult['stopWorkers']
  clearPendingQueue: UseAnalysisQueueResult['clearPendingQueue']
  onClose: () => void
}

const MAX_DISPLAY = 300 // cap rows rendered for performance

function sceneAge(isoDate: string | null): string {
  if (!isoDate) return '—'
  const ms = Date.now() - new Date(isoDate).getTime()
  const mins = Math.floor(ms / 60_000)
  if (mins < 2) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export function BulkAnalysisModal({
  cameras,
  queueStatus,
  logLines,
  cameraStates,
  addCamerasToQueue,
  startWorkers,
  stopWorkers,
  clearPendingQueue,
  onClose,
}: Props) {
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const logRef = useRef<HTMLDivElement>(null)

  // Auto-scroll log to bottom on new lines
  useEffect(() => {
    const el = logRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [logLines.length])

  // Filtered camera list — only cameras with a stream URL are eligible for analysis
  const filtered = useMemo(() => {
    const q = search.toLowerCase()
    const eligible = cameras.filter((c) => c.stream_url)
    if (!q) return eligible.slice(0, MAX_DISPLAY)
    return eligible
      .filter(
        (c) =>
          c.id.toLowerCase().includes(q) ||
          (c.city ?? '').toLowerCase().includes(q) ||
          (c.country ?? '').toLowerCase().includes(q) ||
          (c.manufacturer ?? '').toLowerCase().includes(q),
      )
      .slice(0, MAX_DISPLAY)
  }, [cameras, search])

  const eligibleTotal = cameras.filter((c) => c.stream_url).length

  const toggleCamera = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const selectAll = () => setSelected(new Set(filtered.map((c) => c.id)))
  const deselectAll = () => setSelected(new Set())

  const handleAdd = async () => {
    if (selected.size === 0) return
    await addCamerasToQueue(Array.from(selected))
    setSelected(new Set())
  }

  const handleWorkerToggle = async () => {
    if (queueStatus.running) await stopWorkers()
    else await startWorkers()
  }

  const getCameraQueueLabel = (cam: Camera): { text: string; color: string } => {
    const st = cameraStates.get(cam.id)
    if (st === 'processing') return { text: 'PROCESSING', color: 'var(--amber)' }
    if (st === 'pending') return { text: 'QUEUED', color: 'var(--accent)' }
    if (st === 'done') return { text: 'ANALYZED ✓', color: 'var(--green)' }
    if (st === 'failed') return { text: 'FAILED', color: 'var(--red)' }
    if (cam.scene_analyzed_at) return { text: sceneAge(cam.scene_analyzed_at), color: 'var(--green)' }
    return { text: '—', color: 'var(--text-dim)' }
  }

  const activeInQueue =
    queueStatus.pending + queueStatus.processing + queueStatus.done + queueStatus.failed

  return (
    <div style={styles.backdrop} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div style={styles.box}>
        {/* Header */}
        <div style={styles.header}>
          <div>
            <div style={styles.title}>BULK ANALYSIS</div>
            <div style={styles.subtitle}>
              SCENE ANALYSIS QUEUE &nbsp;·&nbsp; {eligibleTotal} ELIGIBLE FEEDS
            </div>
          </div>
          <button type="button" className="hud-btn" style={styles.closeBtn} onClick={onClose}>
            ✕ CLOSE
          </button>
        </div>

        {/* Body */}
        <div style={styles.body}>
          {/* Left: camera selector */}
          <div style={styles.selectorPane}>
            {/* Search */}
            <div style={styles.searchRow}>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="FILTER FEEDS..."
                style={styles.searchInput}
              />
            </div>

            {/* Selection controls */}
            <div style={styles.selectionBar}>
              <span style={styles.selectionCount}>
                {selected.size} selected
              </span>
              <button type="button" className="hud-btn" style={styles.selBarBtn} onClick={selectAll}>
                ALL ({filtered.length})
              </button>
              <button
                type="button"
                className="hud-btn"
                style={styles.selBarBtn}
                onClick={deselectAll}
              >
                NONE
              </button>
            </div>

            {/* Camera rows */}
            <div style={styles.cameraList}>
              {filtered.length === 0 && (
                <div style={styles.empty}>NO ELIGIBLE FEEDS{search ? ' MATCHING FILTER' : ''}</div>
              )}
              {filtered.map((cam) => {
                const label = getCameraQueueLabel(cam)
                return (
                  <div
                    key={cam.id}
                    style={{
                      ...styles.camRow,
                      ...(selected.has(cam.id) ? styles.camRowSelected : {}),
                    }}
                    onClick={() => toggleCamera(cam.id)}
                  >
                    <input
                      type="checkbox"
                      checked={selected.has(cam.id)}
                      onChange={() => toggleCamera(cam.id)}
                      onClick={(e) => e.stopPropagation()}
                      style={styles.check}
                    />
                    <div style={styles.camInfo}>
                      <span style={styles.camId}>{cam.id}</span>
                      <span style={styles.camMeta}>
                        {[cam.city, cam.country].filter(Boolean).join(', ') || '—'}
                      </span>
                    </div>
                    <span style={{ ...styles.camStatus, color: label.color }}>{label.text}</span>
                  </div>
                )
              })}
              {eligibleTotal > MAX_DISPLAY && !search && (
                <div style={styles.truncNote}>
                  Showing first {MAX_DISPLAY} of {eligibleTotal} — use filter to narrow
                </div>
              )}
            </div>

            {/* Add button */}
            <div style={styles.addRow}>
              <button
                type="button"
                className="hud-btn"
                style={{
                  ...styles.addBtn,
                  ...(selected.size === 0 ? { opacity: 0.35, cursor: 'not-allowed' } : {}),
                }}
                disabled={selected.size === 0}
                onClick={handleAdd}
              >
                + ADD SELECTED ({selected.size})
              </button>
            </div>
          </div>

          {/* Right: log + controls */}
          <div style={styles.rightPane}>
            {/* Status counters */}
            <div style={styles.statusBar}>
              <Counter label="PENDING" value={queueStatus.pending} color="var(--accent)" />
              <Counter label="PROCESSING" value={queueStatus.processing} color="var(--amber)" />
              <Counter label="DONE" value={queueStatus.done} color="var(--green)" />
              <Counter label="FAILED" value={queueStatus.failed} color="var(--red)" />
            </div>
            <div style={styles.workerInfo}>
              WORKERS: {queueStatus.workers} &nbsp;·&nbsp;
              QUEUE TOTAL: {activeInQueue}
            </div>

            {/* Log */}
            <div style={styles.logBox} ref={logRef}>
              {logLines.length === 0 ? (
                <div style={styles.logEmpty}>AWAITING QUEUE ACTIVITY<span className="blink">_</span></div>
              ) : (
                logLines.map((line, i) => (
                  <div key={i} style={styles.logLine}>
                    {line}
                  </div>
                ))
              )}
            </div>

            {/* Queue controls */}
            <div style={styles.controls}>
              <button
                type="button"
                className="hud-btn"
                style={{
                  ...styles.ctrlBtn,
                  ...(queueStatus.running
                    ? { borderColor: 'var(--amber)', color: 'var(--amber)' }
                    : { borderColor: 'var(--green)', color: 'var(--green)' }),
                }}
                onClick={handleWorkerToggle}
              >
                {queueStatus.running ? '■ STOP WORKERS' : '▶ START WORKERS'}
              </button>
              <button
                type="button"
                className="hud-btn"
                style={{
                  ...styles.ctrlBtn,
                  ...(queueStatus.pending === 0 ? { opacity: 0.35, cursor: 'not-allowed' } : {}),
                }}
                disabled={queueStatus.pending === 0}
                onClick={clearPendingQueue}
              >
                ✕ CLEAR PENDING
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function Counter({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div style={styles.counter}>
      <span style={{ ...styles.counterVal, color }}>{value}</span>
      <span style={styles.counterLabel}>{label}</span>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 1500,
    background: 'rgba(5,6,8,0.90)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: 16,
  },
  box: {
    width: 'min(1080px, calc(100vw - 32px))',
    height: 'min(700px, calc(100vh - 32px))',
    background: 'var(--bg-panel)',
    border: '1px solid var(--border-lit)',
    display: 'flex', flexDirection: 'column',
  },
  header: {
    padding: '12px 16px',
    borderBottom: '1px solid var(--border-lit)',
    display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
    flexShrink: 0,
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
  closeBtn: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '5px 12px', letterSpacing: 2,
    cursor: 'crosshair', flexShrink: 0,
  },
  body: {
    display: 'grid', gridTemplateColumns: '1fr 340px',
    flex: 1, overflow: 'hidden',
  },
  // ── Selector pane ──────────────────────────────────────────────────────────
  selectorPane: {
    display: 'flex', flexDirection: 'column',
    borderRight: '1px solid var(--border)',
    overflow: 'hidden',
  },
  searchRow: {
    padding: '8px 12px',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0,
  },
  searchInput: {
    width: '100%', boxSizing: 'border-box',
    background: 'var(--bg-surface)',
    border: '1px solid var(--border-lit)',
    color: 'var(--text-pri)',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    padding: '5px 8px', letterSpacing: 1,
    outline: 'none',
  },
  selectionBar: {
    padding: '5px 12px',
    borderBottom: '1px solid var(--border)',
    display: 'flex', alignItems: 'center', gap: 8,
    flexShrink: 0,
  },
  selectionCount: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 1, flex: 1,
  },
  selBarBtn: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 8, padding: '3px 8px', letterSpacing: 1, cursor: 'crosshair',
  },
  cameraList: {
    flex: 1, overflowY: 'auto',
  },
  empty: {
    padding: '20px 12px', textAlign: 'center',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 2,
  },
  camRow: {
    display: 'flex', alignItems: 'center', gap: 8,
    padding: '5px 12px',
    borderBottom: '1px solid var(--border)',
    cursor: 'pointer',
  },
  camRowSelected: {
    background: 'rgba(0,212,255,0.04)',
  },
  check: { accentColor: 'var(--accent)', cursor: 'pointer', flexShrink: 0 },
  camInfo: { display: 'flex', flexDirection: 'column', gap: 2, flex: 1, minWidth: 0 },
  camId: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-pri)', letterSpacing: 1,
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
  camMeta: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1,
  },
  camStatus: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    letterSpacing: 1, flexShrink: 0,
  },
  truncNote: {
    padding: '8px 12px', textAlign: 'center',
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1,
  },
  addRow: {
    padding: '8px 12px',
    borderTop: '1px solid var(--border)',
    flexShrink: 0,
  },
  addBtn: {
    width: '100%', background: 'transparent',
    border: '1px solid var(--accent)', color: 'var(--accent)',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    padding: '7px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  // ── Right pane ─────────────────────────────────────────────────────────────
  rightPane: {
    display: 'flex', flexDirection: 'column',
    padding: '10px 12px', gap: 8,
  },
  statusBar: {
    display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 6,
    flexShrink: 0,
  },
  counter: {
    background: 'var(--bg-surface)',
    border: '1px solid var(--border)',
    padding: '6px 4px',
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
  },
  counterVal: {
    fontFamily: 'var(--font-hud)', fontSize: 16,
    fontWeight: 900,
  },
  counterLabel: {
    fontFamily: 'var(--font-mono)', fontSize: 7,
    color: 'var(--text-dim)', letterSpacing: 2,
  },
  workerInfo: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-sec)', letterSpacing: 2,
    textAlign: 'center', flexShrink: 0,
  },
  logBox: {
    flex: 1, overflowY: 'auto',
    background: 'var(--bg-surface)',
    border: '1px solid var(--border)',
    padding: '6px 8px',
  },
  logEmpty: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 2,
  },
  logLine: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-sec)', letterSpacing: 1,
    lineHeight: 1.8, whiteSpace: 'pre',
  },
  controls: {
    display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0,
  },
  ctrlBtn: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '7px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
}
