// hooks/useIsMobile.ts
// Returns true when the viewport is narrower than the mobile breakpoint.
// Updates reactively on window resize.

import { useState, useEffect } from 'react'

const BREAKPOINT = 1100

export function useIsMobile(): boolean {
  const [mobile, setMobile] = useState(() => window.innerWidth < BREAKPOINT)

  useEffect(() => {
    const handler = () => setMobile(window.innerWidth < BREAKPOINT)
    window.addEventListener('resize', handler)
    return () => window.removeEventListener('resize', handler)
  }, [])

  return mobile
}
