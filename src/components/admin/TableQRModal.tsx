import { useEffect, useState } from 'react'
import { Check, Copy, ExternalLink, Printer, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { QRCodeSVG } from 'qrcode.react'
import { TenantLogo } from '@/components/TenantLogo'
import { Button } from '@/components/ui/button'
import type { TenantConfig } from '@/types/domain'

interface TableQRModalProps {
  tenant: TenantConfig
  tableNumber: number | null
  onClose: () => void
}

const DIALOG_SPRING = { type: 'spring' as const, stiffness: 420, damping: 32 }
const TAP_SPRING = { type: 'spring' as const, stiffness: 520, damping: 30 }

export function TableQRModal({ tenant, tableNumber, onClose }: TableQRModalProps) {
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (tableNumber === null) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [tableNumber, onClose])

  const origin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  const tableUrl =
    tableNumber !== null ? `${origin}/${tenant.id}?mesa=${tableNumber}` : ''

  const handleCopy = () => {
    if (!tableUrl) return
    navigator.clipboard?.writeText(tableUrl).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <AnimatePresence>
      {tableNumber !== null && (
        <motion.div
          key="table-qr-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/45 backdrop-blur-md p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="qr-modal-title"
          onClick={onClose}
        >
          <motion.div
            key={`table-qr-dialog-${tableNumber}`}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8, transition: { duration: 0.15, ease: 'easeIn' } }}
            transition={DIALOG_SPRING}
            className="w-full max-w-md rounded-2xl border border-border bg-card shadow-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-border">
              <div>
                <h2 id="qr-modal-title" className="font-editorial text-xl font-semibold">
                  QR de Mesa {tableNumber}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Escaneá con el celular para abrir la carta en esta mesa
                </p>
              </div>
              <motion.button
                type="button"
                onClick={onClose}
                aria-label="Cerrar código QR"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.94 }}
                transition={TAP_SPRING}
                className="size-11 shrink-0 rounded-full bg-subtle text-foreground flex items-center justify-center cursor-pointer"
              >
                <X className="size-4" />
              </motion.button>
            </div>

            <div className="p-6 space-y-5">
              {/* Tarjeta lista para imprimir / apoyar en la mesa */}
              <div className="rounded-2xl border-2 border-primary/20 bg-background p-6 flex flex-col items-center text-center space-y-4">
                <div className="flex items-center gap-2.5">
                  <TenantLogo tenant={tenant} size="sm" />
                  <div className="text-left">
                    <p className="font-editorial text-lg font-semibold leading-tight text-foreground">
                      {tenant.name}
                    </p>
                    <p className="text-xs text-muted-foreground">{tenant.address}</p>
                  </div>
                </div>

                <div className="rounded-2xl bg-white p-4 border border-border shadow-xs">
                  <QRCodeSVG
                    value={tableUrl}
                    size={196}
                    level="M"
                    bgColor="#FFFFFF"
                    fgColor="#1F1915"
                  />
                </div>

                <div className="space-y-1">
                  <span className="inline-block rounded-full bg-primary text-primary-foreground px-4 py-1 text-sm font-bold">
                    Mesa {tableNumber}
                  </span>
                  <p className="text-xs text-muted-foreground max-w-[240px]">
                    Escaneá para ver la carta, pedir a barra, llamar al mozo o sumar puntos en {tenant.club.name}.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-subtle/60 border border-border px-3.5 py-2.5 flex items-center justify-between gap-2">
                <code className="text-xs text-foreground truncate">{tableUrl}</code>
                <motion.button
                  type="button"
                  onClick={handleCopy}
                  whileTap={{ scale: 0.94 }}
                  transition={TAP_SPRING}
                  className="inline-flex min-h-11 items-center gap-1 px-2 text-xs font-semibold text-primary shrink-0 cursor-pointer hover:underline"
                >
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  {copied ? 'Copiado' : 'Copiar'}
                </motion.button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <motion.div whileTap={{ scale: 0.96 }} transition={TAP_SPRING}>
                  <Button variant="outline" className="w-full" onClick={() => window.print()}>
                    <Printer className="size-4" />
                    Imprimir
                  </Button>
                </motion.div>
                <motion.a
                  href={tableUrl}
                  target="_blank"
                  rel="noreferrer"
                  whileTap={{ scale: 0.96 }}
                  transition={TAP_SPRING}
                  className="inline-flex items-center justify-center gap-2 h-11 rounded-lg bg-primary text-primary-foreground text-sm font-semibold hover:opacity-92 transition-opacity"
                >
                  <ExternalLink className="size-4" />
                  Abrir Mesa {tableNumber}
                </motion.a>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
