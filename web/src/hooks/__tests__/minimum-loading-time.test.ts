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
import { afterEach, expect, it, vi } from 'vitest'

import { useMinimumLoadingTime } from '../use-minimum-loading-time'

afterEach(() => {
  vi.useRealTimers()
})

it('keeps the skeleton until the minimum from the latest request has elapsed', () => {
  vi.useFakeTimers()
  const { result, rerender } = renderHook(
    (loading) => useMinimumLoadingTime(loading, 500),
    { initialProps: false }
  )
  expect(result.current).toBe(false)
  rerender(true)
  rerender(false)
  act(() => vi.advanceTimersByTime(300))
  rerender(true)
  rerender(false)
  act(() => vi.advanceTimersByTime(499))
  expect(result.current).toBe(true)
  act(() => vi.advanceTimersByTime(1))
  expect(result.current).toBe(false)
})

it('keeps a slow request visible and hides it immediately on completion', () => {
  vi.useFakeTimers()
  const { result, rerender } = renderHook(
    (loading) => useMinimumLoadingTime(loading, 500),
    { initialProps: true }
  )
  act(() => vi.advanceTimersByTime(550))
  expect(result.current).toBe(true)
  rerender(false)
  expect(result.current).toBe(false)
})
