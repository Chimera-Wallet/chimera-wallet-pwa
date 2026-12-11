/**
 * Bank Send (Withdraw) Screen
 *
 * Allows users to withdraw crypto to fiat currency via bank transfer.
 * Collects user's bank details where fiat will be sent.
 */

import { useContext, useEffect, useState } from 'react'
import Content from '../../../components/Content'
import FlexCol from '../../../components/FlexCol'
import Header from '../../../components/Header'
import Padded from '../../../components/Padded'
import Button from '../../../components/Button'
import ButtonsOnBottom from '../../../components/ButtonsOnBottom'
import ErrorMessage from '../../../components/Error'
import TermsInfo from '../../../components/TermsInfo'
import AssetSelector from '../../../components/AssetSelector'
import NetworkSelector from '../../../components/NetworkSelector'
import AssetNetworkSelector, { type AssetNetworkChoice } from '../../../components/AssetNetworkSelector'
import InlineAmountInput from '../../../components/InlineAmountInput'
import BankTransferValidationMessages from '../../../components/BankTransferValidation'
import WaitingForRound from '../../../components/WaitingForRound'
import {
  ASSETS,
  centsToUnits,
  getAssetSymbolByAssetId,
  getBankTransferAssetList,
  getWrappedAssetId,
  prettyAssetNumber,
  requireAssetConfig,
  type AssetSymbol,
} from '../../../lib/assets'
import { assetSupportsWrap, requireAssetChainOption, type SourceChainId } from '../../../lib/sourceChains'
import { useBankUnitPrice } from '../../../hooks/useBankUnitPrice'
import { TERMS_AND_CONDITIONS, TRANSFER_METHOD, type TransferMethod } from '../../../lib/transferMethods'
import TransactionsIcon from '../../../icons/Transactions'
import { BankCircuitSelector, BankCurrencySelector, BankDataForm, SwiftSendFeeNotice } from '../../../components/BankDetails'
import { NavigationContext, Pages } from '../../../providers/navigation'
import { FlowContext } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import { FiatContext } from '../../../providers/fiat'
import { TxResultContext } from '../../../providers/txResult'
import {
  fundBankWithdrawal,
  resolvePendingBankWithdrawal,
  WithdrawalWalletNotConfiguredError,
} from '../../../lib/bankWithdrawalFlow'
import { useBankTransferValidation } from '../../../hooks/useBankTransferValidation'
import {
  emptyBankDetailsFields,
  getBankTransferConfigSync,
  getDefaultCircuit,
  getSupportedCircuits,
  getSupportedSendCurrencies,
  toBankData,
  type BankCircuit,
  type BankCurrency,
  type BankData,
  type BankDetailsFields,
} from '../../../lib/bankTransferConfig'
import { fetchKycBankData, getUserEmailForBankTransfer, type KycBankData } from '../../../lib/kyc'
import { AspContext } from '@/providers/asp'
import rightIcon from '../../../../public/images/icons/ Right.png'
import {useTranslation} from 'react-i18next'

