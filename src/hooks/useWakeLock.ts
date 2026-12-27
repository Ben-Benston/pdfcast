import { useEffect } from 'react'

/** Stops the screen from sleeping while the page is open, where the browser allows it. */
export function useWakeLock() {
    useEffect(() => {
        let lock: WakeLockSentinel | null = null
        const request = () => {
            if (document.visibilityState !== 'visible') return
            navigator.wakeLock?.request('screen').then(l => { lock = l }).catch(() => {})
        }
        request()
        document.addEventListener('visibilitychange', request)
        return () => {
            document.removeEventListener('visibilitychange', request)
            lock?.release().catch(() => {})
        }
    }, [])
}
