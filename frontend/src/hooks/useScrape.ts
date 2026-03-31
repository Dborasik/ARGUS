// hooks/useScrape.ts
// Manages the full scrape lifecycle: probe → trigger → SSE progress → camera fetch.
//
// On mount the hook calls /api/scrape/status so that refreshing the page
// reconnects to any in-flight or already-completed scrape without losing state.
// While a scrape is running, cameras are polled on a fixed interval so the
// map and list stay live even if the user enters the platform before it finishes.

import { useState, useCallback, useRef, useEffect } from 'react'
import { startScrape, subscribeToProgress, fetchCameras, fetchScrapeStatus } from '../utils/api'
import type { Camera, ScrapeProgress, ScrapeSourceConfig } from '../types'

export type ScrapeState = 'idle' | 'running' | 'done' | 'error'

/** How often (ms) to poll /api/cameras while a scrape is in progress. */
const POLL_INTERVAL_MS = 10_000

interface UseScrapeResult {
  cameras: Camera[]
  progress: ScrapeProgress | null
  state: ScrapeState
  errorMsg: string | null
  /** True once the mount probe has resolved; use to avoid a flash of the idle UI. */
  initialized: boolean
  /** Start a new scrape with the given source configs. */
  begin: (configs: ScrapeSourceConfig[]) => void
}

export function useScrape(): UseScrapeResult {
  const [cameras, setCameras] = useState<Camera[]>([])
  const [progress, setProgress] = useState<ScrapeProgress | null>(null)
  const [state, setState] = useState<ScrapeState>('idle')
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [initialized, setInitialized] = useState(false)
  const unsubRef = useRef<(() => void) | null>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const stopPoll = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current)
      pollRef.current = null
    }
  }, [])

  const startPoll = useCallback(() => {
    stopPoll()
    pollRef.current = setInterval(async () => {
      try {
        setCameras(await fetchCameras())
      } catch {
        // Non-fatal — next tick will retry.
      }
    }, POLL_INTERVAL_MS)
  }, [stopPoll])

  /**
   * Open the SSE stream and wire up progress/done/error handling.
   * Call this any time we know a scrape is (or is about to be) running.
   *
   * `seenRunning` guards against the stale terminal event the backend sends
   * immediately on SSE connection (the previous scrape's final status). We
   * only act on 'done' or 'error' after receiving at least one 'running'
   * event, confirming we're listening to the *new* scrape.
   */
  const listen = useCallback(() => {
    unsubRef.current?.()
    let seenRunning = false
    unsubRef.current = subscribeToProgress(
      async (p) => {
        setProgress(p)
        if (p.status === 'running') {
          seenRunning = true
          setState('running')
        } else if (p.status === 'done') {
          if (!seenRunning) return
          setState('done')
          stopPoll()
          unsubRef.current?.()
          try {
            setCameras(await fetchCameras())
          } catch (e) {
            setErrorMsg(String(e))
            setState('error')
          }
        } else if (p.status === 'error') {
          if (!seenRunning) return
          setState('error')
          stopPoll()
          setErrorMsg(p.error ?? 'Unknown scrape error')
          unsubRef.current?.()
        }
      },
      () => {
        setState('error')
        stopPoll()
        setErrorMsg('SSE connection lost')
        unsubRef.current?.()
      },
    )
  }, [stopPoll])

  // ── Mount probe ─────────────────────────────────────────────────────────────
  // Check backend state immediately so a page refresh reconnects to whatever
  // was already happening rather than resetting to idle.
  //
  // `cancelled` prevents React Strict Mode's double-invocation from processing
  // a stale probe result: cleanup sets cancelled=true before the remount fires
  // its own probe, so only the second (final) run's result is applied.
  useEffect(() => {
    let cancelled = false

    async function probe() {
      try {
        const status = await fetchScrapeStatus()
        if (cancelled) return

        if (status.status === 'running') {
          setState('running')
          setProgress(status)
          startPoll()
          listen()
        } else if (status.status === 'done') {
          setState('done')
          setProgress(status)
          const cameras = await fetchCameras()
          if (cancelled) return
          setCameras(cameras)
        } else if (status.status === 'error') {
          setState('error')
          setErrorMsg(status.error ?? 'Previous scrape failed')
          setProgress(status)
        }
        // idle: leave defaults — show boot overlay with begin button
      } catch {
        // Backend unreachable on mount — leave idle, user will see the error
        // when they try to begin.
      } finally {
        if (!cancelled) setInitialized(true)
      }
    }

    probe()

    return () => {
      cancelled = true
      unsubRef.current?.()
      stopPoll()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps — intentional mount-only

  // ── begin ───────────────────────────────────────────────────────────────────
  const begin = useCallback((configs: ScrapeSourceConfig[]) => {
    if (state === 'running') return

    setState('running')
    setProgress(null) // clear stale progress from the previous scrape immediately
    setErrorMsg(null)
    startPoll()
    listen()

    // Empty array means "use backend defaults" (all available+enabled sources)
    startScrape(configs.length > 0 ? configs : undefined).catch((e) => {
      setState('error')
      stopPoll()
      setErrorMsg(String(e))
      unsubRef.current?.()
    })
  }, [state, startPoll, listen, stopPoll])

  return { cameras, progress, state, errorMsg, initialized, begin }
}
