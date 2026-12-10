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
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import Loading from '../../../components/Loading'
import Scanner from '../../../components/Scanner'
import Success from '../../../components/Success'
import AssetIcon from '../../../icons/AssetIcon'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { TxResultContext } from '../../../providers/txResult'
import { getReceivingAddresses } from '../../../lib/asp'
import { extractError } from '../../../lib/error'
import { consoleError } from '../../../lib/logs'
import { ASSETS, getWrappedAssetId, prettyAssetAmount, requireAssetConfig, type AssetSymbol } from '../../../lib/assets'
import { requireAssetChainOption, requireSourceChain, type SourceChainId } from '../../../lib/sourceChains'
import { TRANSFER_METHOD } from '../../../lib/transferMethods'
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
import {
  NetworkLogo,
  OptionSheet,
  SendInfoBox,
  CONFIRM_BUTTON_PROPS,
  networkLogoFor,
  type SendInfoLine,
} from '../Send/ui'
import {
  DepositCard,
  ReceiveHint,
  SelectorField,
  SenderConfirmed,
  SenderInput,
  receiveAssetOptions,
  useLeaveForReceiveNetwork,
  useReceiveNetworks,
} from './ui'

const statusLabel = (status: WrapQuote['status']): string => {
  switch (status) {
    case 'pending':
      return 'common.notifications.wrapService.pending'
    case 'deposited':
      return 'common.notifications.wrapService.deposited'
    case 'processing':
      return 'common.notifications.wrapService.processing'
    case 'completed':
      return 'common.notifications.wrapService.completed'
    case 'expired':
      return 'common.notifications.wrapService.expired'
    case 'failed':
      return 'common.notifications.wrapService.failed'
  }
}

