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
import { act, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { UserSubscriptionsDialog } from '../user-subscriptions-dialog'

test('does not replace the current user’s subscriptions with a late response', async () => {
  let finishFirst!: () => void
  const first = new Promise<void>((resolve) => {
    finishFirst = resolve
  })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/admin/plans') {
      return { data: { success: true, data: [] } }
    }
    const previousUser = url === '/api/subscription/admin/users/1/subscriptions'
    if (previousUser) await first
    return {
      data: {
        success: true,
        data: [
          {
            subscription: {
              id: 1,
              plan_id: previousUser ? 71 : 82,
              status: 'active',
            },
          },
        ],
      },
    }
  })
  const dialog = (id: number) => (
    <UserSubscriptionsDialog open user={{ id }} onOpenChange={vi.fn()} />
  )
  const view = render(dialog(1))
  view.rerender(dialog(2))
  await screen.findByText('#82')
  await act(async () => {
    finishFirst()
  })
  expect(screen.getByText('#82')).toBeVisible()
  expect(screen.queryByText('#71')).not.toBeInTheDocument()
})
