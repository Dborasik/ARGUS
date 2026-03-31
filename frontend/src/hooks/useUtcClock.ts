// hooks/useUtcClock.ts
import { useState, useEffect } from 'react'

function utcString(): string {
  return new Date().toUTCString().slice(17, 25) + ' UTC'
}

export function useUtcClock(): string {
  const [time, setTime] = useState(utcString)
  useEffect(() => {
    const id = setInterval(() => setTime(utcString()), 1000)
    return () => clearInterval(id)
  }, [])
  return time
}