export default function WrapReceive() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { wrapRecvInfo, setWrapRecvInfo, setRecvInfo } = useContext(FlowContext)
  const { svcWallet } = useContext(WalletContext)
  const { notifyResult } = useContext(TxResultContext)

  const [receiver, setReceiver] = useState<string>(wrapRecvInfo?.receiver ?? '')
  const [sender, setSender] = useState<string>(wrapRecvInfo?.sender ?? '')
  const [quoteId, setQuoteId] = useState<string | undefined>(wrapRecvInfo?.quote?.id)
  const tracked = useSyncExternalStore(subscribeWrapDeposits, () => getWrapDeposit(quoteId))
  // A quote from before tracking existed isn't in the store; show it as it was.
  const quote = tracked?.quote ?? wrapRecvInfo?.quote
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [completed, setCompleted] = useState(false)
  const [scan, setScan] = useState(false)
  const [assetSheetOpen, setAssetSheetOpen] = useState(false)
  const [networkSheetOpen, setNetworkSheetOpen] = useState(false)
  const { options: networkOptions, labelFor: networkLabelFor } = useReceiveNetworks(wrapRecvInfo?.assetSymbol ?? '')
  const leaveForNetwork = useLeaveForReceiveNetwork()

  const chain = wrapRecvInfo ? requireSourceChain(wrapRecvInfo.chainId) : undefined
  const assetConfig = wrapRecvInfo ? requireAssetConfig(wrapRecvInfo.assetSymbol) : undefined

  const { t } = useTranslation()

  // Redirect out if we somehow got here without a selection.
  useEffect(() => {
    if (!wrapRecvInfo) navigate(Pages.ReceiveAmount)
  }, [wrapRecvInfo])

  if (!wrapRecvInfo || !chain || !assetConfig) return <Loading text={t('common.general.loading')} />

  const precision = assetConfig.precision

  // Load the Arkade receiving address (mint destination).
  useEffect(() => {
    if (!svcWallet || receiver) return
    getReceivingAddresses(svcWallet)
      .then(({ offchainAddr }) => setReceiver(offchainAddr))
      .catch((err) => {
        consoleError(err, 'error getting ark address')
        setError(extractError(err))
      })
  }, [svcWallet])

  // Follow the quote's progress. WrapDepositTracking polls it in the
  // background (so the transaction list shows it as pending after this screen
  // closes); this only reacts to what it stores.
  const notifiedRef = useRef(false)
  useEffect(() => {
    if (!quote) return
    if (wrapRecvInfo.quote !== quote) setWrapRecvInfo({ ...wrapRecvInfo, sender, receiver, quote })
    if (quote.status === 'completed' && !notifiedRef.current) {
      notifiedRef.current = true
      setCompleted(true)
      notifyResult(true, t('common.notifications.wrapService.assetReceived'))
    }
  }, [quote?.id, quote?.status])

  const handleCreateQuote = async () => {
    if (!chain.isValidAddress(sender)) {
      setError(t('errors.receive.wrapService.validAddress', { name: chain.name }))
      return
    }
    if (!receiver) {
      setError(t('errors.receive.wrapService.arkadeRcvAddress'))
      return
    }
    try {
      setLoading(true)
      setError('')
      const created = await createWrapQuote({
        chain: wrapRecvInfo.chainId,
        ticker: wrapRecvInfo.ticker,
        sender: sender.trim(),
        receiver,
      })
      saveWrapDeposit({ assetSymbol: wrapRecvInfo.assetSymbol, createdAt: Date.now(), quote: created })
      setQuoteId(created.id)
      setWrapRecvInfo({ ...wrapRecvInfo, sender: sender.trim(), receiver, quote: created })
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
        <Header text={t('common.general.success')} />
        <Content>
          <Success
            headline={t('common.notifications.wrapService.completed')}
            text={
              amount
                ? t('common.notifications.wrapService.arkRcv', { amount, ticker: wrapRecvInfo.ticker })
                : t('common.notifications.wrapService.wrappedRcv')
            }
          />
        </Content>
        <ButtonsOnBottom>
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} />
        </ButtonsOnBottom>
      </>
    )
  }

  if (scan) {
    return (
      <Scanner
        close={() => setScan(false)}
        label={t('common.notifications.wrapService.ownAddress', { name: chain.name })}
        onData={(data) => {
          setSender(data)
          setScan(false)
        }}
        onError={setError}
      />
    )
  }

  const assetSymbol = wrapRecvInfo.assetSymbol

  // Another asset is received on the main receive screen
  const handleAssetSelect = (symbol: string) => {
    if (symbol === assetSymbol) return
    const isBitcoin = symbol === ASSETS.BTC.symbol
    setRecvInfo((prev) => ({
      ...prev,
      assetId: isBitcoin ? undefined : getWrappedAssetId(symbol as AssetSymbol),
      method: isBitcoin ? (prev.method ?? TRANSFER_METHOD.bitcoin) : TRANSFER_METHOD.ark,
      invoice: undefined,
      pendingLnReceive: undefined,
    }))
    navigate(Pages.ReceiveAmount)
  }

  // Another chain starts over on this screen; the old quote keeps being tracked
  const startOver = (chainId: SourceChainId) => {
    const option = requireAssetChainOption(assetSymbol, chainId, 'wrap')
    setQuoteId(undefined)
    setError('')
    setWrapRecvInfo({ assetSymbol, chainId, ticker: option.ticker, receiver, sender: sender.trim() })
  }

  const handleNetworkSelect = (choice: string) => {
    if (choice === wrapRecvInfo.chainId) return
    const isMethod = (Object.values(TRANSFER_METHOD) as string[]).includes(choice)
    if (isMethod) {
      leaveForNetwork(choice as Parameters<typeof leaveForNetwork>[0], assetSymbol, receiver)
      return
    }
    startOver(choice as SourceChainId)
  }

  // The sender can still change while nothing has been deposited
  const canEditSender = quote?.status === 'pending' && !quote.amount

  const quoteLines: SendInfoLine[] = quote
    ? [
        { icon: 'info', text: t(statusLabel(quote.status)) },
        {
          icon: 'info',
          text: t('common.notifications.wrapService.expiry', { ticker: wrapRecvInfo.ticker, name: chain.name }),
        },
        ...(minAmount > BigInt(0)
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.minAmount', {
                  amount: prettyMinAmount(minAmount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(quote.amount
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.depositDetected', {
                  amount: prettyQuoteAmount(quote.amount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(remainingAmount > BigInt(0) && !isTerminalWrapStatus(quote.status)
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.remaining', {
                  amount: prettyMinAmount(remainingAmount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        {
          icon: 'fees',
          text: quote.fee_amount
            ? t('common.notifications.wrapService.serviceFee', {
                rate: SERVICE_FEE_PERCENT,
                amount: prettyQuoteAmount(quote.fee_amount, precision),
                ticker: wrapRecvInfo.ticker,
              })
            : t('common.notifications.wrapService.feeRate', { rate: SERVICE_FEE_PERCENT }),
        },
        ...(quote.network_fee_amount
          ? [
              {
                icon: 'fees' as const,
                text: t('common.notifications.wrapService.networkFee', {
                  amount: prettyAssetAmount(quoteBaseUnits(quote.network_fee_amount), precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
        ...(quote.payout_amount
          ? [
              {
                icon: 'info' as const,
                text: t('common.notifications.wrapService.payout', {
                  amount: prettyQuoteAmount(quote.payout_amount, precision),
                  ticker: wrapRecvInfo.ticker,
                }),
              },
            ]
          : []),
      ]
    : []

  const canReserve = Boolean(sender) && !loading

  return (
    <>
      <Header text='' back={goBack} />
      <Content>
        <Padded>
          <div className='v2-stack v2-stack--form'>
            <ErrorMessage error={Boolean(error)} text={error} />

            <SelectorField
              caption={t('common.general.receive')}
              label={assetConfig.name}
              icon={<AssetIcon symbol={assetSymbol} size={40} />}
              onClick={() => setAssetSheetOpen(true)}
            />
            <SelectorField
              caption={t('common.general.network')}
              label={networkLabelFor(wrapRecvInfo.chainId)}
              icon={<NetworkLogo logo={networkLogoFor(wrapRecvInfo.chainId)} />}
              onClick={() => setNetworkSheetOpen(true)}
            />

            {!quote ? (
              <>
                <SenderInput
                  caption={t('common.notifications.wrapService.ownAddress', { name: chain.name })}
                  value={sender}
                  placeholder={chain.addressPlaceholder}
                  onChange={setSender}
                  onScan={() => setScan(true)}
                />
                <ReceiveHint text={t('components.receive.senderHint')} />
              </>
            ) : (
              <>
                <SenderConfirmed
                  value={quote.sender ?? wrapRecvInfo.sender}
                  onEdit={canEditSender ? () => startOver(wrapRecvInfo.chainId) : undefined}
                />
                <DepositCard
                  title={t('components.receive.sendToAddress', { ticker: wrapRecvInfo.ticker })}
                  value={quote.treasury}
                />
                <SendInfoBox lines={quoteLines} />
              </>
            )}
          </div>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        {!quote ? (
          <Button
            label={loading ? t('common.general.reserving') : t('common.notifications.wrapService.getDepositAddress')}
            onClick={handleCreateQuote}
            disabled={!canReserve}
            {...CONFIRM_BUTTON_PROPS}
          />
        ) : (
          <Button label={t('common.general.done')} onClick={() => navigate(Pages.Wallet)} {...CONFIRM_BUTTON_PROPS} />
        )}
      </ButtonsOnBottom>
      <OptionSheet
        isOpen={assetSheetOpen}
        onClose={() => setAssetSheetOpen(false)}
        onSelect={handleAssetSelect}
        options={receiveAssetOptions()}
        selected={assetSymbol}
        title={t('components.assetNet.selectAsset')}
        searchable
      />
      <OptionSheet
        isOpen={networkSheetOpen}
        onClose={() => setNetworkSheetOpen(false)}
        onSelect={handleNetworkSelect}
        options={networkOptions}
        selected={wrapRecvInfo.chainId}
        title={t('components.receive.selectNetwork')}
      />
    </>
  )
}
