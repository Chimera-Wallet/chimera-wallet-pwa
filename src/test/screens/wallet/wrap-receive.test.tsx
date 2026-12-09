import { useContext, useState } from 'react'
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

function Harness() {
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
      <WalletContext.Provider value={{ ...wallet, svcWallet: { getAddress } as unknown as ServiceWorkerWallet }}>
        <WrapReceive />
      </WalletContext.Provider>
    </FlowContext.Provider>
  )
}

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
})

it('reserves and displays a wrap deposit address without asking where funds come from', async () => {
  const createQuote = vi.spyOn(bridge, 'createWrapQuote').mockResolvedValue({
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
  })
  render(<Harness />)
  const button = screen.getByRole('button', { name: 'Get deposit address' })
  expect(screen.queryByRole('textbox')).not.toBeInTheDocument()
  await waitFor(() => expect(button).toBeEnabled())

  fireEvent.click(button)

  expect(createQuote).toHaveBeenCalledExactlyOnceWith({ chain: 'ethereum', ticker: 'USDT', receiver })
  expect(await screen.findByTestId('receive-address')).toHaveTextContent(treasury)
  expect(screen.getByText(/partial deposits are not refunded/)).toBeInTheDocument()
})
