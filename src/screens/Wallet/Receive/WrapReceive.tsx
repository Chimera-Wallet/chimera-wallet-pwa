/**
 * Wrap Receive Screen (native chain -> Arkade)
 *
 * The user deposits a native/token asset on an EVM/TRON chain to a treasury
 * address reserved by the Arkade Wrap (Typhoon) bridge. Once the deposit is
 * observed and confirmed, the equivalent Arkade-native wrapped asset is minted
 * to the wallet's Arkade address.
 */

import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import Content from '../../../components/Content'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import FlexCol from '../../../components/FlexCol'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import InfoContainer from '../../../components/InfoContainer'
import { InfoLine } from '../../../components/Info'
import ReceiveAddress from '../../../components/ReceiveAddress'
import Loading from '../../../components/Loading'
import Success from '../../../components/Success'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { TxResultContext } from '../../../providers/txResult'
import { extractError } from '../../../lib/error'
import { consoleError } from '../../../lib/logs'
import { prettyAssetAmount, requireAssetConfig } from '../../../lib/assets'
import { requireSourceChain } from '../../../lib/sourceChains'
import {
  SERVICE_FEE_PERCENT,
  createWrapQuote,
  isTerminalWrapStatus,
  prettyMinAmount,
  prettyQuoteAmount,
  quoteBaseUnits,
  type WrapQuote,
} from '../../../lib/arkadeWrap'
import { getWrapDeposit, saveWrapDeposit, subscribeWrapDeposits } from '../../../lib/wrapDeposits'
import { useTranslation } from 'react-i18next'

const statusLabel = (status: WrapQuote['status']): string => {
  switch (status) {
    case 'pending':
      return ('common.notifications.wrapService.pending')
    case 'deposited':
      return ('common.notifications.wrapService.deposited')
    case 'processing':
      return ('common.notifications.wrapService.processing')
    case 'completed':
      return ('common.notifications.wrapService.completed')
    case 'expired':
      return ('common.notifications.wrapService.expired')
    case 'failed':
      return ('common.notifications.wrapService.failed')
  }
}

