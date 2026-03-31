// hooks/useAI.ts
// Manages per-camera AI state for the DetailPanel:
//   - Intelligence brief streaming (direct SSE via POST)
//   - Scene analysis (delegates to useAnalysisQueue)
//
// Resets state automatically when the selected camera changes.

import { useState, useEffect, useRef, useCallback } from 'react'
import { streamIntelBrief } from '../utils/api'

export type IntelState = 'idle' | 'streaming' | 'done' | 'error'

export interface UseAIResult {
  intelState: IntelState
  intelContent: string
  intelError: string | undefined
  triggerIntel: () => void
  resetIntel: () => void
}

export function useAI(cameraId: string | null): UseAIResult {
  const [intelState, setIntelState] = useState<IntelState>('idle')
  const [intelContent, setIntelContent] = useState('')
  const [intelError, setIntelError] = useState<string | undefined>(undefined)
  // Holds the current unsubscribe function so we can cancel on unmount/camera change
  const unsubscribeRef = useRef<(() => void) | null>(null)

  // Reset intel state whenever the selected camera changes
  useEffect(() => {
    unsubscribeRef.current?.()
    unsubscribeRef.current = null
    setIntelState('idle')
    setIntelContent('')
    setIntelError(undefined)
  }, [cameraId])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      unsubscribeRef.current?.()
    }
  }, [])

  const triggerIntel = useCallback(() => {
    if (!cameraId || intelState === 'streaming') return

    // Cancel any in-flight request
    unsubscribeRef.current?.()
    setIntelState('streaming')
    setIntelContent('')
    setIntelError(undefined)

    const unsubscribe = streamIntelBrief(
      cameraId,
      (chunk) => {
        setIntelContent((prev) => prev + chunk)
      },
      (error) => {
        if (error) {
          setIntelState('error')
          setIntelError(error)
        } else {
          setIntelState('done')
        }
        unsubscribeRef.current = null
      },
      () => {
        setIntelState('error')
        setIntelError('Connection failed')
        unsubscribeRef.current = null
      },
    )

    unsubscribeRef.current = unsubscribe
  }, [cameraId, intelState])

  const resetIntel = useCallback(() => {
    unsubscribeRef.current?.()
    unsubscribeRef.current = null
    setIntelState('idle')
    setIntelContent('')
    setIntelError(undefined)
  }, [])

  return { intelState, intelContent, intelError, triggerIntel, resetIntel }
}
