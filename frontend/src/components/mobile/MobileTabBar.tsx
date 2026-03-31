// components/mobile/MobileTabBar.tsx
// Fixed bottom tab bar for mobile. Three tabs: MAP | LIST | DETAIL.
// DETAIL tab is dimmed when no camera is selected.

export type Tab = 'map' | 'list' | 'detail'

interface Props {
  active: Tab
  onChange: (t: Tab) => void
  hasSelection: boolean
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'map',    label: 'MAP'    },
  { id: 'list',   label: 'LIST'   },
  { id: 'detail', label: 'DETAIL' },
]

export function MobileTabBar({ active, onChange, hasSelection }: Props) {
  return (
    <nav style={styles.bar}>
      {TABS.map(({ id, label }) => {
        const isActive = active === id
        const isDimmed = id === 'detail' && !hasSelection

        return (
          <button
            key={id}
            type="button"
            style={{
              ...styles.tab,
              ...(isActive ? styles.tabActive : {}),
              ...(isDimmed ? styles.tabDimmed : {}),
            }}
            onClick={() => onChange(id)}
            disabled={isDimmed}
          >
            {label}
          </button>
        )
      })}
    </nav>
  )
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    position: 'fixed', bottom: 0, left: 0, right: 0,
    height: 'calc(48px + env(safe-area-inset-bottom))',
    paddingBottom: 'env(safe-area-inset-bottom)',
    background: 'var(--bg-panel)',
    borderTop: '1px solid var(--border-lit)',
    display: 'flex', alignItems: 'stretch',
    zIndex: 100,
  },
  tab: {
    flex: 1, background: 'transparent', border: 'none',
    borderTop: '2px solid transparent',
    color: 'var(--text-dim)',
    fontFamily: 'var(--font-mono)', fontSize: 9, letterSpacing: 3,
    cursor: 'crosshair', textTransform: 'uppercase',
    transition: 'color 0.15s, border-color 0.15s',
  },
  tabActive: {
    borderTopColor: 'var(--accent)',
    color: 'var(--accent)',
  },
  tabDimmed: {
    opacity: 0.3,
    cursor: 'not-allowed',
  },
}
