import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { Document, Page } from 'react-pdf'
import { useLiveRoom } from '../hooks/useLiveRoom'
import { useWakeLock } from '../hooks/useWakeLock'
import { PDF_OPTIONS } from '../utils/pdf'
import { hashPassword } from '../utils/crypto'

export default function Controller() {
    const { roomCode } = useParams()
    const { room, missing: error, offline, unsent, update: updateRoom } = useLiveRoom(roomCode, 1500, true)
    const [totalPages, setTotalPages] = useState(0)
    const [previewError, setPreviewError] = useState('')
    const [unlocked, setAuthorized] = useState(false)
    const [passwordInput, setPasswordInput] = useState('')
    const [passwordError, setPasswordError] = useState(false)
    const [showPassword, setShowPassword] = useState(false)
    const [jump, setJump] = useState('')
    useWakeLock()

    const isInvalid = !roomCode || !/^\d{6}$/.test(roomCode)
    const authorized = unlocked ||
        (room !== null && (!room.roomPassword || localStorage.getItem(`password-${roomCode}`) === room.roomPassword))

    function goToPage(e: React.FormEvent) {
        e.preventDefault()
        const n = parseInt(jump, 10)
        if (n >= 1) updateRoom({ currentPage: totalPages > 0 ? Math.min(n, totalPages) : n, scrollPosition: 0 })
        setJump('')
    }

    if (isInvalid || error) return (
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
                    />
                    <button onClick={() => setShowPassword(!showPassword)} className="text-gray-400 px-3">
                        {showPassword ? '🙈' : '👁️'}
                    </button>
                </div>
                {passwordError && <p className="text-red-400 text-sm">Incorrect password</p>}
                <button
                    onClick={async () => {
                        const hashed = await hashPassword(passwordInput)
                        if (hashed === room.roomPassword) {
                            localStorage.setItem(`password-${roomCode}`, hashed)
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
        <div className="min-h-screen bg-gray-950 flex flex-col items-center gap-4 p-4">
            <a href="/">
                <h1 className="text-white text-4xl font-bold tracking-tight">Relay PDF</h1>
            </a>
            {/* Room Code */}
            <div className="flex items-center gap-2 mt-2">
                <span className="text-gray-400 text-sm">Room:</span>
                <span className="text-white font-mono font-bold tracking-widest">{roomCode}</span>
            </div>

            {/* PDF Preview */}
            <div className="w-full max-w-sm bg-gray-900 rounded-xl overflow-hidden flex items-center justify-center" style={{ height: '400px' }}>
                <Document
                    file={room.pdfUrl}
                    options={PDF_OPTIONS}
                    onLoadSuccess={({ numPages }) => { setTotalPages(numPages); setPreviewError('') }}
                    onLoadError={err => setPreviewError(err.message)}
                    error={
                        <p className="text-gray-400 text-sm text-center p-4">
                            Preview unavailable. Page buttons still work.
                            <span className="block text-gray-600 text-xs mt-2 break-words">{previewError}</span>
                        </p>
                    }
                    // Shrink the preview to fit the box, so tall pages are not cut off
                    className="flex items-center justify-center [&_canvas]:!w-auto [&_canvas]:!h-auto [&_canvas]:!max-w-full [&_canvas]:!max-h-[400px]"
                >
                    <Page
                        pageNumber={room.currentPage}
                        width={320}
                        renderTextLayer={false}
                        renderAnnotationLayer={false}
                    />
                </Document>
            </div>

            {/* Page Info */}
            <p className="text-gray-400 text-sm">
                Page {room.currentPage}{totalPages > 0 && ` of ${totalPages}`}
            </p>
            <p role="status" className="text-amber-400 text-sm h-5 -mt-2">
                {unsent ? 'Not sent yet, retrying...' : offline ? 'No connection, retrying...' : ''}
            </p>

            {/* Page Controls */}
            <div className="flex gap-3 w-full max-w-sm">
                <button
                    onClick={() => updateRoom({ currentPage: Math.max(1, room.currentPage - 1), scrollPosition: 0 })}
                    disabled={room.currentPage <= 1}
                    className="flex-1 bg-gray-700 hover:bg-gray-600 active:opacity-50 disabled:opacity-30 text-white py-6 rounded-xl text-xl touch-manipulation"
                >
                    ← Prev
                </button>
                <button
                    onClick={() => updateRoom({ currentPage: room.currentPage + 1, scrollPosition: 0 })}
                    disabled={totalPages > 0 && room.currentPage >= totalPages}
                    className="flex-[2] bg-blue-600 hover:bg-blue-700 active:opacity-50 disabled:opacity-30 text-white py-6 rounded-xl text-xl touch-manipulation"
                >
                    Next →
                </button>
            </div>

            <form onSubmit={goToPage} className="flex gap-3 w-full max-w-sm">
                <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    placeholder="Page number"
                    value={jump}
                    onChange={e => setJump(e.target.value)}
                    className="flex-1 min-w-0 bg-gray-800 text-white px-4 py-3 rounded-xl outline-none placeholder-gray-600"
                />
                <button type="submit" className="bg-gray-700 hover:bg-gray-600 text-white px-6 rounded-xl">Go</button>
            </form>

            {/* Scroll Controls */}
            <div className="flex gap-4">
                <button
                    onClick={() => updateRoom({ scrollPosition: Math.max(0, room.scrollPosition - 100) })}
                    className="bg-gray-700 hover:bg-gray-600 active:opacity-50 text-white px-6 py-3 rounded-xl text-lg transition-colors"
                >
                    ↑ Scroll Up
                </button>
                <button
                    onClick={() => updateRoom({ scrollPosition: room.scrollPosition + 100 })}
                    className="bg-gray-700 hover:bg-gray-600 text-white active:opacity-50 px-6 py-3 rounded-xl text-lg transition-colors"
                >
                    ↓ Scroll Down
                </button>
            </div>

            {/* Zoom Controls */}
            <div className="flex gap-2 flex-wrap justify-center">
                {['fit', '40', '50', '60', '75', '100', '125'].map(level => (
                    <button
                        key={level}
                        onClick={() => updateRoom({ zoomLevel: level, scrollPosition: 0 })}
                        className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${room.zoomLevel === level
                            ? 'bg-blue-600 text-white'
                            : 'bg-gray-700 hover:bg-gray-600 text-gray-300'
                            }`}
                    >
                        {level === 'fit' ? 'Fit' : `${level}%`}
                    </button>
                ))}
            </div>

            {/* PDF Name */}
            <p className="text-gray-600 text-xs mt-2">{room.pdfName}</p>
        </div>
    )
}