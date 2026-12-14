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
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { api } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { useAuthStore } from '@/stores/auth-store'

import { useBillingHistory } from '../use-billing-history'

function pendingResponse() {
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  return { pending, finish }
}

function orders(tradeNo: string) {
  return {
    data: {
      success: true,
      data: { total: 20, items: [{ trade_no: tradeNo }] },
    },
  }
}

beforeEach(() => {
  useAuthStore
    .getState()
    .auth.setUser({ id: 3, username: 'operator', role: ROLE.ADMIN })
})

afterEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState(), true)
  vi.useRealTimers()
})

test('keeps current results visible during ordinary search debounce and loads only the final term', async () => {
  vi.useFakeTimers()
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce(orders('original'))
    .mockResolvedValue(orders('filtered'))
  const { result } = renderHook(() => useBillingHistory())
  await act(async () => vi.advanceTimersByTimeAsync(0))
  await act(async () => result.current.handleSearch('f'))
  await act(async () => result.current.handleSearch('filtered'))
  expect(result.current.loading).toBe(false)
  expect(result.current.records[0].trade_no).toBe('original')
  expect(get).toHaveBeenCalledTimes(1)
  await act(async () => vi.advanceTimersByTimeAsync(500))
  expect(get.mock.calls.at(-1)?.[0]).toBe(
    '/api/user/topup?p=1&page_size=10&keyword=filtered'
  )
  expect(result.current.records[0].trade_no).toBe('filtered')
})

test('completing a previous page’s order refreshes the current page and awaits its records', async () => {
  const order = pendingResponse()
  const refresh = pendingResponse()
  vi.spyOn(api, 'post').mockImplementation(async () => {
    await order.pending
    return { data: { success: true } }
  })
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce(orders('page-one'))
    .mockResolvedValueOnce(orders('page-two'))
    .mockImplementationOnce(async () => {
      await refresh.pending
      return orders('page-two-refreshed')
    })
  const { result } = renderHook(() => useBillingHistory())
  let completion!: Promise<boolean>
  await act(async () => {
    completion = result.current.handleCompleteOrder('page-one')
  })
  await act(async () => result.current.handlePageChange(2))
  expect(result.current.records[0].trade_no).toBe('page-two')
  await act(async () => order.finish())
  expect(get.mock.calls.at(-1)?.[0]).toBe('/api/user/topup?p=2&page_size=10')
  expect(result.current.loading).toBe(true)
  expect(result.current.completing).toBe(true)
  await act(async () => {
    refresh.finish()
    expect(await completion).toBe(true)
  })
  expect(result.current.loading).toBe(false)
  expect(result.current.completing).toBe(false)
  expect(result.current.records[0].trade_no).toBe('page-two-refreshed')
})

test('a completed order stays settled when an earlier GET for the same page arrives late', async () => {
  const order = pendingResponse()
  const stalePage = pendingResponse()
  const original = api.defaults.adapter
  onTestFinished(() => {
    api.defaults.adapter = original
  })
  let settled = false
  const requests: string[] = []
  // Keep the HTTP client's in-flight GET merging active for this race.
  api.defaults.adapter = async (config) => {
    const response = { config, status: 200, statusText: 'OK', headers: {} }
    if (config.method === 'post') {
      await order.pending
      settled = true
      return { ...response, data: { success: true } }
    }
    const status = settled ? 'success' : 'pending'
    requests.push(config.url ?? '')
    if (requests.length === 2) await stalePage.pending
    return {
      ...response,
      data: {
        success: true,
        data: { total: 1, items: [{ trade_no: 'same-order', status }] },
      },
    }
  }
  const { result } = renderHook(() => useBillingHistory())
  let completion!: Promise<boolean>
  await act(async () => {
    completion = result.current.handleCompleteOrder('same-order')
  })
  await act(async () => result.current.handlePageSizeChange(20))
  expect(requests).toHaveLength(2)
  await act(async () => order.finish())
  await act(async () => {
    stalePage.finish()
    expect(await completion).toBe(true)
  })
  expect(result.current.records[0].status).toBe('success')
  expect(requests.slice(1)).toEqual([
    '/api/user/topup?p=1&page_size=20',
    '/api/user/topup?p=1&page_size=20',
  ])
})

test('an order refresh respects the current user scope and pending search, ignoring older admin results', async () => {
  vi.useFakeTimers()
  const order = pendingResponse()
  const oldPage = pendingResponse()
  vi.spyOn(api, 'post').mockImplementation(async () => {
    await order.pending
    return { data: { success: true } }
  })
  const get = vi
    .spyOn(api, 'get')
    .mockResolvedValueOnce(orders('page-one'))
    .mockImplementationOnce(async () => {
      await oldPage.pending
      return orders('other-user')
    })
    .mockResolvedValue(orders('my-order'))
  const { result } = renderHook(() => useBillingHistory())
  let completion!: Promise<boolean>
  await act(async () => {
    completion = result.current.handleCompleteOrder('page-one')
  })
  await act(async () => result.current.handlePageChange(2))
  await act(async () => {
    result.current.handleSearch('my-order')
    useAuthStore
      .getState()
      .auth.setUser({ id: 3, username: 'operator', role: ROLE.USER })
    result.current.handlePageSizeChange(20)
  })
  await act(async () => order.finish())
  await act(async () => vi.advanceTimersByTimeAsync(500))
  await act(async () => oldPage.finish())
  expect(await completion).toBe(true)
  expect(get.mock.calls.slice(2).map(([url]) => url)).toEqual([
    '/api/user/topup/self?p=1&page_size=20&keyword=my-order',
  ])
  expect(result.current.loading).toBe(false)
  expect(result.current.records[0].trade_no).toBe('my-order')
})
