import { useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { WalletContext } from '../../../providers/wallet'
import { filterTransactionsByDateRange, formatLongDate, generatePdf, StatementData } from '../../../lib/statement'
import { useDateRange } from '../../../hooks/useDateRange'
import { prettyAmount } from '../../../lib/format'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Loading from '../../../components/Loading'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import { APP_COLORS, AppButton, FieldRow, Glyph } from '../shared'
import DatePickerSheet from './DatePickerSheet'

type Picker = 'start' | 'end' | null

function InfoNote({ text, color = APP_COLORS.muted }: { text: string; color?: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
      <Glyph src='/images/icons/figma/info-grey.svg' box={16} width={13.33} height={13.33} />
      <span style={{ fontSize: 12, color }}>{text}</span>
    </div>
  )
}

export default function Statement() {
  const { txs, balance, dataReady } = useContext(WalletContext)
  const { t, i18n } = useTranslation()

  const { startDate, endDate, changeStart, changeEnd, rangeError } = useDateRange()
  const [picker, setPicker] = useState<Picker>(null)
  const [isGenerating, setIsGenerating] = useState(false)
  const [pdfError, setPdfError] = useState<string>('')
  const error = rangeError || pdfError

  const today = useMemo(() => new Date(), [])

  const formatDay = (date: Date) =>
    date.toLocaleDateString(i18n.language, { day: 'numeric', month: 'long', year: 'numeric' })

  const filteredData: StatementData[] = useMemo(() => {
    if (!dataReady || !txs) return []
    return filterTransactionsByDateRange(txs, startDate, endDate)
  }, [txs, startDate, endDate, dataReady])

  const isButtonEnabled = useMemo(() => {
    if (!dataReady || isGenerating) return false
    if (startDate > endDate) return false
    if (txs.length === 0) return false
    return true
  }, [dataReady, startDate, endDate, txs.length, isGenerating])

  const handleGeneratePdf = async () => {
    if (!isButtonEnabled) return

    setIsGenerating(true)
    setPdfError('')

    try {
      await generatePdf({
        startingOn: formatLongDate(startDate),
        endingOn: formatLongDate(endDate),
        data: filteredData,
        balance: prettyAmount(balance),
      })
    } catch (err) {
      console.error('Error generating PDF:', err)
      setPdfError(t('apps.statement.pdfError'))
    } finally {
      setIsGenerating(false)
    }
  }

  const calendarIcon = <Glyph src='/images/icons/figma/calendar.svg' />

  return (
    <>
      <Header back text={t('apps.statement.header')} />
      <Content>
        <Padded>
          {!dataReady ? (
            <Loading simple />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <FieldRow
                label={t('apps.statement.start')}
                value={formatDay(startDate)}
                right={calendarIcon}
                onClick={() => setPicker('start')}
                testId='statement-start'
              />
              <FieldRow
                label={t('apps.statement.end')}
                value={formatDay(endDate)}
                right={calendarIcon}
                onClick={() => setPicker('end')}
                testId='statement-end'
              />

              <InfoNote text={t('apps.statement.pdfInfo')} />

              {txs.length === 0 ? (
                <InfoNote text={t('apps.statement.noTransYet')} />
              ) : filteredData.length > 0 ? (
                <InfoNote text={t('apps.statement.transFound', { count: filteredData.length })} />
              ) : !isGenerating ? (
                <InfoNote text={t('apps.statement.noTrans')} color={APP_COLORS.orange} />
              ) : null}

              {error ? <InfoNote text={error} color='var(--red)' /> : null}
            </div>
          )}
        </Padded>
      </Content>
      {dataReady ? (
        <ButtonsOnBottom>
          <AppButton
            label={isGenerating ? t('apps.statement.geningPDF') : t('apps.statement.genPDF')}
            onClick={handleGeneratePdf}
            disabled={!isButtonEnabled}
            loading={isGenerating}
            icon={<Glyph src='/images/icons/figma/receipt.svg' box={16} width={12} height={13.33} />}
            testId='statement-generate'
          />
        </ButtonsOnBottom>
      ) : null}

      <DatePickerSheet
        isOpen={picker === 'start'}
        title={t('apps.statement.selectStart')}
        value={startDate}
        max={today}
        onConfirm={(date) => {
          changeStart(date)
          setPicker(null)
        }}
        onClose={() => setPicker(null)}
      />
      <DatePickerSheet
        isOpen={picker === 'end'}
        title={t('apps.statement.selectEnd')}
        value={endDate}
        min={startDate}
        max={today}
        onConfirm={(date) => {
          changeEnd(date)
          setPicker(null)
        }}
        onClose={() => setPicker(null)}
      />
    </>
  )
}
