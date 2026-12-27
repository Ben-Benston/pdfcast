import { useCallback, useEffect, useRef, useState } from 'react'
import { getRoom, updateRoom } from '../utils/api'
import type { Room } from '../types/index'

export type RoomUpdate = Partial<Pick<Room, 'currentPage' | 'zoomLevel' | 'scrollPosition'>>

const IDLE_AFTER = 15 * 60 * 1000
const GIVE_UP_AFTER = 15_000
const stampOf = (r: Room) => `${r.currentPage}|${r.zoomLevel}|${r.scrollPosition}`

/**
 * Keeps a room in step with the server and sends changes to it.
 * Changes show at once, are sent one at a time (so they cannot arrive out of order)
 * and are retried if the network drops.
 */
export function useLiveRoom(roomCode: string | undefined, pollEvery: number, resyncIfNotSent: boolean) {
    const [room, setRoom] = useState<Room | null>(null)
    const [missing, setMissing] = useState(false)
    const [offline, setOffline] = useState(false)
    const [unsent, setUnsent] = useState(false)
    const updateRef = useRef<(change: RoomUpdate) => void>(() => {})

    useEffect(() => {
        if (!roomCode || !/^\d{6}$/.test(roomCode)) return
        const code = roomCode
        let stopped = false
        let current: Room | null = null
        let pending: RoomUpdate | null = null
        let pendingSince = 0
        let sending = false
        let polls = 0
        let ignoreStartedBefore = 0
        let serverStamp = ''
        let lastChange = Date.now()
        let lastContact = Date.now()
        let timer: ReturnType<typeof setTimeout> | undefined

        const show = (next: Room) => {
            current = next
            setRoom(next)
        }

        async function poll() {
            if (polls >= 3 || sending || pending) return
            const started = Date.now()
            polls++
            try {
                const data = await getRoom(code)
                if (stopped) return
                lastContact = Date.now()
                setOffline(false)
                if (!data) {
                    // Deleted or expired: stop asking, so a forgotten tab does not use up quota
                    stopped = true
                    clearTimeout(timer)
                    setMissing(true)
                    return
                }
                // Skip answers that are older than what is already on screen
                if (started < ignoreStartedBefore || sending || pending) return
                ignoreStartedBefore = started
                if (stampOf(data) !== serverStamp) {
                    serverStamp = stampOf(data)
                    lastChange = Date.now()
                    show(data)
                }
            } catch (err) {
                console.error('Error syncing room:', err)
                if (!stopped && Date.now() - lastContact > 3000) setOffline(true)
            } finally {
                polls--
            }
        }

        async function send() {
            if (sending || !pending || stopped) return
            sending = true
            const body = pending
            pending = null
            try {
                const saved = await updateRoom(code, body)
                serverStamp = stampOf(saved)
                ignoreStartedBefore = Date.now()
                lastContact = Date.now()
                if (!pending) pendingSince = 0
                setUnsent(false)
                setOffline(false)
            } catch (err) {
                console.error('Failed to update room:', err)
                setUnsent(true)
                pending = { ...body, ...(pending as RoomUpdate | null) }
                await new Promise(done => setTimeout(done, 700))
                // Do not replay a very old tap over whatever has happened since
                if (Date.now() - pendingSince > GIVE_UP_AFTER) {
                    pending = null
                    pendingSince = 0
                    if (resyncIfNotSent) serverStamp = ''
                }
            } finally {
                sending = false
                if (pending) send()
            }
        }

        updateRef.current = change => {
            if (!current) return
            show({ ...current, ...change })
            pending = { ...pending, ...change }
            pendingSince ||= Date.now()
            lastChange = Date.now()
            send()
        }

        function tick() {
            if (stopped) return
            poll()
            const idle = Date.now() - lastChange > IDLE_AFTER
            timer = setTimeout(tick, idle ? Math.max(pollEvery, 1000) : pollEvery)
        }
        const wake = () => { if (!stopped && document.visibilityState === 'visible') poll() }
        tick()
        document.addEventListener('visibilitychange', wake)
        window.addEventListener('online', wake)

        return () => {
            stopped = true
            clearTimeout(timer)
            document.removeEventListener('visibilitychange', wake)
            window.removeEventListener('online', wake)
        }
    }, [roomCode, pollEvery, resyncIfNotSent])

    const update = useCallback((change: RoomUpdate) => updateRef.current(change), [])
    return { room, missing, offline, unsent, update }
}
