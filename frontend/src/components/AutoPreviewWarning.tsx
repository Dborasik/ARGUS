// components/AutoPreviewWarning.tsx
// One-time confirmation shown the first time a user enables auto-preview.
// Explains the IP-exposure risk and that the setting resets on refresh.

interface Props {
  onConfirm: () => void
  onCancel: () => void
}

export function AutoPreviewWarning({ onConfirm, onCancel }: Props) {
  return (
    <div style={styles.backdrop} onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <div style={styles.box}>
        <div style={styles.heading}>
          <div style={styles.title}>AUTO-PREVIEW</div>
          <div style={styles.subtitle}>CONFIRM BEFORE ENABLING</div>
        </div>

        <div style={styles.body}>
          <p style={styles.line}>
            When auto-preview is active, selecting any camera will immediately
            establish a live connection to that device.
          </p>
          <p style={{ ...styles.line, color: 'var(--red)', marginTop: 10 }}>
            ⚠ Each connection exposes your IP address directly to the camera host.
          </p>
          <p style={{ ...styles.line, color: 'var(--text-dim)', marginTop: 10 }}>
            This setting is not saved. It resets automatically when you refresh or
            close the browser.
          </p>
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
            style={styles.btnConfirm}
            onClick={onConfirm}
          >
            UNDERSTOOD — ENABLE
          </button>
        </div>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  backdrop: {
    position: 'fixed', inset: 0, zIndex: 1500,
    background: 'rgba(5,6,8,0.88)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  box: {
    width: 'min(400px, calc(100vw - 32px))',
    background: 'var(--bg-panel)',
    border: '1px solid var(--red)',
  },
  heading: {
    padding: '14px 16px 10px',
    borderBottom: '1px solid rgba(255,59,59,0.2)',
  },
  title: {
    fontFamily: 'var(--font-hud)', fontSize: 13,
    letterSpacing: 5, color: 'var(--red)',
    textShadow: '0 0 16px var(--red)',
  },
  subtitle: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    letterSpacing: 3, color: 'var(--text-dim)',
    marginTop: 4, textTransform: 'uppercase',
  },
  body: {
    padding: '14px 16px 10px',
    borderBottom: '1px solid var(--border)',
  },
  line: {
    fontFamily: 'var(--font-mono)', fontSize: 10,
    color: 'var(--text-sec)', letterSpacing: 0.5,
    lineHeight: 1.7, margin: 0,
  },
  actions: {
    padding: '10px 16px 14px',
    display: 'flex', gap: 8, justifyContent: 'flex-end',
  },
  btnCancel: {
    background: 'transparent', border: '1px solid var(--border-lit)',
    color: 'var(--text-sec)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '6px 14px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
  btnConfirm: {
    background: 'transparent', border: '1px solid var(--red)',
    color: 'var(--red)', fontFamily: 'var(--font-mono)',
    fontSize: 9, padding: '6px 14px', letterSpacing: 2,
    cursor: 'crosshair', textTransform: 'uppercase',
  },
}
