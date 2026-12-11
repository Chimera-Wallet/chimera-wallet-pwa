import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import InlineAmountInput from '../../components/InlineAmountInput'
import { ConfigContext } from '../../providers/config'
import { FiatContext } from '../../providers/fiat'
import { AssetPricesContext } from '../../providers/assetPrices'
import { mockConfigContextValue, mockFiatContextValue } from '../screens/mocks'

describe('InlineAmountInput', () => {
  it('emits asset amounts as bigint base units using the supplied precision', () => {
    const onAssetAmountChange = vi.fn()
    render(
      <ConfigContext.Provider value={mockConfigContextValue as any}>
        <FiatContext.Provider value={mockFiatContextValue as any}>
          <InlineAmountInput
            asset='ETH'
            allowFiat={false}
            onAssetAmountChange={onAssetAmountChange}
            onChange={() => {}}
            precision={18}
            value={0}
          />
        </FiatContext.Provider>
      </ConfigContext.Provider>,
    )

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '1.5' } })

    expect(onAssetAmountChange).toHaveBeenCalledWith(BigInt('1500000000000000000'))

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '.' } })

    expect(onAssetAmountChange).toHaveBeenLastCalledWith(BigInt(0))
  })

  it('renders small asset values without scientific notation', () => {
    render(
      <ConfigContext.Provider value={mockConfigContextValue as any}>
        <FiatContext.Provider value={mockFiatContextValue as any}>
          <InlineAmountInput asset='ETH' displayValue='0.00000000997' onChange={() => {}} value={9.97e-9} />
        </FiatContext.Provider>
      </ConfigContext.Provider>,
    )

    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('0.00000000997')
  })

  const renderAsset = (rate: number, onAssetAmountChange = vi.fn(), variant: 'default' | 'v2' = 'v2') =>
    render(
      <ConfigContext.Provider value={mockConfigContextValue as any}>
        <FiatContext.Provider value={mockFiatContextValue as any}>
          <AssetPricesContext.Provider value={{ getPriceData: () => ({ rate }), loading: false }}>
            <InlineAmountInput
              variant={variant}
              asset='USDT'
              onAssetAmountChange={onAssetAmountChange}
              onChange={() => {}}
              precision={6}
              value={0}
            />
          </AssetPricesContext.Provider>
        </FiatContext.Provider>
      </ConfigContext.Provider>,
    )

  it('offers the fiat toggle for a priced asset and converts fiat entry at its market price', () => {
    const onAssetAmountChange = vi.fn()
    renderAsset(0.9, onAssetAmountChange)

    fireEvent.click(screen.getByRole('button', { name: 'Toggle between crypto and fiat' }))
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '9' } })

    // 9 fiat at 0.9 per USDT is 10 USDT, in 6-decimal base units
    expect(onAssetAmountChange).toHaveBeenLastCalledWith(BigInt(10_000_000))
    expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('9')
  })

  it('hides the fiat toggle for an asset without a market price', () => {
    renderAsset(0)
    expect(screen.queryByRole('button', { name: 'Toggle between crypto and fiat' })).not.toBeInTheDocument()
  })
})
