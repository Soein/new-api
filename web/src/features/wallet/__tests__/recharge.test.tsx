/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { expect, test, vi } from 'vitest'

import { RechargeFormCard } from '../components/recharge-form-card'

function RechargeForm() {
  const [amount, setAmount] = useState(5)
  return (
    <RechargeFormCard
      topupInfo={{
        enable_online_topup: true,
        enable_stripe_topup: false,
        pay_methods: [{ type: 'card', name: 'Card' }],
        min_topup: 5,
        stripe_min_topup: 1,
        amount_options: [20],
        discount: {},
      }}
      presetAmounts={[{ value: 20 }]}
      selectedPreset={null}
      topupAmount={amount}
      onSelectPreset={(preset) => setAmount(preset.value)}
      onTopupAmountChange={setAmount}
      paymentAmount={amount}
      calculating={false}
      paymentLoading={null}
      redemptionCode=''
      redeeming={false}
      onPaymentMethodSelect={vi.fn()}
      onRedemptionCodeChange={vi.fn()}
      onRedeem={vi.fn()}
    />
  )
}

test('keeps a cleared amount empty until a preset is selected', () => {
  render(<RechargeForm />)
  const input = screen.getByRole('spinbutton')
  expect(input).toHaveValue(5)
  fireEvent.change(input, { target: { value: '' } })
  expect(input).toHaveValue(null)
  expect(screen.getByRole('button', { name: /^Card/ })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: /^20 / }))
  expect(input).toHaveValue(20)
  expect(screen.getByRole('button', { name: 'Card' })).toBeEnabled()
})
