import { CSSProperties } from 'react'
import { hapticTap } from '../../../lib/haptics'
import { KEYPAD_ROWS, type KeypadKey } from '../../../lib/keypad'
import { POS_COLORS } from './shared'

interface KeypadProps {
  onKey: (key: KeypadKey) => void
  /** Hide the decimal key for integer units (sats). */
  allowDecimal: boolean
  /**
   * When set, the bottom-right key switches the input unit and shows this label
   * (Figma "Keyboard BTC": an "EUR" key) instead of deleting.
   */
  unitKey?: { label: string; onClick: () => void }
  onDiscard: () => void
  onConfirm: () => void
  discardLabel: string
  confirmLabel: string
}

const tile: CSSProperties = {
  alignItems: 'center',
  border: 'none',
  borderRadius: 5,
  color: 'var(--white)',
  cursor: 'pointer',
  display: 'flex',
  fontFamily: 'Titillium Web, sans-serif',
  fontWeight: 700,
  justifyContent: 'center',
  minHeight: 0,
  overflow: 'hidden',
  padding: 0,
  touchAction: 'manipulation',
  WebkitTapHighlightColor: 'transparent',
}

/**
 * POS keypad (Figma "Wallet / POS / Keyboard …"): grey number tiles over the
 * Discard / Confirm pair. Rows share the available height, so the whole pad
 * fits the screen.
 */
export default function Keypad({
  onKey,
  allowDecimal,
  unitKey,
  onDiscard,
  onConfirm,
  discardLabel,
  confirmLabel,
}: KeypadProps) {
  const press = (fn: () => void) => () => {
    hapticTap()
    fn()
  }

  return (
    <div
      style={{
        display: 'grid',
        flex: 1,
        gap: 4,
        gridTemplateColumns: 'repeat(6, 1fr)',
        gridTemplateRows: 'repeat(5, minmax(48px, 93px))',
        maxHeight: 482,
        minHeight: 0,
        padding: '0 8px',
        width: '100%',
      }}
    >
      {KEYPAD_ROWS.flat().map((key) => {
        const span: CSSProperties = { gridColumn: 'span 2' }
        if (key === '.' && !allowDecimal) return <div key={key} style={span} />
        if (key === 'x' && unitKey) {
          return (
            <button
              key='unit'
              type='button'
              data-testid='pos-key-unit'
              aria-label={unitKey.label}
              onClick={press(unitKey.onClick)}
              style={{ ...tile, ...span, background: POS_COLORS.key, fontSize: 30 }}
            >
              {unitKey.label}
            </button>
          )
        }
        return (
          <button
            key={key}
            type='button'
            data-testid={`pos-key-${key}`}
            aria-label={key === 'x' ? 'Delete' : key}
            onClick={press(() => onKey(key))}
            style={{ ...tile, ...span, background: POS_COLORS.key, fontSize: 42 }}
          >
            {key === 'x' ? (
              // The Figma glyph is drawn centred on a 122×93 tile: keep its own box
              <img src='/images/icons/figma/pos/backspace.svg' alt='' width={122} height={93} style={{ flexShrink: 0 }} />
            ) : (
              key
            )}
          </button>
        )
      })}
      <button
        type='button'
        data-testid='pos-discard'
        onClick={press(onDiscard)}
        style={{ ...tile, gridColumn: 'span 3', background: POS_COLORS.discard, borderRadius: 6, fontSize: 12, textTransform: 'uppercase' }}
      >
        {discardLabel}
      </button>
      <button
        type='button'
        data-testid='pos-confirm'
        onClick={press(onConfirm)}
        style={{ ...tile, gridColumn: 'span 3', background: POS_COLORS.confirm, borderRadius: 6, fontSize: 12, textTransform: 'uppercase' }}
      >
        {confirmLabel}
      </button>
    </div>
  )
}
