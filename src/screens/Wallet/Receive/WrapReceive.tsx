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
import Text from '../../../components/Text'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext, type WrapRecvInfo } from '../../../providers/flow'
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

// Quote creation isn't idempotent. A remount of the same flow must reuse its request.
const quoteRequests = new WeakMap<WrapRecvInfo, Promise<WrapQuote>>()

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

  const quoteId = wrapRecvInfo?.quote?.id
  const tracked = useSyncExternalStore(subscribeWrapDeposits, () => getWrapDeposit(quoteId))
  const quote = tracked?.quote ?? wrapRecvInfo?.quote
  const [error, setError] = useState<string | null>(null)

  const chain = wrapRecvInfo ? requireSourceChain(wrapRecvInfo.chainId) : undefined
  const assetConfig = wrapRecvInfo ? requireAssetConfig(wrapRecvInfo.assetSymbol) : undefined
  const hasFlow = Boolean(wrapRecvInfo)
  const { t } = useTranslation()

  useEffect(() => {
    if (!hasFlow) navigate(Pages.ReceiveAmount)
  }, [hasFlow, navigate])

  useEffect(() => {
    if (!wrapRecvInfo || wrapRecvInfo.quote || error !== null || (!wrapRecvInfo.receiver && !svcWallet)) return

    let request = quoteRequests.get(wrapRecvInfo)
    if (!request) {
      request = (async () => {
        const receiver = wrapRecvInfo.receiver || (await svcWallet?.getAddress())
        if (!receiver) throw new Error(t('errors.receive.wrapService.failedWrapQuote'))
        const created = await createWrapQuote({
          chain: wrapRecvInfo.chainId,
          ticker: wrapRecvInfo.ticker,
          receiver,
        })
        saveWrapDeposit({ assetSymbol: wrapRecvInfo.assetSymbol, createdAt: Date.now(), quote: created })
        return created
      })().catch((err) => {
        quoteRequests.delete(wrapRecvInfo)
        throw err
      })
      quoteRequests.set(wrapRecvInfo, request)
    }

    let active = true
    request
      .then((created) => {
        setWrapRecvInfo((prev) =>
          prev === wrapRecvInfo ? { ...prev, receiver: created.receiver, quote: created } : prev,
        )
      })
      .catch((err) => {
        if (!active) return
        consoleError(err, 'error reserving wrap deposit address')
        setError(extractError(err))
        notifyResult(false, t('errors.receive.wrapService.failedWrapQuote'))
      })
    return () => {
      active = false
    }
  }, [wrapRecvInfo, svcWallet, error, setWrapRecvInfo, notifyResult, t])

  // Follow the quote's progress. WrapDepositTracking polls it in the
  // background (so the transaction list shows it as pending after this screen
  // closes); this only reacts to what it stores.
  const notifiedQuote = useRef<string>()
  useEffect(() => {
    if (!quote) return
    setWrapRecvInfo((prev) => (prev?.quote?.id === quote.id && prev.quote !== quote ? { ...prev, quote } : prev))
    if (quote.status === 'completed' && notifiedQuote.current !== quote.id) {
      notifiedQuote.current = quote.id
      notifyResult(true, t('common.notifications.wrapService.assetReceived'))
    }
  }, [quote, setWrapRecvInfo, notifyResult, t])

  if (!wrapRecvInfo || !chain || !assetConfig) return <Loading text={t('common.general.loading')} />

  const precision = assetConfig.precision

  const minAmount = quoteBaseUnits(quote?.min_amount)
  const remainingAmount = quoteBaseUnits(quote?.remaining_amount)

  if (quote?.status === 'completed') {
    const amount = prettyQuoteAmount(quote.payout_amount, precision)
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
            <ErrorMessage error={error !== null} text={error ?? ''} />

            {!quote && error === null ? (
              <div role='status'>
                <Loading simple />
                <Text centered>{t('common.general.reserving')}</Text>
              </div>
            ) : null}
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
      {quote || error !== null ? (
        <ButtonsOnBottom>
          {quote ? (
            <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} secondary />
          ) : (
            <Button label={t('components.bootErr.retry')} onClick={() => setError(null)} />
          )}
        </ButtonsOnBottom>
      ) : null}
    </>
  )
}
