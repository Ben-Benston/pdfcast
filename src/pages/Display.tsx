import { useEffect, useState, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Document, Page } from 'react-pdf'
import { useLiveRoom } from '../hooks/useLiveRoom'
import { useWakeLock } from '../hooks/useWakeLock'
import { PDF_OPTIONS } from '../utils/pdf'
import { hashPassword } from '../utils/crypto'

export default function Display() {
    const { roomCode } = useParams()
    const navigate = useNavigate()
    const { room, missing: notFound, offline, unsent, update } = useLiveRoom(roomCode, 250, false)
    const missing = notFound || !/^\d{6}$/.test(roomCode ?? '')
    const containerRef = useRef<HTMLDivElement>(null)
    const [unlocked, setAuthorized] = useState(false)
    const authorized = unlocked || (room !== null && !room.roomPassword)
    const [passwordInput, setPasswordInput] = useState('')
    const [passwordError, setPasswordError] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    const [attempt, setAttempt] = useState(0)
    const [numPages, setNumPages] = useState(0)
    const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight })
    const lastEscape = useRef(0)
    useWakeLock()

    useEffect(() => {
        if (/Mobi|Android/i.test(navigator.userAgent)) {
            navigate('/')
        }
    }, [navigate])

    // Redraw when the window changes, e.g. on entering full screen
    useEffect(() => {
        const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight })
        window.addEventListener('resize', onResize)
        return () => window.removeEventListener('resize', onResize)
    }, [])

    // Backup control from this computer's keyboard or a presentation clicker
    useEffect(() => {
        function handleKeyDown(e: KeyboardEvent) {
            if (e.target instanceof HTMLInputElement) return
            if (e.key === 'Escape') {
                // Twice, so one stray press cannot drop the display mid-event
                if (Date.now() - lastEscape.current < 1500) navigate('/')
                lastEscape.current = Date.now()
                return
            }
            if (e.key === 'f' || e.key === 'F') {
                if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
                else document.documentElement.requestFullscreen().catch(() => {})
                return
            }
            if (!room || !authorized) return
            const page = room.currentPage
            if (['ArrowRight', 'PageDown', ' '].includes(e.key)) {
                if (!numPages || page < numPages) update({ currentPage: page + 1, scrollPosition: 0 })
            } else if (['ArrowLeft', 'PageUp'].includes(e.key)) {
                if (page > 1) update({ currentPage: page - 1, scrollPosition: 0 })
            } else if (e.key === 'ArrowDown') {
                update({ scrollPosition: room.scrollPosition + 100 })
            } else if (e.key === 'ArrowUp') {
                update({ scrollPosition: Math.max(0, room.scrollPosition - 100) })
            } else {
                return
            }
            e.preventDefault()
        }
        window.addEventListener('keydown', handleKeyDown)
        return () => window.removeEventListener('keydown', handleKeyDown)
    }, [navigate, room, authorized, numPages, update])

    useEffect(() => {
        containerRef.current?.scrollTo({ top: room?.scrollPosition ?? 0, behavior: 'smooth' })
    }, [room?.scrollPosition, room?.currentPage, room?.zoomLevel])

    function getPageWidth(zoom: string) {
        const scale = { '40': 0.4, '50': 0.5, '60': 0.6, '75': 0.75, '100': 1, '125': 1.25 }[zoom] ?? 1
        return size.width * scale
    }

    if (missing) return (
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

    if (!authorized && room.roomPassword) return (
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

    const fit = room.zoomLevel === 'fit'
    // The neighbours are drawn out of sight so the next tap shows them at once
    const pages = [room.currentPage - 1, room.currentPage, room.currentPage + 1]
        .filter(n => n === room.currentPage || (n >= 1 && n <= numPages))

    return (
        <div
            ref={containerRef}
            className="h-screen bg-black overflow-y-auto flex justify-center hide-scrollbar"
        >
            <Document
                key={attempt}
                file={room.pdfUrl}
                options={PDF_OPTIONS}
                className="relative"
                onLoadSuccess={pdf => setNumPages(pdf.numPages)}
                // A dropped connection must not leave the screen stuck on an error
                onLoadError={() => setTimeout(() => setAttempt(n => n + 1), Math.min(3000 * 2 ** attempt, 30000))}
                error={<p className="text-gray-500 text-sm self-center">Reconnecting...</p>}
                loading={
                    <div className="h-screen w-screen bg-black flex items-center justify-center">
                        <div className="w-10 h-10 border-4 border-gray-800 border-t-blue-500 rounded-full animate-spin" />
                    </div>
                }
            >
                {pages.map(n => (
                    <div
                        key={n}
                        className={n === room.currentPage ? '' : 'absolute top-0 left-0 h-0 overflow-hidden invisible'}
                    >
                        <Page
                            pageNumber={n}
                            width={fit ? undefined : getPageWidth(room.zoomLevel)}
                            height={fit ? size.height : undefined}
                            renderTextLayer={false}
                            renderAnnotationLayer={false}
                            loading={<></>}
                        />
                    </div>
                ))}
            </Document>
            {(offline || unsent) && (
                <span title="Connection lost, retrying" className="fixed bottom-2 right-2 w-3 h-3 rounded-full bg-red-600" />
            )}
        </div>
    )
}
