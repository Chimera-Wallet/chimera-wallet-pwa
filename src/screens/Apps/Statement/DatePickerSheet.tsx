/**
 * Figma "Sheet / Select starting date": a bottom sheet holding an inline
 * month calendar ("Date Picker / iOS / Inline / Dark") and a Confirm button.
 */

import { CSSProperties, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { addMonths, isSameDay, isSameMonth, startOfDay, startOfMonth, subMonths } from 'date-fns'
import SheetModal from '../../../components/SheetModal'
import { AppButton, Glyph, IconButton } from '../shared'

const ACCENT = '#0a84ff'
const SF_FONT = "-apple-system, 'SF Pro', 'SF Pro Text', system-ui, sans-serif"
// Figma fixes the cells at 46×44 on a 358px sheet; cells flex so narrower phones still fit seven.
const CELL_WIDTH = 46
const CELL_HEIGHT = 44

interface DatePickerSheetProps {
  isOpen: boolean
  title: string
  value: Date
  /** Earliest selectable day (inclusive). */
  min?: Date
  /** Latest selectable day (inclusive). */
  max?: Date
  onConfirm: (date: Date) => void
  onClose: () => void
}

export default function DatePickerSheet({ isOpen, title, value, min, max, onConfirm, onClose }: DatePickerSheetProps) {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState(value)
  const [month, setMonth] = useState(startOfMonth(value))

  // Reopening starts again from the field's current value.
  useEffect(() => {
    if (!isOpen) return
    setSelected(value)
    setMonth(startOfMonth(value))
  }, [isOpen, value])

  const isDisabled = (day: Date) => (min && day < startOfDay(min)) || (max && day > max)

  const weekdays = useMemo(() => {
    // 2023-01-01 was a Sunday: the grid starts on Sunday like the design.
    return Array.from({ length: 7 }, (_, i) =>
      new Date(2023, 0, 1 + i).toLocaleDateString(i18n.language, { weekday: 'short' }).toUpperCase(),
    )
  }, [i18n.language])

  const weeks = useMemo(() => {
    // Each cell carries a stable key: the date itself, or its grid slot for the blank padding.
    const first = startOfMonth(month)
    const cells: { key: string; day: Date | null }[] = []
    const pad = () => cells.push({ key: `blank-${cells.length}`, day: null })
    for (let i = 0; i < first.getDay(); i++) pad()
    for (let d = first; isSameMonth(d, month); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      cells.push({ key: d.toDateString(), day: d })
    }
    while (cells.length % 7) pad()
    const rows: { key: string; cells: typeof cells }[] = []
    for (let i = 0; i < cells.length; i += 7) rows.push({ key: `week-${i / 7}`, cells: cells.slice(i, i + 7) })
    return rows
  }, [month])

  const canPrev = !min || startOfMonth(month) > startOfMonth(min)
  const canNext = !max || startOfMonth(month) < startOfMonth(max)

  const monthLabel = month.toLocaleDateString(i18n.language, { month: 'long', year: 'numeric' })

  return (
    <SheetModal isOpen={isOpen} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, paddingTop: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <p style={{ margin: 0, fontSize: 18, fontWeight: 600, color: 'var(--white)' }}>{title}</p>
          <IconButton label={t('apps.statement.close')} onClick={onClose}>
            <Glyph src='/images/icons/figma/close.svg' />
          </IconButton>
        </div>

        <div
          data-testid='statement-calendar'
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            padding: '14px 16px',
            borderRadius: 13,
            background: '#1c1c1e',
            fontFamily: SF_FONT,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: 17, fontWeight: 590, color: 'var(--white)' }}>{monthLabel}</span>
            <div style={{ display: 'flex', gap: 28 }}>
              <MonthArrow
                label={t('apps.statement.prevMonth')}
                glyph='‹'
                disabled={!canPrev}
                onClick={() => setMonth((m) => subMonths(m, 1))}
              />
              <MonthArrow
                label={t('apps.statement.nextMonth')}
                glyph='›'
                disabled={!canNext}
                onClick={() => setMonth((m) => addMonths(m, 1))}
              />
            </div>
          </div>

          <div style={rowStyle}>
            {weekdays.map((wd) => (
              <span
                key={wd}
                style={{
                  ...cellStyle,
                  height: 18,
                  alignItems: 'flex-start',
                  fontSize: 13,
                  fontWeight: 590,
                  color: 'rgba(142, 142, 147, 0.6)',
                }}
              >
                {wd}
              </span>
            ))}
          </div>

          {weeks.map((week) => (
            <div key={week.key} style={rowStyle}>
              {week.cells.map(({ key, day }) => {
                if (!day) return <span key={key} style={cellStyle} />
                const active = isSameDay(day, selected)
                const disabled = isDisabled(day)
                return (
                  <button
                    key={key}
                    type='button'
                    disabled={disabled}
                    aria-pressed={active}
                    aria-label={day.toLocaleDateString(i18n.language, { dateStyle: 'long' })}
                    onClick={() => setSelected(day)}
                    style={{
                      ...cellStyle,
                      position: 'relative',
                      padding: 0,
                      border: 'none',
                      background: 'none',
                      fontFamily: 'inherit',
                      fontSize: 20,
                      fontWeight: active ? 590 : 400,
                      color: 'var(--white)',
                      opacity: disabled ? 0.3 : 1,
                      cursor: disabled ? 'default' : 'pointer',
                    }}
                  >
                    {active ? (
                      <img
                        src='/images/icons/figma/day-selection.svg'
                        alt=''
                        width={40}
                        height={40}
                        style={{ position: 'absolute', top: 2, left: '50%', transform: 'translateX(-50%)' }}
                      />
                    ) : null}
                    <span style={{ position: 'relative' }}>{day.getDate()}</span>
                  </button>
                )
              })}
            </div>
          ))}
        </div>

        <AppButton
          label={t('apps.statement.confirm')}
          onClick={() => onConfirm(selected)}
          icon={<Glyph src='/images/icons/figma/check-small.svg' box={16} />}
          testId='statement-confirm-date'
        />
      </div>
    </SheetModal>
  )
}

function MonthArrow({
  label,
  glyph,
  disabled,
  onClick,
}: {
  label: string
  glyph: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type='button'
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{
        padding: 0,
        border: 'none',
        background: 'none',
        fontFamily: 'inherit',
        fontSize: 26,
        fontWeight: 510,
        lineHeight: 1,
        color: ACCENT,
        opacity: disabled ? 0.3 : 1,
        cursor: disabled ? 'default' : 'pointer',
      }}
    >
      {glyph}
    </button>
  )
}

const rowStyle: CSSProperties = { display: 'flex', width: '100%' }

const cellStyle: CSSProperties = {
  flex: `1 1 ${CELL_WIDTH}px`,
  maxWidth: CELL_WIDTH,
  height: CELL_HEIGHT,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
}
