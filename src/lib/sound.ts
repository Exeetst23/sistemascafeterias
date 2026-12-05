// Alerta sonora suave vía Web Audio API para recepción de eventos en Caja / Salón.
let sharedCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AudioCtx) return null
  if (!sharedCtx) {
    sharedCtx = new AudioCtx()
  }
  if (sharedCtx.state === 'suspended') {
    sharedCtx.resume().catch(() => {})
  }
  return sharedCtx
}

export function unlockAudioContext(): boolean {
  try {
    const ctx = getAudioContext()
    return Boolean(ctx)
  } catch {
    return false
  }
}

export function triggerHapticAlert(pattern: number | number[] = [200, 100, 200]): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern)
    }
  } catch {
    // Algunos navegadores bloquean vibración sin interacción o en escritorio
  }
}

export function playSoftChime(kind: 'order' | 'waiter' | 'bill' | 'ready' = 'order'): void {
  try {
    const ctx = getAudioContext()
    if (!ctx) return

    const now = ctx.currentTime
    const notes =
      kind === 'bill'
        ? [587.33, 440.0] // D5 -> A4 (cuenta)
        : kind === 'waiter'
          ? [659.25, 783.99] // E5 -> G5 (llamado de mozo)
          : kind === 'ready'
            ? [659.25, 880.0, 1046.5] // E5 -> A5 -> C6 (comanda lista en barra)
            : [523.25, 659.25, 783.99] // C5 -> E5 -> G5 (nueva comanda)

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.11)

      gain.gain.setValueAtTime(0.0001, now + idx * 0.11)
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.11 + 0.025)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.28)

      osc.connect(gain)
      gain.connect(ctx.destination)

      osc.start(now + idx * 0.11)
      osc.stop(now + idx * 0.11 + 0.3)
    })
  } catch {
    // El navegador puede bloquear audio antes de interacción del usuario; fallamos en silencio.
  }
}
