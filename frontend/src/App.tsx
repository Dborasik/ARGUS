// App.tsx
// Root component. Manages app-level state: boot overlay visibility,
// selected camera, scrape lifecycle, panel resize, and AI queue.
//
// useAnalysisQueue is instantiated here (once) so its SSE connection persists
// across component tree changes. aiEnabled is fetched from the server on mount.

import { useState, useEffect, useRef, useCallback } from 'react'
import { useScrape } from './hooks/useScrape'
import { useIsMobile } from './hooks/useIsMobile'
import { useAnalysisQueue } from './hooks/useAnalysisQueue'
import { fetchSources, fetchAIStatus } from './utils/api'
import { BootOverlay } from './components/BootOverlay'
import { TopBar } from './components/TopBar'
import { CameraList } from './components/CameraList'
import { MapView } from './components/MapView'
import { DetailPanel } from './components/DetailPanel'
import { MobileLayout } from './components/mobile/MobileLayout'
import { RescrapeModal } from './components/RescrapeModal'
import { AutoPreviewWarning } from './components/AutoPreviewWarning'
import { BulkAnalysisModal } from './components/BulkAnalysisModal'
import type { Camera, Source, ScrapeSourceConfig } from './types'

// Panel width constraints (px)
const LEFT_DEFAULT  = 260
const RIGHT_DEFAULT = 320
const LEFT_MIN  = 160
const LEFT_MAX  = 460
const RIGHT_MIN = 180
const RIGHT_MAX = 480