export default function WrapReceive() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { wrapRecvInfo, setWrapRecvInfo } = useContext(FlowContext)
  const { svcWallet } = useContext(WalletContext)
  const { notifyResult } = useContext(TxResultContext)

  const [receiver, setReceiver] = useState<string>(wrapRecvInfo?.receiver ?? '')
  const [quoteId, setQuoteId] = useState<string | undefined>(wrapRecvInfo?.quote?.id)
  const tracked = useSyncExternalStore(subscribeWrapDeposits, () => getWrapDeposit(quoteId))
  // A quote from before tracking existed isn't in the store; show it as it was.
  const quote = tracked?.quote ?? wrapRecvInfo?.quote
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [completed, setCompleted] = useState(false)

  const chain = wrapRecvInfo ? requireSourceChain(wrapRecvInfo.chainId) : undefined
  const assetConfig = wrapRecvInfo ? requireAssetConfig(wrapRecvInfo.assetSymbol) : undefined
  const hasFlow = Boolean(wrapRecvInfo)
  
  const {t} = useTranslation()

  // Redirect out if we somehow got here without a selection.
  useEffect(() => {
    if (!wrapRecvInfo) navigate(Pages.ReceiveAmount)
  }, [wrapRecvInfo])

  // Load the Arkade receiving address (mint destination).
  useEffect(() => {
    if (!hasFlow || !svcWallet || receiver) return
    let active = true
    svcWallet.getAddress()
      .then((address) => {
        if (active) setReceiver(address)
      })
      .catch((err) => {
        if (!active) return
        consoleError(err, 'error getting ark address')
        setError(extractError(err))
      })
    return () => {
      active = false
    }
  }, [svcWallet, receiver, hasFlow])

  // Follow the quote's progress. WrapDepositTracking polls it in the
  // background (so the transaction list shows it as pending after this screen
  // closes); this only reacts to what it stores.
  const notifiedRef = useRef(false)
  useEffect(() => {
    if (!quote || !wrapRecvInfo) return
    if (wrapRecvInfo.quote !== quote) setWrapRecvInfo({ ...wrapRecvInfo, receiver, quote })
    if (quote.status === 'completed' && !notifiedRef.current) {
      notifiedRef.current = true
      setCompleted(true)
      notifyResult(true, t('common.notifications.wrapService.assetReceived'))
    }
  }, [quote?.id, quote?.status])

  if (!wrapRecvInfo || !chain || !assetConfig) return <Loading text={t('common.general.loading')} />

  const precision = assetConfig.precision

  const handleCreateQuote = async () => {
    if (!receiver || loading) return
    try {
      setLoading(true)
      setError('')
      const created = await createWrapQuote({
        chain: wrapRecvInfo.chainId,
        ticker: wrapRecvInfo.ticker,
        receiver,
      })
      saveWrapDeposit({ assetSymbol: wrapRecvInfo.assetSymbol, createdAt: Date.now(), quote: created })
      setQuoteId(created.id)
      setWrapRecvInfo((prev) => (prev === wrapRecvInfo ? { ...prev, receiver, quote: created } : prev))
    } catch (err) {
      setError(extractError(err))
      notifyResult(false, t('errors.receive.wrapService.failedWrapQuote'))
    } finally {
      setLoading(false)
    }
  }

  const minAmount = quoteBaseUnits(quote?.min_amount)
  const remainingAmount = quoteBaseUnits(quote?.remaining_amount)

  if (completed) {
    const amount = prettyQuoteAmount(quote?.payout_amount ?? null, precision)
    return (
      <>
        <Header text= {t('common.general.success')} />
        <Content>
          <Success
            headline= {t('common.notifications.wrapService.completed')}
            text={amount ? t('common.notifications.wrapService.arkRcv', {amount, ticker: wrapRecvInfo.ticker}) : t('common.notifications.wrapService.wrappedRcv')}
          />
        </Content>
        <ButtonsOnBottom>
          <Button label= {t('common.general.done')} onClick={() => navigate(Pages.Wallet)} />
        </ButtonsOnBottom>
      </>
    )
  }

  return (
    <>
      <Header text={t('common.notifications.wrapService.rcvViaChain', {ticker: wrapRecvInfo.ticker, name: chain.name})} back={goBack} />
      <Content>
        <Padded>
          <FlexCol gap='1rem'>
            <ErrorMessage error={Boolean(error)} text={error} />

            {quote ? (
              <>
                <InfoContainer>
                  <InfoLine compact text={t(statusLabel(quote.status))} />
                  {quote.status === 'pending' ? (
                    <InfoLine
                      compact
                      color='orange'
                      text={t('common.notifications.wrapService.expiry', {ticker: wrapRecvInfo.ticker, name: chain.name})}
                    />
                  ) : null}
                  {minAmount > BigInt(0) ? (
                    <InfoLine
                      compact
                      text={t('common.notifications.wrapService.minAmount', {
                        amount: prettyMinAmount(minAmount, precision),
                        ticker: wrapRecvInfo.ticker,
                      })}
                    />
                  ) : null}
                  {quote.amount ? (
                    <InfoLine compact text={t('common.notifications.wrapService.depositDetected', {amount: prettyQuoteAmount(quote.amount, precision), ticker: wrapRecvInfo.ticker})} />
                  ) : null}
                  {remainingAmount > BigInt(0) && !isTerminalWrapStatus(quote.status) ? (
                    <InfoLine
                      compact
                      color='orange'
                      text={t('common.notifications.wrapService.remaining', {
                        amount: prettyMinAmount(remainingAmount, precision),
                        ticker: wrapRecvInfo.ticker,
                      })}
                    />
                  ) : null}
                  <InfoLine
                    compact
                    text={
                      quote.fee_amount
                        ? t('common.notifications.wrapService.serviceFee', {
                            rate: SERVICE_FEE_PERCENT,
                            amount: prettyQuoteAmount(quote.fee_amount, precision),
                            ticker: wrapRecvInfo.ticker,
                          })
                        : t('common.notifications.wrapService.feeRate', { rate: SERVICE_FEE_PERCENT })
                    }
                  />
                  {quote.network_fee_amount ? (
                    <InfoLine
                      compact
                      text={t('common.notifications.wrapService.networkFee', {
                        amount: prettyAssetAmount(quoteBaseUnits(quote.network_fee_amount), precision),
                        ticker: wrapRecvInfo.ticker,
                      })}
                    />
                  ) : null}
                  {quote.payout_amount ? (
                    <InfoLine
                      compact
                      text={t('common.notifications.wrapService.payout', {
                        amount: prettyQuoteAmount(quote.payout_amount, precision),
                        ticker: wrapRecvInfo.ticker,
                      })}
                    />
                  ) : null}
                </InfoContainer>
                {quote.status === 'pending' ? <ReceiveAddress value={quote.treasury} /> : null}
              </>
            ) : null}
          </FlexCol>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        {!quote ? (
          <Button label={loading ? t('common.general.reserving') : t('common.notifications.wrapService.getDepositAddress')} onClick={handleCreateQuote} disabled={loading || !receiver} />
        ) : (
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} secondary />
        )}
      </ButtonsOnBottom>
    </>
  )
}
