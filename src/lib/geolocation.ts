import type { GeoCoords } from '@/types/domain'

export type GeoRequestErrorCode =
  | 'unsupported'
  | 'permission_denied'
  | 'position_unavailable'
  | 'timeout'

export type GeoRequestResult =
  | { ok: true; coords: GeoCoords }
  | { ok: false; code: GeoRequestErrorCode; message: string }

const EARTH_RADIUS_METERS = 6_371_000
const DEFAULT_GEO_TIMEOUT_MS = 8000
const DEFAULT_GEO_MAX_AGE_MS = 15000

const GEO_ERROR_MESSAGES: Record<GeoRequestErrorCode, string> = {
  unsupported:
    'Tu navegador no soporta ubicación GPS. Abrí la carta desde Chrome o Safari con el GPS activado.',
  permission_denied:
    'Permiso de ubicación denegado. Activá el GPS para tu navegador y volvé a intentar desde la mesa.',
  position_unavailable:
    'No pudimos detectar tu ubicación GPS. Verificá que tengas la ubicación activada.',
  timeout:
    'Tardó demasiado en obtener tu ubicación GPS. Intentá de nuevo cerca de la ventana o con señal.',
}

/**
 * Solicita la ubicación GPS actual del dispositivo usando la Geolocation API nativa.
 * La validación definitiva del radio siempre ocurre en el servidor Worker.
 */
export function requestCurrentPosition(
  timeoutMs = DEFAULT_GEO_TIMEOUT_MS
): Promise<GeoRequestResult> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.geolocation ||
    typeof navigator.geolocation.getCurrentPosition !== 'function'
  ) {
    return Promise.resolve({
      ok: false,
      code: 'unsupported',
      message: GEO_ERROR_MESSAGES.unsupported,
    })
  }

  return new Promise<GeoRequestResult>((resolve) => {
    let settled = false
    const finish = (result: GeoRequestResult) => {
      if (settled) return
      settled = true
      resolve(result)
    }

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const { latitude, longitude, accuracy } = position.coords
          if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
            finish({
              ok: false,
              code: 'position_unavailable',
              message: GEO_ERROR_MESSAGES.position_unavailable,
            })
            return
          }

          finish({
            ok: true,
            coords: {
              lat: latitude,
              lng: longitude,
              ...(Number.isFinite(accuracy) ? { accuracy: Math.round(accuracy) } : {}),
            },
          })
        },
        (error) => {
          if (error.code === 1) {
            finish({
              ok: false,
              code: 'permission_denied',
              message: GEO_ERROR_MESSAGES.permission_denied,
            })
            return
          }
          if (error.code === 2) {
            finish({
              ok: false,
              code: 'position_unavailable',
              message: GEO_ERROR_MESSAGES.position_unavailable,
            })
            return
          }
          if (error.code === 3) {
            finish({
              ok: false,
              code: 'timeout',
              message: GEO_ERROR_MESSAGES.timeout,
            })
            return
          }
          finish({
            ok: false,
            code: 'position_unavailable',
            message: GEO_ERROR_MESSAGES.position_unavailable,
          })
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: DEFAULT_GEO_MAX_AGE_MS,
        }
      )
    } catch {
      finish({
        ok: false,
        code: 'position_unavailable',
        message: GEO_ERROR_MESSAGES.position_unavailable,
      })
    }
  })
}

/**
 * Calcula la distancia en metros entre dos coordenadas geográficas (fórmula de Haversine).
 * Útil para diagnóstico o feedback inmediato; la autoridad final siempre es el backend.
 */
export function haversineMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
  return EARTH_RADIUS_METERS * c
}
