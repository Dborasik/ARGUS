// hooks/useAnalysisQueue.ts
// Manages analysis queue state: SSE subscription, per-camera state tracking,
// and queue control actions. Shared by DetailPanel and BulkAnalysisModal.
//
// Must be instantiated once in App.tsx and passed down via props so the SSE
// connection persists across component tree changes.

import { useState, useEffect, useCallback, useRef } from 'react'
import type { Camera, QueueProgressEvent, QueueStatus } from '../types'
import {
  addToQueue,
  clearQueue,
  fetchQueueStatus,
  removeFromQueue,
  startQueueWorkers,
  stopQueueWorkers,
  subscribeToQueueProgress,
} from '../utils/api'

export interface QueueCameraState {
  state: 'pending' | 'processing' | 'done' | 'failed'
}

export interface UseAnalysisQueueResult {
  queueStatus: QueueStatus
  logLines: string[]
  /** Per-camera state map — use to show QUEUED / PROCESSING / DONE / FAILED labels. */
  cameraStates: Map<string, QueueCameraState['state']>
  addCamerasToQueue: (cameraIds: string[]) => Promise<void>
  removeCameraFromQueue: (cameraId: string) => Promise<void>
  startWorkers: () => Promise<void>
  stopWorkers: () => Promise<void>
  clearPendingQueue: () => Promise<void>
}

const DEFAULT_STATUS: QueueStatus = {
  pending: 0,
  processing: 0,
  done: 0,
  failed: 0,
  running: false,
  workers: 3,
}

const MAX_LOG_LINES = 500

export function useAnalysisQueue(
  aiEnabled: boolean,
  onCameraUpdate: (camera: Camera) => void,
): UseAnalysisQueueResult {
  const [queueStatus, setQueueStatus] = useState<QueueStatus>(DEFAULT_STATUS)
  const [logLines, setLogLines] = useState<string[]>([])
  const [cameraStates, setCameraStates] = useState<Map<string, QueueCameraState['state']>>(
    new Map(),
  )
  // Stable ref for onCameraUpdate to avoid stale closure in SSE handler
  const onUpdateRef = useRef(onCameraUpdate)
  onUpdateRef.current = onCameraUpdate

  const appendLog = useCallback((line: string) => {
    setLogLines((prev) => {
      const next = [...prev, line]
      return next.length > MAX_LOG_LINES ? next.slice(-MAX_LOG_LINES) : next
    })
  }, [])

  const handleEvent = useCallback(
    (event: QueueProgressEvent) => {
      // Update aggregate status
      setQueueStatus({
        pending: event.pending,
        processing: event.processing,
        done: event.done,
        failed: event.failed,
        running: event.running,
        workers: event.workers,
      })

      // Append log line if present
      if (event.log) appendLog(event.log)

      // Update per-camera state map
      if (event.started_camera_id) {
        setCameraStates((prev) => {
          const next = new Map(prev)
          next.set(event.started_camera_id!, 'processing')
          return next
        })
      }
      if (event.completed_camera_id && event.completed_state) {
        const cid = event.completed_camera_id
        const state = event.completed_state as 'done' | 'failed'
        setCameraStates((prev) => {
          const next = new Map(prev)
          next.set(cid, state)
          return next
        })

        // Re-fetch the updated camera record when analysis completes successfully
        if (state === 'done') {
          fetch(`/api/cameras/${encodeURIComponent(cid)}`)
            .then((r) => (r.ok ? r.json() : null))
            .then((cam) => {
              if (cam) onUpdateRef.current(cam as Camera)
            })
            .catch(() => undefined)
        }
      }
    },
    [appendLog],
  )

  useEffect(() => {
    if (!aiEnabled) return

    // Fetch initial status
    fetchQueueStatus()
      .then(setQueueStatus)
      .catch(() => undefined)

    // Subscribe to live events
    const unsubscribe = subscribeToQueueProgress(handleEvent, () => undefined)
    return unsubscribe
  }, [aiEnabled, handleEvent])

  const addCamerasToQueue = useCallback(async (cameraIds: string[]) => {
    const { queued } = await addToQueue(cameraIds)
    if (queued > 0) {
      // Optimistically mark as pending in local state
      setCameraStates((prev) => {
        const next = new Map(prev)
        for (const id of cameraIds) {
          const current = prev.get(id)
          if (!current || current === 'done' || current === 'failed') {
            next.set(id, 'pending')
          }
        }
        return next
      })
      // Auto-start workers so single-camera analysis from DetailPanel works
      // without requiring the user to open BulkAnalysisModal first.
      // start_workers is idempotent on the server — safe to call unconditionally.
      startQueueWorkers().catch(() => undefined)
    }
  }, [])

  const removeCameraFromQueue = useCallback(async (cameraId: string) => {
    await removeFromQueue(cameraId)
    setCameraStates((prev) => {
      const next = new Map(prev)
      next.delete(cameraId)
      return next
    })
  }, [])

  const startWorkers = useCallback(async () => {
    await startQueueWorkers()
  }, [])

  const stopWorkers = useCallback(async () => {
    await stopQueueWorkers()
  }, [])

  const clearPendingQueue = useCallback(async () => {
    await clearQueue()
    // Remove pending entries from local state
    setCameraStates((prev) => {
      const next = new Map(prev)
      for (const [id, state] of next) {
        if (state === 'pending') next.delete(id)
      }
      return next
    })
  }, [])

  return {
    queueStatus,
    logLines,
    cameraStates,
    addCamerasToQueue,
    removeCameraFromQueue,
    startWorkers,
    stopWorkers,
    clearPendingQueue,
  }
}
