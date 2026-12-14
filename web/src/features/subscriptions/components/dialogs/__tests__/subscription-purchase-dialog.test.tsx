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
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { subscriptionPlanSchema } from '../../../types'
import { SubscriptionPurchaseDialog } from '../subscription-purchase-dialog'

test('starts a new purchase with the first available payment method', async () => {
  const user = userEvent.setup()
  const client = new QueryClient()
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { message: 'failed' } })
  const plan = subscriptionPlanSchema.parse({
    id: 7,
    title: 'Monthly',
    price_amount: 12,
    duration_unit: 'month',
    duration_value: 1,
    quota_reset_period: 'never',
    enabled: true,
    sort_order: 1,
    max_purchase_per_user: 0,
    total_amount: 0,
  })
  const methods = [{ type: 'card' }, { type: 'bank' }]
  const dialog = (open: boolean, epayMethods = methods) => (
    <QueryClientProvider client={client}>
      <SubscriptionPurchaseDialog
        plan={{ plan }}
        open={open}
        onOpenChange={vi.fn()}
        enableOnlineTopUp
        epayMethods={epayMethods}
      />
    </QueryClientProvider>
  )
  const view = render(dialog(true))
  expect(screen.getByRole('combobox')).toHaveValue('card')
  await user.click(screen.getByRole('combobox'))
  await user.click(await screen.findByRole('option', { name: 'bank' }))
  expect(screen.getByRole('combobox')).toHaveValue('bank')
  view.rerender(dialog(false))
  view.rerender(dialog(true))
  expect(screen.getByRole('combobox')).toHaveValue('card')
  view.rerender(dialog(true, [{ type: 'wallet' }]))
  await user.click(screen.getByRole('button', { name: 'Pay' }))
  expect(post).toHaveBeenCalledWith('/api/subscription/epay/pay', {
    plan_id: 7,
    payment_method: 'wallet',
  })
})
