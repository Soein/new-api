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
import { act, cleanup, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { SubscriptionPlansCard } from '../components/subscription-plans-card'

test('updates remaining days and removes an expired subscription from the active count', async () => {
  const now = 1_800_000_000
  vi.useFakeTimers({ now: now * 1000 })
  const client = new QueryClient()
  const subscriptions = [
    {
      subscription: {
        id: 1,
        plan_id: 3,
        status: 'active',
        end_time: now + 86460,
      },
    },
  ]
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    const data =
      url === '/api/subscription/plans'
        ? []
        : {
            subscriptions,
            all_subscriptions: subscriptions,
          }
    return { data: { success: true, data } }
  })
  try {
    render(
      <QueryClientProvider client={client}>
        <SubscriptionPlansCard topupInfo={null} />
      </QueryClientProvider>
    )
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(screen.getByText('2 days remaining')).toBeVisible()
    expect(screen.getByText('1 active')).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(60_001))
    expect(screen.getByText('1 days remaining')).toBeVisible()
    await act(async () => vi.advanceTimersByTimeAsync(86_400_000))
    expect(screen.getByText('Expired')).toBeVisible()
    expect(screen.queryByText('1 active')).toBeNull()
  } finally {
    cleanup()
    client.clear()
    vi.useRealTimers()
  }
})
