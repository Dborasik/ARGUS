// components/DetailPanel.tsx
// Right panel: device intelligence view for the selected camera.
// Live preview is OFF by default and requires explicit user activation.
// When AI is enabled, a SIGNAL ANALYSIS section is appended below DEVICE FINGERPRINT:
//   - Scene analysis status + description (populated by the analysis queue)
//   - ANALYZE FEED button — enqueues the camera; button label tracks queue state
//   - INTELLIGENCE BRIEF button — streams an OSINT brief for the camera via SSE

import { useState, useEffect, useRef } from 'react'
import type { Camera } from '../types'
import { useAI } from '../hooks/useAI'

interface Props {
  camera: Camera | null
  autoPreview?: boolean
  // AI props — only passed when AI is enabled
  aiEnabled?: boolean
  cameraStates?: Map<string, string>
  addCamerasToQueue?: (ids: string[]) => Promise<void>
}

// Corner bracket for the feed-acquisition loading overlay
function Corner({ pos }: { pos: 'tl' | 'tr' | 'bl' | 'br' }) {
  return <div className={`feed-corner feed-corner-${pos}`} />
}

interface DataRowProps {
  label: string
  value: string | null | undefined
  accent?: boolean
  amber?: boolean
  red?: boolean
  green?: boolean
}

function DataRow({ label, value, accent, amber, red, green }: DataRowProps) {
  const color = accent
    ? 'var(--accent)'
    : amber
    ? 'var(--amber)'
    : red
    ? 'var(--red)'
    : green
    ? 'var(--green)'
    : 'var(--text-pri)'

  return (
    <div style={styles.dataRow}>
      <span style={styles.dataKey}>{label}</span>
      <span style={{ ...styles.dataVal, color }}>{value ?? '—'}</span>
    </div>
  )
}

function GroupHeader({ title }: { title: string }) {
  return (
    <div style={styles.groupHeader}>
      <span style={styles.groupDot} />
      {title}
    </div>
  )
}

// Formats an ISO 8601 UTC timestamp as "Xh ago" / "Xd ago" / "just now"
function timeAgo(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime()
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 2) return 'just now'
  if (mins < 120) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 48) return `${hours}h ago`
  return `${Math.floor(hours / 24)}d ago`
}