export default function BankSend() {
  const { navigate, goBack } = useContext(NavigationContext)
  const { bankSendInfo, setBankSendInfo, sendInfo, setSendInfo, setUnwrapSendInfo, setCurrentBankOrderType } =
    useContext(FlowContext)
  const { balance, spendableBalance, svcWallet, assetBalances, assetMetadataCache } = useContext(WalletContext)
  const { fromCurrency } = useContext(FiatContext)
  const { notifyResult } = useContext(TxResultContext)
  const bankUnitPrice = useBankUnitPrice()

  const bankConfig = getBankTransferConfigSync()

  // Asset and network state (matching SendForm layout). Starts on the asset the
  // send flow carries, when it can be sold by bank transfer.
  const sellAssets = getBankTransferAssetList('sell')
  const [selectedAsset, setSelectedAsset] = useState<AssetSymbol>(() => {
    const assetId = sendInfo.assets?.[0]?.assetId
    const fromFlow = assetId ? getAssetSymbolByAssetId(assetId) : undefined
    return fromFlow && sellAssets.some((asset) => asset.symbol === fromFlow) ? fromFlow : 'BTC'
  })
  const isBtc = selectedAsset === ASSETS.BTC.symbol
  // BTC is plain sats; anything else is an Arkade asset with its own decimals.
  const selectedAssetId = isBtc ? undefined : getWrappedAssetId(selectedAsset)
  const selectedDecimals = isBtc
    ? ASSETS.BTC.precision
    : ((selectedAssetId ? assetMetadataCache.get(selectedAssetId)?.metadata?.decimals : undefined) ??
      requireAssetConfig(selectedAsset).precision)
  const selectedMethod: TransferMethod = sendInfo.method ?? TRANSFER_METHOD.bank

  // Form state
  const [currency, setCurrency] = useState<BankCurrency>(bankSendInfo.currency || bankConfig.defaultCurrency)
  const [circuit, setCircuit] = useState<BankCircuit>(bankSendInfo.circuit || getDefaultCircuit(currency))
  const [amount, setAmount] = useState<number>(bankSendInfo.amount || 0)

  // Bank details form state. SWIFT includes the structured beneficiary
  // address required by IBSettle's international payment rail
  // (see bankTransferConfig.ts::BankDataSwift)
  const [bankFields, setBankFields] = useState<BankDetailsFields>(emptyBankDetailsFields)

  // API state
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  // Validation
  const numAmount = amount
  const validation = useBankTransferValidation({ amount: numAmount, currency, circuit })

  const [availableBalance, setAvailableBalance] = useState(0)
  // The selected asset's spendable balance, in its base units
  const selectedBalance = isBtc
    ? BigInt(availableBalance)
    : (assetBalances.find((asset) => asset.assetId === selectedAssetId)?.amount ?? BigInt(0))
  const { aspInfo } = useContext(AspContext)
  const { t } = useTranslation()


  const smartSetError = (str: string) => {
    setError(str === '' ? (aspInfo.unreachable ? t('errors.send.arkade.server') : '') : str)
  }

  const handleOrderHistory = () => {
    navigate(Pages.BankOrderHistory)
  }

  // Kept in the send flow too, so switching to another network from here
  // carries on with the same asset.
  const handleAssetSelect = (symbol: AssetSymbol) => {
    setSelectedAsset(symbol)
    const assetId = symbol === ASSETS.BTC.symbol ? undefined : getWrappedAssetId(symbol)
    setSendInfo({ ...sendInfo, assets: assetId ? [{ assetId, amount: BigInt(0) }] : undefined })
  }

  const handleNetworkChoice = (choice: AssetNetworkChoice | TransferMethod) => {
    if (choice === TRANSFER_METHOD.bank) return
    const symbol = requireAssetConfig(selectedAsset).symbol
    if (choice === TRANSFER_METHOD.ark || !assetSupportsWrap(symbol, 'unwrap')) {
      setSendInfo({ ...sendInfo, method: choice as TransferMethod })
      navigate(Pages.SendForm)
      return
    }
    // Native destination chain -> Arkade Unwrap flow, as from the wallet home
    const option = requireAssetChainOption(symbol, choice as SourceChainId, 'unwrap')
    setUnwrapSendInfo({ assetSymbol: symbol, chainId: choice as SourceChainId, ticker: option.ticker, receiver: '' })
    navigate(Pages.UnwrapSend)
  }

  /**
   * The amount of the selected asset that `fiatAmount` in the bank currency
   * buys, in its base units. BTC is priced by FiatContext, any other asset per
   * whole unit like the amount input shows it. Undefined when no price is known.
   */
  const fiatToBaseUnits = (fiatAmount: number): number | undefined => {
    if (isBtc) return fromCurrency(fiatAmount, currency)
    const unitPrice = bankUnitPrice(selectedAsset, currency)
    if (!unitPrice) return
    return Math.round((fiatAmount / unitPrice) * Math.pow(10, selectedDecimals))
  }

  // Update circuit when currency changes
  useEffect(() => {
    const circuits = getSupportedCircuits(currency)
    if (!circuits.includes(circuit)) {
      setCircuit(getDefaultCircuit(currency))
    }
  }, [currency])

    // update available balance
  useEffect(() => {
    if (!svcWallet) return
    svcWallet
      .getBalance()
      .then((bal) => setAvailableBalance(bal.available))
      .catch(smartSetError)
  }, [balance])

  // A KYC-verified customer's IBAN and name, read from ID-Flow. `undefined`
  // while loading, `null` when unavailable.
  const [kycBankData, setKycBankData] = useState<KycBankData | null>()
  useEffect(() => {
    if (!validation.kycVerified) return
    let cancelled = false
    fetchKycBankData().then((data) => {
      if (cancelled) return
      setKycBankData(data)
      // Prefill whatever the form still needs, in case it has to be shown.
      if (data)
        setBankFields((fields) => ({
          ...fields,
          iban: fields.iban || data.iban || '',
          accountHolderName: fields.accountHolderName || data.accountHolderName || '',
        }))
    })
    return () => {
      cancelled = true
    }
  }, [validation.kycVerified])

  // For SEPA, a KYC-verified customer isn't asked for bank details: the IBAN
  // and name come from their KYC and are sent with the order. They must be
  // sent, not left for ramp to fill in: ramp only looks a customer's KYC up
  // for orders at or above its KYC threshold, and rejects a smaller SEPA order
  // without an IBAN ("destination_bank_address (IBAN) is required"). Without
  // a name, ramp would also pay out to the customer's email as beneficiary.
  // swift/us always need the form (BIC/address, or account + routing number,
  // aren't things KYC provides).
  const kycSepaData =
    kycBankData?.iban && kycBankData.accountHolderName
      ? toBankData('sepa', { ...emptyBankDetailsFields, iban: kycBankData.iban, accountHolderName: kycBankData.accountHolderName })
      : null
  const kycLoading = validation.kycVerified && circuit === 'sepa' && kycBankData === undefined
  const skipBankDetails = validation.kycVerified && circuit === 'sepa' && kycSepaData !== null

  const validateBankDetails = (): BankData | null => {
    const bankData = toBankData(circuit, bankFields)
    if (bankData) return bankData
    switch (circuit) {
      case 'sepa':
        setError(t('errors.send.bank.ibanName'))
        break
      case 'swift':
        setError('Please fill in all SWIFT transfer fields, including your address')
        break
      case 'us':
        setError('Please enter your account holder name, account number, and routing number')
        break
      default:
        setError(t('errors.send.bank.invalidTransfer'))
    }
    return null
  }

  const resumePendingWithdrawal = async (): Promise<boolean> => {
    const pending = await resolvePendingBankWithdrawal()
    if (pending.kind === 'none') return false

    setBankSendInfo({ ...bankSendInfo, order: pending.order })
    setCurrentBankOrderType('send')

    if (pending.kind === 'settled') return false

    if (pending.kind === 'progressed') {
      navigate(Pages.BankOrderStatus)
      return true
    }

    throw new Error(
      pending.fundingState === 'funded'
        ? 'Your withdrawal payment is awaiting confirmation. Please check the order status before starting another withdrawal.'
        : 'Your previous withdrawal payment may still be processing. Please check the order status before trying again.',
    )
  }

  const handleCreateWithdraw = async () => {
    try {
      setLoading(true)
      setError('')
      if (await resumePendingWithdrawal()) return
    } catch (err) {
      setError(err instanceof Error ? err.message : t('errors.send.bank.failedWithdrawal'))
      return
    } finally {
      setLoading(false)
    }

    if (!validation.canProceed) {
      if (!validation.kycVerified && validation.kycRequired) {
        navigate(Pages.SettingsKYC)
        return
      }
      return
    }

    let bankData: BankData | undefined
    if (skipBankDetails && kycSepaData) {
      bankData = kycSepaData
    } else {
      const validated = validateBankDetails()
      if (!validated) return
      bankData = validated
    }

    try {
      setLoading(true)
      setError('')

      // Convert the fiat amount to the asset's base units at the live price
      const required = fiatToBaseUnits(numAmount)
      if (!required || !Number.isSafeInteger(required) || required <= 0) {
        setError(t('errors.send.bank.priceUnavailable', { asset: selectedAsset }))
        return
      }

      // Check balance before doing anything. For BTC that's what can be spent
      // now (getBalance().available), never the wallet total: the total counts
      // the sats the wallet's assets travel on.
      const spendable = selectedBalance
      if (spendable < BigInt(required)) {
        // The message has to be assigned to state — building the string alone
        // left the screen silent, so the button just appeared to do nothing.
        const pretty = (units: bigint) => prettyAssetNumber(centsToUnits(units, selectedDecimals), selectedDecimals)
        setError(
          t('errors.send.bank.insufficientBalance', {
            required: pretty(BigInt(required)),
            balance: pretty(spendable),
            asset: selectedAsset,
          }),
        )
        return
      }

      // Every Arkade output carries the server's dust amount in sats. Selling
      // part of an asset sends what's kept back as change, which needs its own
      // dust carrier, paid from BTC. Without it the payment fails only after
      // ramp's order exists, and that order then blocks the next withdrawal
      // until it expires, so check before creating it. A full sale's carrier
      // comes from the coins it spends.
      const dust = Number(aspInfo.dust)
      if (!isBtc && BigInt(required) < spendable && spendableBalance < dust) {
        setError(t('errors.send.bank.needsBtcForChange', { asset: selectedAsset, sats: dust }))
        return
      }

      if (!svcWallet) {
        setError(t('errors.send.wallet.notReady'))
        return
      }

      // Register the withdrawal order with the backend, then fund it
      await fundBankWithdrawal({
        svcWallet,
        signerPubkey: aspInfo.signerPubkey,
        asset: selectedAsset,
        decimals: selectedDecimals,
        currency,
        circuit,
        bankData,
        amount: required,
        email: getUserEmailForBankTransfer(),
        onOrderCreated: (order) => {
          setBankSendInfo({
            currency,
            circuit,
            amount: numAmount,
            bankData,
            order,
          })
          setCurrentBankOrderType('send')
        },
        onFunding: () => setSending(true),
      })

      // Success popup, then land on the order-status screen to track the payout
      notifyResult(true, t('common.notifications.bank.submissionSuccess')).then(() => navigate(Pages.BankOrderStatus))
    } catch (err) {
      if (err instanceof WithdrawalWalletNotConfiguredError) {
        setError(t('errors.send.wallet.notConfigured'))
        return
      }
      setError(err instanceof Error ? err.message : t('errors.send.bank.failedWithdrawal'))
      setSending(false)
      notifyResult(false, t('common.notifications.bank.submissionFailed'))
    } finally {
      setLoading(false)
    }
  }

  const canSubmit =
    validation.canProceed &&
    !kycLoading &&
    (skipBankDetails || toBankData(circuit, bankFields) !== null) &&
    !loading &&
    !sending

  if (sending) {
    return (
      <>
        <Header text= {t('common.general.send')} />
        <Content>
          <WaitingForRound />
        </Content>
      </>
    )
  }

  return (
    <>
      <Header
        text=''
        back={goBack}
        auxIcon={<TransactionsIcon />}
        auxFunc={handleOrderHistory}
        auxAriaLabel= {t('common.orderHistory')}
      />
      <Content>
        <Padded>
          <FlexCol gap='1.5rem'>
            <ErrorMessage error={Boolean(error)} text={error} />

            {/* Inline Amount Input with swap functionality */}
            <InlineAmountInput value={amount} onChange={setAmount} asset={selectedAsset} bankCurrency={currency} />

            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'center', }}>
                <AssetSelector
                  label=''
                  assets={sellAssets}
                  selected={selectedAsset}
                  onSelect={handleAssetSelect}
                  selectedBalance={selectedBalance}
                  selectedDecimals={selectedDecimals}
                  style={{
                    display: 'flex',
                    justifyContent: 'center',
                    width: '235px',
                    height: '36px',
                    borderRadius: '2.5rem',
                    fontSize: '14px',
                    fontWeight: '600',
                  }}
                />
              </div>
            {assetSupportsWrap(requireAssetConfig(selectedAsset).symbol, 'unwrap') ? (
              <AssetNetworkSelector
                assetSymbol={requireAssetConfig(selectedAsset).symbol}
                mode='send'
                label=''
                selected={TRANSFER_METHOD.bank}
                onSelect={handleNetworkChoice}
                style={{ borderRadius: '2.5rem' }}
              />
            ) : (
            <NetworkSelector
              assetSymbol={selectedAsset}
              mode='send'
              label=''
              selected={selectedMethod}
              onSelect={handleNetworkChoice}
              style = {{
                borderRadius : '2.5rem',
              }}
            />
            )}

            <FlexCol gap='1rem'>
              {/* Currency Selection */}
              <BankCurrencySelector selectedCurrency={currency} onSelect={setCurrency} currencies={getSupportedSendCurrencies()} />

              {/* Transfer Method */}
              <BankCircuitSelector currency={currency} selectedCircuit={circuit} onSelect={setCircuit} />
            </FlexCol>

            {/* Bank Transfer Terms & Conditions — mirrors BankReceive, and the
                other send methods, which all show them under the selectors */}
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', width: '100%' }}>
              <TermsInfo items={TERMS_AND_CONDITIONS.send.bank} />
            </div>

            {/* SWIFT fee notice */}
            {circuit === 'swift' ? <SwiftSendFeeNotice currency={currency} /> : null}

            {/* Bank Details Section - hidden when KYC email bypasses requirement */}
            {!skipBankDetails && !kycLoading && (
              <FlexCol gap='1rem'>
                <BankDataForm circuit={circuit} value={bankFields} onChange={setBankFields} />
              </FlexCol>
            )}
            </div>


            {/* Validation and KYC messages */}
            <BankTransferValidationMessages validation={validation} />
          </FlexCol>
        </Padded>
      </Content>
      <ButtonsOnBottom>
        <Button
          label={loading ? t('common.notifications.bank.creatingOrder') : t('common.notifications.bank.createWithdrawal')}
          onClick={handleCreateWithdraw}
          icon = {<img src = {rightIcon} alt = 'rightArrow' style = {{width: '16px', height: '16px', filter: 'brightness(0) invert(1)', marginLeft: '0.5rem'}} />}
          disabled={!canSubmit}
          loading={loading}
          style = {{ margin: '4px 0', fontFamily: 'Titillium Web', fontStyle:'semibold', fontWeight : 600, width: '100%', height: '48px', borderRadius: '16px',}}
        />
      </ButtonsOnBottom>
    </>
  )
}
