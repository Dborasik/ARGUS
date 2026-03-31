// utils/api.ts
// All HTTP interactions with the backend API.

import type { Camera, QueueProgressEvent, QueueStatus, ScrapeProgress, Source, ScrapeSourceConfig } from '../types'

const BASE = '/api'

/** Return all available source plugins and their metadata. */
export async function fetchSources(): Promise<Source[]> {
  const res = await fetch(`${BASE}/sources`)
  if (!res.ok) throw new Error(`Failed to fetch sources: ${res.status}`)
  return res.json() as Promise<Source[]>
}

/**
 * Trigger a scrape run.
 * Pass configs to specify which sources run and their scrape mode (clear/merge).
 * Omit to use all available+enabled-by-default sources with mode=clear.
 * Returns silently on 409 (scrape already running).
 */
export async function startScrape(configs?: ScrapeSourceConfig[]): Promise<void> {
  const hasConfigs = configs && configs.length > 0
  const res = await fetch(`${BASE}/scrape/start`, {
    method: 'POST',
    headers: hasConfigs ? { 'Content-Type': 'application/json' } : undefined,
    body: hasConfigs ? JSON.stringify({ sources: configs }) : undefined,
  })
  if (!res.ok && res.status !== 409) {
    throw new Error(`Failed to start scrape: ${res.status}`)
  }
}

/** Fetch the current scrape state without opening an SSE connection. */
export async function fetchScrapeStatus(): Promise<ScrapeProgress> {
  const res = await fetch(`${BASE}/scrape/status`)
  if (!res.ok) throw new Error(`Failed to fetch scrape status: ${res.status}`)
  return res.json() as Promise<ScrapeProgress>
}

/** Fetch all cameras currently in the store. */
export async function fetchCameras(): Promise<Camera[]> {
  const res = await fetch(`${BASE}/cameras`)
  if (!res.ok) throw new Error(`Failed to fetch cameras: ${res.status}`)
  return res.json() as Promise<Camera[]>
}

/**
 * Subscribe to scrape progress via Server-Sent Events.
 * Returns an unsubscribe function.
 */
export function subscribeToProgress(
  onProgress: (p: ScrapeProgress) => void,
  onError: (e: Event) => void,
): () => void {
  const es = new EventSource(`${BASE}/scrape/progress`)
  es.onmessage = (e) => {
    try {
      onProgress(JSON.parse(e.data) as ScrapeProgress)
    } catch {
      // malformed frame — ignore
    }
  }
  es.onerror = onError
  return () => es.close()
}

// ── AI features ───────────────────────────────────────────────────────────────

/** Check whether AI features are enabled on the server. */
export async function fetchAIStatus(): Promise<{ enabled: boolean }> {
  const res = await fetch(`${BASE}/ai/status`)
  if (!res.ok) throw new Error(`Failed to fetch AI status: ${res.status}`)
  return res.json() as Promise<{ enabled: boolean }>
}

/**
 * Stream an OSINT intelligence brief for a camera via SSE.
 * onChunk is called for each streamed text fragment.
 * onDone is called when the stream ends (brief persisted to camera record).
 * onError is called on connection failure or server error.
 * Returns an unsubscribe function.
 */
export function streamIntelBrief(
  cameraId: string,
  onChunk: (chunk: string) => void,
  onDone: (error?: string) => void,
  onError: (e: Event) => void,
): () => void {
  // POST via fetch + ReadableStream since EventSource doesn't support POST.
  const controller = new AbortController()

  ;(async () => {
    try {
      const res = await fetch(`${BASE}/cameras/${encodeURIComponent(cameraId)}/ai/intel`, {
        method: 'POST',
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        onDone(`Server error: ${res.status}`)
        return
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const payload = JSON.parse(line.slice(6)) as {
              chunk: string
              done: boolean
              error?: string
            }
            if (payload.done) {
              onDone(payload.error)
              return
            }
            if (payload.chunk) onChunk(payload.chunk)
          } catch {
            // malformed frame — ignore
          }
        }
      }
      onDone()
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        onError(new Event('error'))
      }
    }
  })()

  return () => controller.abort()
}

/** Add camera IDs to the analysis queue. Returns the count actually queued. */
export async function addToQueue(cameraIds: string[]): Promise<{ queued: number }> {
  const res = await fetch(`${BASE}/ai/queue/add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ camera_ids: cameraIds }),
  })
  if (!res.ok) throw new Error(`Failed to add to queue: ${res.status}`)
  return res.json() as Promise<{ queued: number }>
}

/** Remove a single camera from the pending queue. */
export async function removeFromQueue(cameraId: string): Promise<void> {
  const res = await fetch(`${BASE}/ai/queue/remove`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ camera_id: cameraId }),
  })
  if (!res.ok) throw new Error(`Failed to remove from queue: ${res.status}`)
}

/** Start queue workers. */
export async function startQueueWorkers(): Promise<void> {
  const res = await fetch(`${BASE}/ai/queue/start`, { method: 'POST' })
  if (!res.ok) throw new Error(`Failed to start workers: ${res.status}`)
}

/** Signal queue workers to stop (they finish their current job first). */
export async function stopQueueWorkers(): Promise<void> {
  const res = await fetch(`${BASE}/ai/queue/stop`, { method: 'POST' })
  if (!res.ok) throw new Error(`Failed to stop workers: ${res.status}`)
}

/** Clear all pending items from the queue. */
export async function clearQueue(): Promise<{ cleared: number }> {
  const res = await fetch(`${BASE}/ai/queue`, { method: 'DELETE' })
  if (!res.ok) throw new Error(`Failed to clear queue: ${res.status}`)
  return res.json() as Promise<{ cleared: number }>
}

/** Fetch a snapshot of the current queue state. */
export async function fetchQueueStatus(): Promise<QueueStatus> {
  const res = await fetch(`${BASE}/ai/queue/status`)
  if (!res.ok) throw new Error(`Failed to fetch queue status: ${res.status}`)
  return res.json() as Promise<QueueStatus>
}

/**
 * Subscribe to queue progress via Server-Sent Events.
 * Unlike scrape progress, this stream stays open until explicitly closed.
 * Returns an unsubscribe function.
 */
export function subscribeToQueueProgress(
  onEvent: (e: QueueProgressEvent) => void,
  onError: (e: Event) => void,
): () => void {
  const es = new EventSource(`${BASE}/ai/queue/progress`)
  es.onmessage = (e) => {
    try {
      onEvent(JSON.parse(e.data) as QueueProgressEvent)
    } catch {
      // malformed frame — ignore
    }
  }
  es.onerror = onError
  return () => es.close()
}
