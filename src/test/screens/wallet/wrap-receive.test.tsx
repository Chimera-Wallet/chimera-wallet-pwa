import { StrictMode, useContext, useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ServiceWorkerWallet } from '@arkade-os/sdk'
import '../../../lib/i18n'
import * as bridge from '../../../lib/arkadeWrap'
import { FlowContext, type WrapRecvInfo } from '../../../providers/flow'
import { WalletContext } from '../../../providers/wallet'
import WrapReceive from '../../../screens/Wallet/Receive/WrapReceive'

const receiver = 'ark1receiver'
const treasury = '0x1234567890123456789012345678901234567890'
const getAddress = vi.fn(async () => receiver)
const svcWallet = { getAddress } as unknown as ServiceWorkerWallet

function Harness({ screenKey = 'initial' }: { screenKey?: string }) {
  const flow = useContext(FlowContext)
  const wallet = useContext(WalletContext)
  const [wrapRecvInfo, setWrapRecvInfo] = useState<WrapRecvInfo | undefined>({
    assetSymbol: 'USDT',
    chainId: 'ethereum',
    ticker: 'USDT',
    receiver: '',
  })
  return (
    <FlowContext.Provider value={{ ...flow, wrapRecvInfo, setWrapRecvInfo }}>
      <WalletContext.Provider value={{ ...wallet, svcWallet }}>
        <WrapReceive key={screenKey} />
      </WalletContext.Provider>
    </FlowContext.Provider>
  )
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

function pendingQuote(): bridge.WrapQuote {
  return {
    id: 'wrap-quote',
    type: 'wrap',
    chain: 'ethereum',
    ticker: 'USDT',
    receiver,
    treasury,
    status: 'pending',
    amount: null,
    fee_amount: null,
    payout_amount: null,
    deposit_tx_hash: null,
    mint_tx_hash: null,
    burn_tx_hash: null,
    payout_tx_hash: null,
    min_amount: '1000000',
    expiry: Date.now() + 60_000,
  }
}

it('reserves and displays a wrap deposit address as soon as the receiver is available', async () => {
  const createQuote = vi.spyOn(bridge, 'createWrapQuote').mockResolvedValue(pendingQuote())
  render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  )
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Get deposit address' })).not.toBeInTheDocument()

  expect(await screen.findByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledExactlyOnceWith({ chain: 'ethereum', ticker: 'USDT', receiver })
  expect(screen.getByText(/partial deposits are not refunded/)).toBeInTheDocument()
})

it('shows progress and reuses the pending request if the same receive flow is remounted', async () => {
  let resolveQuote!: (quote: bridge.WrapQuote) => void
  const pendingRequest = new Promise<bridge.WrapQuote>((resolve) => {
    resolveQuote = resolve
  })
  const createQuote = vi.spyOn(bridge, 'createWrapQuote').mockReturnValue(pendingRequest)
  const { rerender } = render(<Harness />)
  expect(screen.getByRole('status')).toHaveTextContent('Reserving...')
  await waitFor(() => expect(createQuote).toHaveBeenCalledTimes(1))

  rerender(<Harness screenKey='reopened' />)
  expect(screen.getByRole('status')).toBeInTheDocument()
  resolveQuote(pendingQuote())

  expect(await screen.findByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledTimes(1)
})

it('offers a manual retry only after reservation fails', async () => {
  const createQuote = vi
    .spyOn(bridge, 'createWrapQuote')
    .mockRejectedValueOnce(new Error('Bridge unavailable'))
    .mockResolvedValueOnce(pendingQuote())
  render(<Harness />)

  const retry = await screen.findByRole('button', { name: 'Retry' })
  expect(screen.getByText('Bridge unavailable')).toBeInTheDocument()
  expect(createQuote).toHaveBeenCalledTimes(1)
  fireEvent.click(retry)

  expect(await screen.findByTestId('receive-address')).toHaveTextContent(treasury)
  expect(createQuote).toHaveBeenCalledTimes(2)
})
