import { hapticLight } from '../lib/haptics'
import { Drawer, DrawerContent } from '@/components/ui/drawer'

interface SheetModalProps {
  children?: React.ReactNode
  isOpen: boolean
  onClose: () => void
  /**
   * Replaces the default inner padding (20px sides, navbar slot + 2rem bottom).
   * The open sheet covers the pill navbar, so designs that size the sheet to
   * its content (e.g. Figma's 16px sides / 40px bottom) pass their own value.
   */
  padding?: string
}

export default function SheetModal({ children, isOpen, onClose, padding }: SheetModalProps) {
  const handleOpenChange = (open: boolean) => {
    if (!open) {
      hapticLight()
      onClose()
    }
  }

  return (
    <Drawer open={isOpen} onOpenChange={handleOpenChange}>
      <DrawerContent className='mx-auto max-w-[640px]'>
        <div
          className='w-full px-5 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]'
          style={padding ? { padding } : { paddingBottom: 'calc(var(--pill-navbar-slot, 0px) + 2rem)' }}
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
