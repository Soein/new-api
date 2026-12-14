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
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

import { Input } from '@/components/ui/input'

import { useDebouncedColumnFilter } from '../use-debounced-column-filter'

afterEach(() => {
  vi.useRealTimers()
})

function Search(props: { value: string; onFilter: () => void }) {
  const { inputValue, onChange, onCompositionStart, onCompositionEnd } =
    useDebouncedColumnFilter({
      columnId: 'name',
      columnFilters: [{ id: 'name', value: props.value }],
      onColumnFiltersChange: props.onFilter,
    })
  return (
    <Input
      value={inputValue}
      onChange={onChange}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
    />
  )
}

it('a URL change cancels the pending edit without writing an old value back', () => {
  vi.useFakeTimers()
  const onFilter = vi.fn()
  const { rerender } = render(<Search value='first' onFilter={onFilter} />)
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: 'draft' } })
  rerender(<Search value='second' onFilter={onFilter} />)
  expect(input).toHaveValue('second')
  act(() => vi.advanceTimersByTime(500))
  expect(onFilter).not.toHaveBeenCalled()
})

it('waits for composition to finish and delivers the draft to the latest listener', () => {
  vi.useFakeTimers()
  const previous = vi.fn()
  const latest = vi.fn()
  const { rerender } = render(<Search value='' onFilter={previous} />)
  const input = screen.getByRole('textbox')
  fireEvent.compositionStart(input)
  fireEvent.change(input, { target: { value: 'zhong' } })
  rerender(<Search value='external' onFilter={latest} />)
  expect(input).toHaveValue('zhong')
  act(() => vi.advanceTimersByTime(500))
  expect(latest).not.toHaveBeenCalled()
  fireEvent.compositionEnd(input, { target: { value: '中' } })
  act(() => vi.advanceTimersByTime(500))
  expect(previous).not.toHaveBeenCalled()
  expect(latest).toHaveBeenCalledTimes(1)
  expect(latest.mock.calls[0][0]([{ id: 'group', value: 'A' }])).toEqual([
    { id: 'group', value: 'A' },
    { id: 'name', value: '中' },
  ])
})
