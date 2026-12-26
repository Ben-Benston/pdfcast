import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Document, Page, pdfjs } from 'react-pdf'
import { getRoom } from '../utils/api'
import type { Room } from '../types/index'
import { hashPassword } from '../utils/crypto'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
).toString()

export default function Display() {
    const { roomCode } = useParams()
    const navigate = useNavigate()
    const [room, setRoom] = useState<Room | null>(null)
    const [scrollPos, setScrollPos] = useState(0)
    const containerRef = useRef<HTMLDivElement>(null)
    const [error, setError] = useState(false)
    const [authorized, setAuthorized] = useState(false)
    const [passwordInput, setPasswordInput] = useState('')
    const [passwordError, setPasswordError] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        if (/Mobi|Android/i.test(navigator.userAgent)) {
            navigate('/')
        }
    }, [navigate])

    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (e.key === 'Escape') navigate('/')
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [navigate])

    async function checkAuth(fetchedRoom: Room) {
        if (!fetchedRoom.roomPassword) {
            setAuthorized(true)
        }
    }

    useEffect(() => {
        let isMounted = true
        let timeoutId: ReturnType<typeof setTimeout> | undefined

        // Poll fast while pages are moving, slower after 5 quiet minutes to save free-tier usage
        let lastState = ''
        let lastChange = Date.now()

        async function pollRoom() {
            if (!roomCode || !/^\d{6}$/.test(roomCode)) {
                setError(true)
                return
            }

            try {
                const data = await getRoom(roomCode)
                if (!isMounted) return

                if (!data) {
                    setError(true)
                    return
                }

                const state = `${data.currentPage}|${data.zoomLevel}|${data.scrollPosition}`
                if (state !== lastState) {
                    lastState = state
                    lastChange = Date.now()
                }

                setRoom(prev => {
                    if (!prev) {
                        checkAuth(data)
                        setScrollPos(data.scrollPosition)
                        return data
                    }
                    if (
                        prev.currentPage !== data.currentPage ||
                        prev.zoomLevel !== data.zoomLevel ||
                        prev.scrollPosition !== data.scrollPosition
                    ) {
                        setScrollPos(data.scrollPosition)
                        return data
                    }
                    return prev
                })
            } catch (err) {
                console.error('Error syncing room:', err)
            } finally {
                if (isMounted) {
                    const idle = Date.now() - lastChange > 5 * 60 * 1000
                    timeoutId = setTimeout(pollRoom, idle ? 1000 : 400)
                }
            }
        }

        pollRoom()

        return () => {
            isMounted = false
            clearTimeout(timeoutId)
        }
    }, [roomCode])

    useEffect(() => {
        containerRef.current?.scrollTo({
            top: scrollPos,
            behavior: 'smooth'
        })
    }, [scrollPos])

    function getPageWidth() {
        if (!room) return window.innerWidth
        switch (room.zoomLevel) {
            case 'fit': return undefined
            case '40': return window.innerWidth * 0.4
            case '50': return window.innerWidth * 0.5
            case '60': return window.innerWidth * 0.6
            case '75': return window.innerWidth * 0.75
            case '100': return window.innerWidth
            case '125': return window.innerWidth * 1.25
            default: return window.innerWidth
        }
    }

    if (error) return (
        <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4">
            <a href="/"><h1 className="text-white text-4xl font-bold tracking-tight">Relay PDF</h1></a>
            <p className="text-red-400">Room not found.</p>
        </div>
    )

    if (!room) return (
        <div className="min-h-screen bg-black flex flex-col items-center justify-center gap-4">
            <a href="/"><h1 className="text-white text-4xl font-bold tracking-tight">Relay PDF</h1></a>
            <p className="text-gray-400">Waiting for room...</p>
        </div>
    )

    if (!authorized && room?.roomPassword) return (
        <div className="min-h-screen bg-gray-950 flex items-center justify-center">
            <div className="bg-gray-900 rounded-2xl p-8 flex flex-col gap-4 w-full max-w-sm mx-4">
                <h2 className="text-white text-xl font-semibold">Enter Room Password</h2>
                <div className="flex items-center gap-2">
                    <input
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Password"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        className="flex-1 bg-gray-800 text-white px-4 py-3 rounded-xl outline-none placeholder-gray-600"
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                                hashPassword(passwordInput).then(hashed => {
                                    if (hashed === room.roomPassword) {
                                        setAuthorized(true)
                                    } else {
                                        setPasswordError(true)
                                    }
                                })
                            }
                        }}
                    />
                    <button onClick={() => setShowPassword(!showPassword)} className="text-gray-400 px-3">
                        {showPassword ? '🙈' : '👁️'}
                    </button>
                </div>
                {passwordError && <p className="text-red-400 text-sm">Incorrect password</p>}
                <button onClick={async () => {
                    const hashed = await hashPassword(passwordInput)
                    if (hashed === room.roomPassword) {
                        setAuthorized(true)
                    } else {
                        setPasswordError(true)
                    }
                }}
                    className="bg-blue-600 hover:bg-blue-700 text-white py-3 rounded-xl transition-colors"
                >
                    Enter
                </button>
            </div>
        </div>
    )

    return (
        <div
            ref={containerRef}
            className="h-screen bg-black overflow-y-auto flex justify-center hide-scrollbar"
        >
            <Document
                key={attempt}
                file={room.pdfUrl}
                // A dropped connection must not leave the screen stuck on an error
                onLoadError={() => setTimeout(() => setAttempt(n => n + 1), Math.min(3000 * 2 ** attempt, 30000))}
                error={<p className="text-gray-500 text-sm self-center">Reconnecting...</p>}
                loading={
                    <div className="h-screen w-screen bg-black flex items-center justify-center">
                        <div className="w-10 h-10 border-4 border-gray-800 border-t-blue-500 rounded-full animate-spin" />
                    </div>
                }
            >
                <Page
                    pageNumber={room.currentPage}
                    width={room.zoomLevel !== 'fit' ? getPageWidth() : undefined}
                    height={room.zoomLevel === 'fit' ? window.innerHeight : undefined}
                    renderTextLayer={false}
                    renderAnnotationLayer={false}
                    loading={<Page
                        pageNumber={Math.max(room.currentPage - 1, 1)}
                        width={room.zoomLevel !== 'fit' ? getPageWidth() : undefined}
                        height={room.zoomLevel === 'fit' ? window.innerHeight : undefined}
                        renderTextLayer={false}
                        renderAnnotationLayer={false}
                        loading={<></>}
                    />}
                />
            </Document>
        </div>
    )
}
