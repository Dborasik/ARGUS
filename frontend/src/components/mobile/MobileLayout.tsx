// components/mobile/MobileLayout.tsx
// Mobile root component. Replaces the 5-column desktop grid with a
// single-panel tabbed view: MAP | LIST | DETAIL.
// All three desktop panels are reused unchanged — they just fill
// the full screen instead of a grid column.

import { useState } from 'react'
import type { Camera, ScrapeProgress, Source, ScrapeSourceConfig } from '../../types'
import type { ScrapeState } from '../../hooks/useScrape'
import { MobileTopBar } from './MobileTopBar'
import { MobileTabBar } from './MobileTabBar'
import type { Tab } from './MobileTabBar'
import { BootOverlay } from '../BootOverlay'
import { MapView } from '../MapView'
import { CameraList } from '../CameraList'
import { DetailPanel } from '../DetailPanel'

interface Props {
  cameras: Camera[]
  selected: Camera | null
  progress: ScrapeProgress | null
  state: ScrapeState
  errorMsg: string | null
  initialized: boolean
  sources: Source[]
  autoPreview: boolean
  onSelect: (c: Camera | null) => void
  onAutoPreviewToggle: () => void
  onRescrape: () => void
  showBoot: boolean
  onEnter: () => void
  onBegin: (configs: ScrapeSourceConfig[]) => void
}

export function MobileLayout({
  cameras,
  selected,
  progress,
  state,
  errorMsg,
  initialized,
  sources,
  autoPreview,
  onSelect,
  onAutoPreviewToggle,
  onRescrape,
  showBoot,
  onEnter,
  onBegin,
}: Props) {
  const [tab, setTab] = useState<Tab>('map')

  // Selecting a camera from the map or list auto-navigates to the detail tab.
  const handleSelect = (cam: Camera) => {
    onSelect(cam)
    setTab('detail')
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
          onBegin={onBegin}
          onEnter={onEnter}
        />
      )}

      <div style={styles.shell}>
        <MobileTopBar
          progress={progress}
          state={state}
          autoPreview={autoPreview}
          onAutoPreviewToggle={onAutoPreviewToggle}
          onRescrape={onRescrape}
        />

        <div style={styles.content}>
          {tab === 'map'    && <MapView    cameras={cameras} selected={selected} onSelect={handleSelect} />}
          {tab === 'list'   && <CameraList cameras={cameras} selected={selected} onSelect={handleSelect} />}
          {tab === 'detail' && <DetailPanel camera={selected} autoPreview={autoPreview} />}
        </div>

        <MobileTabBar active={tab} onChange={setTab} hasSelection={!!selected} />
      </div>
    </>
  )
}

const styles: Record<string, React.CSSProperties> = {
  shell: {
    display: 'flex', flexDirection: 'column',
    height: '100dvh', overflow: 'hidden',
  },
  // paddingBottom reserves space for the fixed tab bar (48px + safe area).
  // The actual tab bar is position:fixed, so content would otherwise scroll
  // beneath it without this padding.
  content: {
    flex: 1, overflow: 'hidden',
    paddingBottom: 'calc(48px + env(safe-area-inset-bottom))',
  },
}
