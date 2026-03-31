// components/MapView.tsx
// Leaflet map with camera pins. Each pin is a custom DivIcon so we keep
// the dark aesthetic without any default Leaflet marker images.
// Nearby pins are grouped into clusters via leaflet.markercluster; exact
// overlaps spiderfy on click so every camera remains individually selectable.

import { useEffect, useRef } from 'react'
import L from 'leaflet'
import 'leaflet.markercluster'
import type { Camera } from '../types'

interface Props {
  cameras: Camera[]
  selected: Camera | null
  onSelect: (c: Camera) => void
}

const TILE_URL = 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OSM</a> &copy; <a href="https://carto.com/">CARTO</a>'

function makePin(hasStream: boolean, isSelected: boolean): L.DivIcon {
  const state = isSelected ? 'selected' : hasStream ? 'stream' : 'default'
  return L.divIcon({
    className: '',
    iconSize: [12, 12],
    iconAnchor: [6, 6],
    html: `<div class="argus-pin argus-pin--${state}">${
      isSelected ? '<div class="argus-pin__ripple"></div>' : ''
    }</div>`,
  })
}

export function MapView({ cameras, selected, onSelect }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  // The cluster group owns all markers; markers are never added directly to the map.
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null)
  // camera id → Leaflet marker
  const markersRef = useRef<Map<string, L.Marker>>(new Map())
  // camera id → Camera object — O(1) lookup without touching the cameras array
  const cameraByIdRef = useRef<Map<string, Camera>>(new Map())
  // last selected id — lets the selection effect update only the 2 affected markers
  const selectedIdRef = useRef<string | null>(null)
  // stable wrapper so the cameras effect never re-runs due to a new onSelect reference
  const onSelectRef = useRef(onSelect)
  useEffect(() => { onSelectRef.current = onSelect }, [onSelect])

  // Initialize map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    mapRef.current = L.map(containerRef.current, {
      center: [20, 0],
      zoom: 2,
      zoomControl: true,
      attributionControl: true,
      worldCopyJump: false,
      maxBounds: [[-90, -180], [90, 180]],
      maxBoundsViscosity: 1.0,
    })

    L.tileLayer(TILE_URL, { attribution: TILE_ATTRIBUTION, maxZoom: 19 }).addTo(mapRef.current)

    // Cluster group — styled to match the dark HUD aesthetic.
    clusterRef.current = L.markerClusterGroup({
      // How many pixels apart two markers must be to stay separate at a given zoom.
      // At street-level zoom the pixel distance between real cameras exceeds this
      // naturally, so clusters dissolve without needing disableClusteringAtZoom.
      // Cameras at identical or near-identical coordinates stay clustered at all
      // zoom levels and spiderfy at maxZoom so every one remains individually
      // selectable — which is exactly what we want for stacked cameras.
      maxClusterRadius: 40,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
      // Custom cluster icon: dark panel + accent border, count in HUD font.
      iconCreateFunction(cluster) {
        return L.divIcon({
          className: '',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
          html: `<div class="argus-cluster">${cluster.getChildCount()}</div>`,
        })
      },
    })
    clusterRef.current.addTo(mapRef.current)

    return () => {
      mapRef.current?.remove()
      mapRef.current = null
      clusterRef.current = null
    }
  }, [])

  // Sync markers when camera list changes.
  // onSelect is accessed via ref so this effect doesn't re-run when the prop
  // reference changes (e.g. inline arrow functions in parent components).
  useEffect(() => {
    const cluster = clusterRef.current
    if (!cluster) return

    // Rebuild lookup map
    const byId = new Map(cameras.map((c) => [c.id, c]))
    cameraByIdRef.current = byId

    const existingIds = new Set(markersRef.current.keys())

    // Remove stale markers from the cluster group
    existingIds.forEach((id) => {
      if (!byId.has(id)) {
        const m = markersRef.current.get(id)
        if (m) cluster.removeLayer(m)
        markersRef.current.delete(id)
      }
    })

    // Add only new markers; existing ones are untouched
    const toAdd: L.Marker[] = []
    cameras.forEach((cam) => {
      if (markersRef.current.has(cam.id)) return
      const isSelected = selectedIdRef.current === cam.id
      const marker = L.marker([cam.lat, cam.lng], {
        icon: makePin(!!cam.stream_url, isSelected),
      })
      marker.on('click', () => onSelectRef.current(cam))
      markersRef.current.set(cam.id, marker)
      toAdd.push(marker)
    })

    // Batch-add for performance — one cluster refresh instead of one per marker
    if (toAdd.length > 0) cluster.addLayers(toAdd)
  }, [cameras]) // intentionally omits onSelect — accessed via ref above

  // Update only the two affected markers when selection changes:
  // the previously selected one (deselect) and the newly selected one (select).
  // Never iterates the full marker set.
  useEffect(() => {
    const prevId = selectedIdRef.current
    const nextId = selected?.id ?? null
    if (prevId === nextId) return

    if (prevId) {
      const marker = markersRef.current.get(prevId)
      const cam = cameraByIdRef.current.get(prevId)
      if (marker && cam) marker.setIcon(makePin(!!cam.stream_url, false))
    }
    if (nextId) {
      const marker = markersRef.current.get(nextId)
      const cam = cameraByIdRef.current.get(nextId)
      if (marker && cam) marker.setIcon(makePin(!!cam.stream_url, true))
    }

    selectedIdRef.current = nextId
  }, [selected])

  // Pan to selected
  useEffect(() => {
    if (selected && mapRef.current) {
      mapRef.current.panTo([selected.lat, selected.lng], { animate: true })
    }
  }, [selected])

  return (
    <div
      ref={containerRef}
      style={{ width: '100%', height: '100%', background: 'var(--bg-surface)' }}
    />
  )
}
