export interface WebpCompressionOptions {
  maxWidth?: number
  maxHeight?: number
  maxBytes?: number
}

export interface WebpCompressionResult {
  dataUrl: string
  bytes: number
  width: number
  height: number
}

const DEFAULT_MAX_WIDTH = 800
const DEFAULT_MAX_HEIGHT = 600
const DEFAULT_MAX_BYTES = 90 * 1024
const QUALITY_STEPS = [0.84, 0.72, 0.6, 0.48, 0.38] as const
const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|avif|bmp|heic|heif)$/i

interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  cleanup: () => void
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) return 0
  const base64 = dataUrl.slice(commaIdx + 1)
  if (!base64) return 0
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
      } else {
        reject(new Error('No pudimos leer el archivo de imagen seleccionado.'))
      }
    }
    reader.onerror = () => {
      reject(new Error('No pudimos leer el archivo de imagen seleccionado.'))
    }
    reader.readAsDataURL(file)
  })
}

function loadHtmlImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      if (img.naturalWidth <= 0 || img.naturalHeight <= 0) {
        reject(new Error('La imagen no tiene dimensiones válidas.'))
        return
      }
      resolve(img)
    }
    img.onerror = () => {
      reject(new Error('El archivo no es una imagen válida (probá con JPG, PNG o WebP).'))
    }
    img.src = dataUrl
  })
}

async function decodeImageFile(file: File): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      if (bitmap.width > 0 && bitmap.height > 0) {
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => {
            try {
              bitmap.close()
            } catch {
              // Ignorar al liberar bitmap
            }
          },
        }
      }
      bitmap.close()
    } catch {
      // Fallback a FileReader + HTMLImageElement
    }
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  const img = await loadHtmlImage(rawDataUrl)
  return {
    source: img,
    width: img.naturalWidth,
    height: img.naturalHeight,
    cleanup: () => {},
  }
}

function fitDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth: number,
  maxHeight: number
): { width: number; height: number } {
  const ratio = Math.min(1, maxWidth / srcWidth, maxHeight / srcHeight)
  return {
    width: Math.max(1, Math.round(srcWidth * ratio)),
    height: Math.max(1, Math.round(srcHeight * ratio)),
  }
}

/**
 * Comprime y redimensiona una imagen en el navegador a formato WebP (Data URL)
 * garantizando peso binario menor a `maxBytes` (default 90 KB) para guardarla
 * liviana en D1 sin necesidad de storage externo.
 */
export async function compressImageToWebpDataUrl(
  file: File,
  options?: WebpCompressionOptions
): Promise<WebpCompressionResult> {
  if (!file || file.size === 0) {
    throw new Error('Seleccioná un archivo de imagen válido.')
  }

  const looksLikeImage =
    (typeof file.type === 'string' && file.type.startsWith('image/')) ||
    (!file.type && IMAGE_EXT_REGEX.test(file.name))

  if (!looksLikeImage) {
    throw new Error('El archivo debe ser una imagen válida (JPG, PNG o WebP).')
  }

  const maxWidth = Math.max(64, Math.round(options?.maxWidth ?? DEFAULT_MAX_WIDTH))
  const maxHeight = Math.max(64, Math.round(options?.maxHeight ?? DEFAULT_MAX_HEIGHT))
  const maxBytes = Math.max(8 * 1024, Math.round(options?.maxBytes ?? DEFAULT_MAX_BYTES))

  if (typeof document === 'undefined') {
    throw new Error('La compresión de imágenes solo está disponible en el navegador.')
  }

  const decoded = await decodeImageFile(file)
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')

  if (!ctx) {
    decoded.cleanup()
    throw new Error('Tu navegador no pudo inicializar el compresor de imagen.')
  }

  try {
    let { width, height } = fitDimensions(decoded.width, decoded.height, maxWidth, maxHeight)

    for (let scaleAttempt = 0; scaleAttempt < 6; scaleAttempt++) {
      canvas.width = width
      canvas.height = height
      ctx.clearRect(0, 0, width, height)
      ctx.imageSmoothingEnabled = true
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(decoded.source, 0, 0, width, height)

      for (const quality of QUALITY_STEPS) {
        const dataUrl = canvas.toDataURL('image/webp', quality)
        if (!dataUrl.startsWith('data:image/webp')) {
          throw new Error(
            'Tu navegador no soporta compresión WebP. Usá una URL de imagen o probá desde Chrome/Edge.'
          )
        }
        const bytes = estimateDataUrlBytes(dataUrl)
        if (bytes > 0 && bytes < maxBytes) {
          return { dataUrl, bytes, width, height }
        }
      }

      const nextWidth = Math.round(width * 0.78)
      const nextHeight = Math.round(height * 0.78)
      if (nextWidth < 140 || nextHeight < 140) {
        break
      }
      width = nextWidth
      height = nextHeight
    }

    throw new Error(
      `La imagen supera el límite de ${Math.round(maxBytes / 1024)} KB tras comprimirla. Probá con una foto más liviana.`
    )
  } finally {
    decoded.cleanup()
  }
}