export function DetailPanel({
  camera,
  autoPreview,
  aiEnabled = false,
  cameraStates,
  addCamerasToQueue,
}: Props) {
  const [previewEnabled, setPreviewEnabled] = useState(false)
  const [isLoading, setIsLoading] = useState(false)

  // Intel brief hook — resets automatically when cameraId changes
  const { intelState, intelContent, intelError, triggerIntel, resetIntel } = useAI(
    camera?.id ?? null,
  )

  // Auto-scroll the intel brief container as content streams in
  const intelScrollRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = intelScrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [intelContent])

  // Reset intel brief state when switching cameras
  useEffect(() => {
    resetIntel()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [camera?.id])

  // Reset preview when a new camera is selected; auto-enable if autoPreview is on
  useEffect(() => {
    const willEnable = autoPreview ?? false
    setPreviewEnabled(willEnable)
    if (willEnable && camera?.stream_url) setIsLoading(true)
  }, [camera?.id, autoPreview])

  const handleEnablePreview = () => {
    setPreviewEnabled(true)
    if (camera?.stream_url) setIsLoading(true)
  }

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text).catch(() => undefined)
  }

  if (!camera) {
    return (
      <aside style={styles.panel}>
        <div style={styles.empty}>SELECT A CAMERA ON THE MAP OR INDEX</div>
      </aside>
    )
  }

  const location = [camera.city, camera.region, camera.country]
    .filter(Boolean)
    .join(', ')

  return (
    <aside style={styles.panel}>
      {/* Header */}
      <div style={styles.header}>
        <div style={styles.title}>DEVICE INTELLIGENCE</div>
        <div style={styles.subtitle}>
          TARGET // {camera.id} <span className="blink">_</span>
        </div>
      </div>

      {/* Live preview section */}
      <div style={styles.preview}>
        {!previewEnabled ? (
          <div style={styles.previewOff}>
            <div style={styles.previewOffText}>
              LIVE PREVIEW DISABLED
              <br />
              ENABLING CREATES A DIRECT CONNECTION TO TARGET
            </div>
            {camera.stream_url ? (
              <button
                type="button"
                className="hud-btn"
                style={styles.previewToggle}
                onClick={handleEnablePreview}
              >
                ENABLE LIVE FEED
              </button>
            ) : (
              <div style={{ ...styles.previewOffText, color: 'var(--text-dim)', marginTop: 8 }}>
                NO STREAM URL AVAILABLE
              </div>
            )}
          </div>
        ) : (
          <>
            <img
              key={camera.id}
              src={`/api/stream/proxy?url=${encodeURIComponent(camera.stream_url!)}`}
              alt="live feed"
              style={{ ...styles.previewImg, opacity: isLoading ? 0 : 1 }}
              onLoad={() => setIsLoading(false)}
              onError={(e) => {
                setIsLoading(false)
                ;(e.target as HTMLImageElement).style.display = 'none'
              }}
            />

            {/* Feed acquisition overlay — fades out once image loads */}
            <div style={{ ...styles.loadingOverlay, opacity: isLoading ? 1 : 0 }}>
              <Corner pos="tl" />
              <Corner pos="tr" />
              <Corner pos="bl" />
              <Corner pos="br" />
              <div className="feed-scan-line" />
              <div style={styles.loadingText}>
                ACQUIRING FEED<span className="blink">_</span>
              </div>
              <div style={styles.loadingTarget}>{camera.id}</div>
            </div>

            <div style={styles.previewOverlay} />
            <div style={styles.previewHud}>
              {camera.id} &nbsp;|&nbsp; LIVE
            </div>
            {!autoPreview && (
              <button
                type="button"
                className="hud-btn"
                style={{ ...styles.previewToggle, ...styles.previewToggleActive }}
                onClick={() => setPreviewEnabled(false)}
              >
                DISABLE FEED
              </button>
            )}
          </>
        )}
      </div>

      {previewEnabled && (
        <div style={styles.previewWarn}>
          ⚠ DIRECT CONNECTION TO TARGET — YOUR IP IS EXPOSED
        </div>
      )}

      {/* Data scroll area */}
      <div style={styles.dataScroll}>
        <GroupHeader title="NETWORK IDENTITY" />
        <DataRow label="ID" value={camera.id} accent />
        <DataRow label="IP" value={camera.ip} accent={!!camera.ip} />
        <DataRow label="STREAM URL" value={camera.stream_url} />

        <GroupHeader title="GEOLOCATION" />
        <DataRow label="LOCATION" value={location || null} />
        <DataRow label="COUNTRY" value={camera.country} />
        <DataRow label="REGION" value={camera.region} />
        <DataRow label="CITY" value={camera.city} />
        <DataRow label="ZIP" value={camera.zip} />
        <DataRow label="TIMEZONE" value={camera.timezone} />
        <DataRow
          label="COORDS"
          value={`${camera.lat.toFixed(4)}°, ${camera.lng.toFixed(4)}°`}
          accent
        />

        <GroupHeader title="DEVICE FINGERPRINT" />
        <DataRow label="MANUFACTURER" value={camera.manufacturer} amber={!!camera.manufacturer} />
        <DataRow
          label="STREAM"
          value={camera.stream_url ? 'AVAILABLE' : 'NONE'}
          green={!!camera.stream_url}
          red={!camera.stream_url}
        />

        {/* SIGNAL ANALYSIS — visible when AI is enabled OR the camera already has
            AI-generated data. Disabling AI hides the action buttons but never
            hides results that were already generated. */}
        {(aiEnabled || !!camera.scene_description || !!camera.intel_brief) && (
          <>
            <GroupHeader title="SIGNAL ANALYSIS" />

            {/* Scene status row — only meaningful when AI is on or data exists */}
            {(aiEnabled || camera.scene_description) && (() => {
              const queueState = cameraStates?.get(camera.id)
              const hasScene = !!camera.scene_description
              const statusLabel = queueState === 'pending'
                ? 'QUEUED'
                : queueState === 'processing'
                ? 'PROCESSING...'
                : queueState === 'done' || hasScene
                ? camera.scene_analyzed_at
                  ? `ANALYZED ${timeAgo(camera.scene_analyzed_at).toUpperCase()}`
                  : 'ANALYZED'
                : queueState === 'failed'
                ? 'FAILED'
                : 'NO SCENE DATA'

              const statusColor = queueState === 'processing'
                ? 'var(--amber)'
                : queueState === 'done' || hasScene
                ? 'var(--green)'
                : queueState === 'failed'
                ? 'var(--red)'
                : 'var(--text-dim)'

              return (
                <div style={styles.dataRow}>
                  <span style={styles.dataKey}>SCENE</span>
                  <span style={{ ...styles.dataVal, color: statusColor, fontSize: 9 }}>
                    {statusLabel}
                  </span>
                </div>
              )
            })()}

            {/* Scene description — always show when present */}
            {camera.scene_description && (
              <div style={styles.sceneDescBlock}>
                <div style={styles.sceneDescText}>{camera.scene_description}</div>
              </div>
            )}

            {/* ANALYZE FEED button — only when AI is enabled */}
            {aiEnabled && (
              <div style={styles.aiActionRow}>
                {(() => {
                  const queueState = cameraStates?.get(camera.id)
                  const isPending = queueState === 'pending'
                  const isProcessing = queueState === 'processing'
                  const isDone = queueState === 'done'
                  const isFailed = queueState === 'failed'
                  const isActive = isPending || isProcessing
                  const disabled = !camera.stream_url || isActive

                  const label = isPending
                    ? 'QUEUED'
                    : isProcessing
                    ? 'PROCESSING...'
                    : isDone
                    ? 'RE-ANALYZE'
                    : isFailed
                    ? 'RETRY ANALYSIS'
                    : 'ANALYZE FEED'

                  const borderColor = isPending || isProcessing
                    ? 'var(--amber)'
                    : isDone
                    ? 'var(--green)'
                    : isFailed
                    ? 'var(--red)'
                    : 'var(--border-lit)'

                  const color = isPending || isProcessing
                    ? 'var(--amber)'
                    : isDone
                    ? 'var(--green)'
                    : isFailed
                    ? 'var(--red)'
                    : 'var(--text-sec)'

                  return (
                    <button
                      type="button"
                      className="hud-btn"
                      style={{
                        ...styles.aiBtn,
                        borderColor,
                        color,
                        opacity: disabled && !isActive ? 0.35 : 1,
                        cursor: disabled ? 'not-allowed' : 'crosshair',
                      }}
                      disabled={disabled}
                      onClick={() => addCamerasToQueue?.([camera.id])}
                    >
                      {label}
                    </button>
                  )
                })()}
              </div>
            )}

            {/* INTELLIGENCE BRIEF — interactive button when AI enabled;
                read-only age label when disabled but a brief already exists */}
            {aiEnabled ? (
              <div style={styles.aiActionRow}>
                <button
                  type="button"
                  className="hud-btn"
                  style={{
                    ...styles.aiBtn,
                    borderColor: intelState === 'done'
                      ? 'var(--green)'
                      : intelState === 'error'
                      ? 'var(--red)'
                      : intelState === 'streaming'
                      ? 'var(--amber)'
                      : 'var(--border-lit)',
                    color: intelState === 'done'
                      ? 'var(--green)'
                      : intelState === 'error'
                      ? 'var(--red)'
                      : intelState === 'streaming'
                      ? 'var(--amber)'
                      : 'var(--text-sec)',
                    cursor: intelState === 'streaming' ? 'not-allowed' : 'crosshair',
                  }}
                  disabled={intelState === 'streaming'}
                  onClick={triggerIntel}
                >
                  {intelState === 'streaming'
                    ? 'STREAMING...'
                    : intelState === 'done'
                    ? camera.intel_brief_generated_at
                      ? `RE-BRIEF · ${timeAgo(camera.intel_brief_generated_at).toUpperCase()}`
                      : 'RE-BRIEF'
                    : intelState === 'error'
                    ? 'RETRY BRIEF'
                    : camera.intel_brief
                    ? `INTELLIGENCE BRIEF · ${camera.intel_brief_generated_at ? timeAgo(camera.intel_brief_generated_at).toUpperCase() : ''}`
                    : 'INTELLIGENCE BRIEF'}
                </button>
              </div>
            ) : camera.intel_brief ? (
              <div style={styles.aiActionRow}>
                <div style={styles.intelLabel}>
                  INTELLIGENCE BRIEF
                  {camera.intel_brief_generated_at && (
                    <span style={styles.intelLabelAge}>
                      {' '}· {timeAgo(camera.intel_brief_generated_at).toUpperCase()}
                    </span>
                  )}
                </div>
              </div>
            ) : null}

            {/* Brief text — show while streaming, after done, or from persisted record */}
            {(intelContent || (intelState === 'idle' && camera.intel_brief)) && (
              <div ref={intelScrollRef} style={styles.intelBlock}>
                <div style={styles.intelText}>
                  {intelContent || camera.intel_brief}
                </div>
              </div>
            )}

            {intelState === 'error' && intelError && (
              <div style={styles.intelError}>{intelError}</div>
            )}
          </>
        )}
      </div>

      {/* Action bar */}
      <div style={styles.actionBar}>
        <button
          type="button"
          className="hud-btn"
          style={styles.actionBtn}
          onClick={() => copyToClipboard(camera.id)}
        >
          COPY ID
        </button>
        <button
          type="button"
          className="hud-btn"
          style={camera.ip ? styles.actionBtn : { ...styles.actionBtn, opacity: 0.35, cursor: 'not-allowed' }}
          disabled={!camera.ip}
          onClick={() =>
            camera.ip && window.open(`https://www.shodan.io/host/${camera.ip}`, '_blank')
          }
        >
          SHODAN
        </button>
        <button
          type="button"
          className="hud-btn"
          style={styles.actionBtn}
          onClick={() =>
            copyToClipboard(`${camera.lat},${camera.lng}`)
          }
        >
          COORDS
        </button>
        <button
          type="button"
          className="hud-btn"
          style={styles.actionBtn}
          onClick={() =>
            copyToClipboard(JSON.stringify(camera, null, 2))
          }
        >
          EXPORT
        </button>
      </div>
    </aside>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    background: 'var(--bg-panel)',
    display: 'flex', flexDirection: 'column',
    overflow: 'hidden', borderLeft: '1px solid var(--border)',
  },
  empty: {
    flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 3, textAlign: 'center',
    padding: 24,
  },
  header: { padding: '10px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 },
  title: { fontFamily: 'var(--font-hud)', fontSize: 11, letterSpacing: 3, color: 'var(--accent)', textTransform: 'uppercase' },
  subtitle: { fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--text-sec)', letterSpacing: 2, marginTop: 2 },

  preview: {
    position: 'relative', background: '#020408',
    borderBottom: '1px solid var(--border)',
    flexShrink: 0, aspectRatio: '16 / 9', overflow: 'hidden',
    display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  previewOff: {
    display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  previewOffText: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 3,
    textAlign: 'center', lineHeight: 1.8,
  },
  previewToggle: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '5px 14px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  previewToggleActive: {
    position: 'absolute', bottom: 6, right: 8,
    borderColor: 'var(--red)', color: 'var(--red)', fontSize: 8,
  },
  previewImg: { width: '100%', height: '100%', objectFit: 'contain', position: 'absolute', inset: 0, transition: 'opacity 0.3s ease' },
  loadingOverlay: {
    position: 'absolute', inset: 0, zIndex: 2,
    background: '#020408',
    display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 6,
    pointerEvents: 'none', transition: 'opacity 0.25s ease',
  },
  loadingText: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', letterSpacing: 3,
  },
  loadingTarget: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'rgba(0,212,255,0.4)', letterSpacing: 2,
  },
  previewOverlay: {
    position: 'absolute', inset: 0,
    background: 'linear-gradient(transparent 60%, rgba(0,0,0,0.7))',
    pointerEvents: 'none',
  },
  previewHud: {
    position: 'absolute', bottom: 6, left: 8,
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'rgba(0,255,136,0.7)', letterSpacing: 1,
  },
  previewWarn: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'rgba(255,59,59,0.7)', letterSpacing: 1,
    textAlign: 'center', padding: '4px 12px',
    borderBottom: '1px solid rgba(255,59,59,0.15)',
    background: 'rgba(255,59,59,0.04)',
    flexShrink: 0,
  },

  dataScroll: { flex: 1, overflowY: 'auto' },
  groupHeader: {
    padding: '6px 14px', background: 'var(--bg-surface)',
    fontFamily: 'var(--font-mono)', fontSize: 8,
    letterSpacing: 3, color: 'var(--text-sec)',
    textTransform: 'uppercase',
    display: 'flex', alignItems: 'center', gap: 6,
    borderBottom: '1px solid var(--border)',
  },
  groupDot: { width: 3, height: 3, background: 'var(--accent)' },
  dataRow: {
    display: 'grid', gridTemplateColumns: '90px 1fr',
    padding: '5px 14px', borderBottom: '1px solid var(--border)', gap: 8,
  },
  dataKey: { fontFamily: 'var(--font-mono)', fontSize: 9, color: 'var(--text-sec)', letterSpacing: 1, textTransform: 'uppercase', paddingTop: 1 },
  dataVal: { fontFamily: 'var(--font-mono)', fontSize: 10, letterSpacing: 0.5, wordBreak: 'break-all' },

  actionBar: {
    borderTop: '1px solid var(--border)',
    padding: '8px 14px', display: 'flex', gap: 6, flexShrink: 0,
  },
  actionBtn: {
    flex: 1, background: 'transparent',
    border: '1px solid var(--border-lit)', color: 'var(--text-sec)',
    fontFamily: 'var(--font-mono)', fontSize: 8,
    padding: '6px 4px', letterSpacing: 1,
    cursor: 'crosshair', textTransform: 'uppercase',
  },

  // AI section styles
  sceneDescBlock: {
    padding: '6px 14px 8px',
    borderBottom: '1px solid var(--border)',
    background: 'rgba(0,212,255,0.02)',
  },
  sceneDescText: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-sec)', lineHeight: 1.7,
    whiteSpace: 'pre-wrap', letterSpacing: 0.3,
    maxHeight: 80, overflowY: 'auto',
  },
  aiActionRow: {
    padding: '6px 14px',
    borderBottom: '1px solid var(--border)',
  },
  aiBtn: {
    width: '100%', background: 'transparent',
    border: '1px solid var(--border-lit)', color: 'var(--text-sec)',
    fontFamily: 'var(--font-mono)', fontSize: 8,
    padding: '6px 8px', letterSpacing: 1,
    cursor: 'crosshair', textTransform: 'uppercase',
    textAlign: 'left' as const,
  },
  intelBlock: {
    padding: '8px 14px',
    borderBottom: '1px solid var(--border)',
    background: 'rgba(0,0,0,0.2)',
    maxHeight: 220, overflowY: 'auto',
  },
  intelText: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-pri)', lineHeight: 1.8,
    whiteSpace: 'pre-wrap', letterSpacing: 0.3,
  },
  intelError: {
    padding: '6px 14px',
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--red)', letterSpacing: 1,
    borderBottom: '1px solid var(--border)',
  },
  // Read-only label shown when AI is disabled but a brief already exists
  intelLabel: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1,
    textTransform: 'uppercase' as const,
    padding: '6px 0',
  },
  intelLabelAge: {
    color: 'var(--green)',
  },
}
