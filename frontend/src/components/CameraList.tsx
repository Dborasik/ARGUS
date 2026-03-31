// components/CameraList.tsx
// Left-panel list: search, filter chips, scrollable camera rows.

import { useState, useMemo } from 'react'
import type { Camera } from '../types'

interface Props {
  cameras: Camera[]
  selected: Camera | null
  onSelect: (c: Camera) => void
}

type Filter = 'ALL' | 'STREAM' | 'NO_STREAM'

export function CameraList({ cameras, selected, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('ALL')

  const filtered = useMemo(() => {
    const q = query.toLowerCase()
    return cameras.filter((c) => {
      const matchQuery =
        !q ||
        c.id.includes(q) ||
        (c.city ?? '').toLowerCase().includes(q) ||
        (c.country ?? '').toLowerCase().includes(q) ||
        (c.manufacturer ?? '').toLowerCase().includes(q)

      const matchFilter =
        filter === 'ALL' ||
        (filter === 'STREAM' && !!c.stream_url) ||
        (filter === 'NO_STREAM' && !c.stream_url)

      return matchQuery && matchFilter
    })
  }, [cameras, query, filter])

  return (
    <aside style={styles.panel}>
      {/* Header */}
      <div style={styles.header}>
        <span style={styles.label}>
          CAMERA INDEX <span style={{ color: 'var(--accent)' }}>// GLOBAL</span>
        </span>
        <span style={styles.badge}>{cameras.length}</span>
      </div>

      {/* Search */}
      <div style={styles.searchBox}>
        <input
          className="hud-input"
          style={styles.input}
          placeholder="SEARCH IP / CITY / MANUFACTURER..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {/* Filter chips */}
      <div style={styles.filterRow}>
        {(['ALL', 'STREAM', 'NO_STREAM'] as Filter[]).map((f) => (
          <button
            key={f}
            type="button"
            className="hud-btn"
            style={{
              ...styles.chip,
              ...(filter === f
                ? { borderColor: 'var(--accent)', color: 'var(--accent)', background: 'var(--accent-glow)' }
                : {}),
            }}
            onClick={() => setFilter(f)}
          >
            {f.replace('_', ' ')}
          </button>
        ))}
        {filtered.length !== cameras.length && (
          <span style={styles.chipCount}>{filtered.length}</span>
        )}
      </div>

      {/* Rows */}
      <div style={styles.list}>
        {filtered.length === 0 && (
          <div style={styles.empty}>NO CAMERAS MATCH QUERY</div>
        )}
        {filtered.map((cam) => (
          <CameraRow
            key={cam.id}
            camera={cam}
            isSelected={selected?.id === cam.id}
            onClick={() => onSelect(cam)}
          />
        ))}
      </div>
    </aside>
  )
}

function CameraRow({
  camera,
  isSelected,
  onClick,
}: {
  camera: Camera
  isSelected: boolean
  onClick: () => void
}) {
  const hasStream = !!camera.stream_url
  const dotColor = hasStream ? 'var(--green)' : 'var(--text-dim)'

  return (
    <div
      className="hud-row"
      style={{
        ...styles.row,
        ...(isSelected
          ? {
              background: 'rgba(0,212,255,0.05)',
              borderLeft: '2px solid var(--accent)',
            }
          : {}),
      }}
      onClick={onClick}
    >
      <div
        style={{
          ...styles.rowDot,
          background: dotColor,
          boxShadow: hasStream ? `0 0 6px ${dotColor}` : 'none',
        }}
      />
      <div style={styles.rowMeta}>
        <div style={styles.rowIp}>{camera.id}</div>
        <div style={styles.rowLoc}>
          {[camera.city, camera.country].filter(Boolean).join(', ') || '—'}
        </div>
      </div>
      <div style={styles.rowRight}>
        <div style={styles.rowMake}>{camera.manufacturer ?? '—'}</div>
        {hasStream && <div style={{ ...styles.rowTag, borderColor: 'var(--accent-dim)', color: 'var(--accent-dim)' }}>STREAM</div>}
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    background: 'var(--bg-panel)',
    display: 'flex', flexDirection: 'column',
    overflow: 'hidden', borderRight: '1px solid var(--border)',
  },
  header: {
    padding: '10px 14px', borderBottom: '1px solid var(--border)',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    flexShrink: 0,
  },
  label: { fontFamily: 'var(--font-mono)', fontSize: 9, letterSpacing: 3, color: 'var(--text-sec)' },
  badge: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    background: 'var(--accent-glow)', border: '1px solid var(--accent-dim)',
    color: 'var(--accent)', padding: '1px 6px', letterSpacing: 1,
  },
  searchBox: { padding: '8px 14px', borderBottom: '1px solid var(--border)', flexShrink: 0 },
  input: {
    width: '100%', background: 'var(--bg-surface)',
    border: '1px solid var(--border-lit)', color: 'var(--text-pri)',
    fontFamily: 'var(--font-mono)', fontSize: 10,
    padding: '6px 10px', outline: 'none', letterSpacing: 1,
  },
  filterRow: {
    padding: '6px 14px', display: 'flex', gap: 4,
    borderBottom: '1px solid var(--border)', flexShrink: 0, alignItems: 'center',
  },
  chip: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    padding: '2px 7px', border: '1px solid var(--border-lit)',
    background: 'transparent', color: 'var(--text-sec)',
    cursor: 'crosshair', letterSpacing: 1, textTransform: 'uppercase',
  },
  chipCount: {
    fontFamily: 'var(--font-mono)', fontSize: 8,
    color: 'var(--text-dim)', letterSpacing: 1, marginLeft: 'auto',
  },
  list: { overflowY: 'auto', flex: 1, contain: 'strict' },
  empty: {
    fontFamily: 'var(--font-mono)', fontSize: 9,
    color: 'var(--text-dim)', padding: 24, textAlign: 'center', letterSpacing: 2,
  },
  row: {
    padding: '8px 14px', borderBottom: '1px solid var(--border)',
    display: 'grid', gridTemplateColumns: '8px 1fr auto',
    gap: 8, alignItems: 'start', cursor: 'crosshair',
  },
  rowDot: { width: 6, height: 6, borderRadius: '50%', marginTop: 4, flexShrink: 0 },
  rowMeta: { overflow: 'hidden' },
  rowIp: { fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-pri)', letterSpacing: 0.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  rowLoc: { fontSize: 10, color: 'var(--text-sec)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 1, letterSpacing: 0.5 },
  rowRight: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2 },
  rowMake: { fontFamily: 'var(--font-mono)', fontSize: 8, color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: 1 },
  rowTag: { fontFamily: 'var(--font-mono)', fontSize: 7, padding: '1px 4px', border: '1px solid', letterSpacing: 1, textTransform: 'uppercase' },
}