export default function App() {
  const isMobile = useIsMobile()
  const { cameras: scrapedCameras, progress, state, errorMsg, initialized, begin } = useScrape()
  const [showBoot, setShowBoot]   = useState(true)
  const [selected, setSelected]   = useState<Camera | null>(null)
  const [leftWidth, setLeftWidth]   = useState(LEFT_DEFAULT)
  const [rightWidth, setRightWidth] = useState(RIGHT_DEFAULT)
  // True while a separator is being dragged; triggers the capture overlay.
  const [dragging, setDragging] = useState(false)

  // Sources for the boot overlay selection panel
  const [sources, setSources] = useState<Source[]>([])
  // Last source configs used — pre-selected in the rescrape modal.
  const [lastSourceConfigs, setLastSourceConfigs] = useState<ScrapeSourceConfig[]>([])
  // Controls the source-selection modal shown when clicking RESCRAPE.
  const [showRescrapeModal, setShowRescrapeModal] = useState(false)
  // Auto-preview: when on, selecting a camera immediately enables its stream.
  // Session-only — never persisted; resets to false on page load.
  const [autoPreview, setAutoPreview] = useState(false)
  // Tracks whether the one-time IP-exposure warning has been shown this session.
  const [autoPreviewWarned, setAutoPreviewWarned] = useState(false)
  const [showAutoPreviewWarning, setShowAutoPreviewWarning] = useState(false)

  // AI state
  const [aiEnabled, setAiEnabled] = useState(false)
  const [showBulkModal, setShowBulkModal] = useState(false)

  // Local camera list — starts from useScrape output but gets patched in-place
  // when the AI queue completes analysis for individual cameras.
  const [cameras, setCameras] = useState<Camera[]>([])
  useEffect(() => { setCameras(scrapedCameras) }, [scrapedCameras])

  // Called by useAnalysisQueue when a camera's AI enrichment finishes.
  // Updates the local camera list and keeps the selected camera in sync.
  const handleCameraUpdate = useCallback((updated: Camera) => {
    setCameras((prev) => prev.map((c) => c.id === updated.id ? updated : c))
    setSelected((prev) => prev?.id === updated.id ? updated : prev)
  }, [])

  const { queueStatus, logLines, cameraStates, addCamerasToQueue, startWorkers, stopWorkers, clearPendingQueue } =
    useAnalysisQueue(aiEnabled, handleCameraUpdate)

  const handleAutoPreviewToggle = () => {
    if (autoPreview) {
      setAutoPreview(false)
    } else if (autoPreviewWarned) {
      setAutoPreview(true)
    } else {
      setShowAutoPreviewWarning(true)
    }
  }

  useEffect(() => {
    fetchSources().then(setSources).catch(() => undefined)
    fetchAIStatus().then(({ enabled }) => setAiEnabled(enabled)).catch(() => undefined)
  }, [])

  const handleBegin = (configs: ScrapeSourceConfig[]) => {
    setLastSourceConfigs(configs)
    begin(configs)
  }

  const dragRef = useRef<{
    side: 'left' | 'right'
    startX: number
    startWidth: number
  } | null>(null)

  // Document-level listeners that drive the resize while dragging.
  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current
      if (!d) return
      const delta = e.clientX - d.startX
      if (d.side === 'left') {
        setLeftWidth(Math.max(LEFT_MIN, Math.min(LEFT_MAX, d.startWidth + delta)))
      } else {
        // Right separator: dragging left widens the right panel.
        setRightWidth(Math.max(RIGHT_MIN, Math.min(RIGHT_MAX, d.startWidth - delta)))
      }
    }

    const onUp = () => {
      if (!dragRef.current) return
      dragRef.current = null
      setDragging(false)
      document.body.style.userSelect = ''
    }

    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
  }, [])

  const startDrag = (side: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault()
    setDragging(true)
    document.body.style.userSelect = 'none'
    dragRef.current = {
      side,
      startX: e.clientX,
      startWidth: side === 'left' ? leftWidth : rightWidth,
    }
  }

  const modals = (
    <>
      {showRescrapeModal && (
        <RescrapeModal
          sources={sources}
          lastSourceConfigs={lastSourceConfigs}
          onConfirm={(configs) => { setShowRescrapeModal(false); setSelected(null); handleBegin(configs) }}
          onCancel={() => setShowRescrapeModal(false)}
        />
      )}
      {showAutoPreviewWarning && (
        <AutoPreviewWarning
          onConfirm={() => { setShowAutoPreviewWarning(false); setAutoPreviewWarned(true); setAutoPreview(true) }}
          onCancel={() => setShowAutoPreviewWarning(false)}
        />
      )}
      {showBulkModal && (
        <BulkAnalysisModal
          cameras={cameras}
          queueStatus={queueStatus}
          logLines={logLines}
          cameraStates={cameraStates}
          addCamerasToQueue={addCamerasToQueue}
          startWorkers={startWorkers}
          stopWorkers={stopWorkers}
          clearPendingQueue={clearPendingQueue}
          onClose={() => setShowBulkModal(false)}
        />
      )}
    </>
  )

  if (isMobile) {
    return (
      <>
        {modals}
        <MobileLayout
          cameras={cameras}
          selected={selected}
          progress={progress}
          state={state}
          errorMsg={errorMsg}
          initialized={initialized}
          sources={sources}
          autoPreview={autoPreview}
          onSelect={setSelected}
          onAutoPreviewToggle={handleAutoPreviewToggle}
          onBegin={handleBegin}
          onRescrape={() => setShowRescrapeModal(true)}
          showBoot={showBoot}
          onEnter={() => setShowBoot(false)}
        />
      </>
    )
  }

  return (
    <>
      {showBoot && (
        <BootOverlay
          progress={progress}
          state={state}
          errorMsg={errorMsg}
          initialized={initialized}
          sources={sources}
          onBegin={handleBegin}
          onEnter={() => setShowBoot(false)}
        />
      )}

      {modals}

      {/* Transparent full-screen overlay during drag so the Leaflet map
          cannot capture mouse events and break the resize interaction. */}
      {dragging && <div style={styles.dragOverlay} />}

      <div style={{ ...styles.shell, gridTemplateColumns: `${leftWidth}px 4px 1fr 4px ${rightWidth}px` }}>
        <TopBar
          cameras={cameras}
          progress={progress}
          state={state}
          autoPreview={autoPreview}
          onAutoPreviewToggle={handleAutoPreviewToggle}
          onRescrape={() => setShowRescrapeModal(true)}
          aiEnabled={aiEnabled}
          onBulkAnalyze={() => setShowBulkModal(true)}
        />

        <CameraList cameras={cameras} selected={selected} onSelect={setSelected} />

        <div className="hud-sep" style={styles.sep} onMouseDown={(e) => startDrag('left', e)} />

        <MapView cameras={cameras} selected={selected} onSelect={setSelected} />

        <div className="hud-sep" style={styles.sep} onMouseDown={(e) => startDrag('right', e)} />

        <DetailPanel
          camera={selected}
          autoPreview={autoPreview}
          aiEnabled={aiEnabled}
          cameraStates={cameraStates}
          addCamerasToQueue={addCamerasToQueue}
        />
      </div>
    </>
  )
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'grid',
    // gridTemplateColumns is set dynamically via inline spread
    gridTemplateRows: '42px 1fr',
    height: '100vh',
    rowGap: 1,
    background: 'var(--border)', // row gap color
  },
  sep: {
    background: 'var(--border-lit)',
    cursor: 'col-resize',
  },
  dragOverlay: {
    position: 'fixed', inset: 0,
    zIndex: 9998,
    cursor: 'col-resize',
  },
}
