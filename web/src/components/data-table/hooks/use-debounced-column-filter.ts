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
import type { ColumnFiltersState, OnChangeFn } from '@tanstack/react-table'
import * as React from 'react'

type UseDebouncedColumnFilterOptions = {
  columnFilters: ColumnFiltersState
  columnId: string
  onColumnFiltersChange: OnChangeFn<ColumnFiltersState>
  delay?: number
}

export function useDebouncedColumnFilter({
  columnFilters,
  columnId,
  onColumnFiltersChange,
  delay = 500,
}: UseDebouncedColumnFilterOptions) {
  const value =
    (columnFilters.find((filter) => filter.id === columnId)?.value as
      | string
      | undefined) ?? ''
  const [inputValue, setInputValue] = React.useState(value)
  const [isComposing, setIsComposing] = React.useState(false)
  const [source, setSource] = React.useState({ columnId, value })

  // Navigation supersedes a pending edit. Let an IME finish its composition
  // before applying the draft to the current filters.
  if (source.columnId !== columnId || source.value !== value) {
    setSource({ columnId, value })
    if (!isComposing || source.columnId !== columnId) setInputValue(value)
  }

  const commitFilter = React.useEffectEvent((id: string, next: string) => {
    onColumnFiltersChange((previous) => {
      const filters = previous.filter((filter) => filter.id !== id)
      return next ? [...filters, { id, value: next }] : filters
    })
  })

  React.useEffect(() => {
    if (isComposing || inputValue === value) return
    const timer = setTimeout(() => commitFilter(columnId, inputValue), delay)
    return () => clearTimeout(timer)
  }, [columnId, delay, inputValue, isComposing, value])

  const handleChange = React.useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      setInputValue(event.target.value)
    },
    []
  )

  const handleCompositionStart = React.useCallback(() => {
    setIsComposing(true)
  }, [])

  const handleCompositionEnd = React.useCallback(
    (event: React.CompositionEvent<HTMLInputElement>) => {
      setIsComposing(false)
      setInputValue(event.currentTarget.value)
    },
    []
  )

  const resetInput = React.useCallback(() => {
    setIsComposing(false)
    setInputValue('')
  }, [])

  return {
    value,
    inputValue,
    setInputValue,
    onChange: handleChange,
    onCompositionStart: handleCompositionStart,
    onCompositionEnd: handleCompositionEnd,
    resetInput,
  }
}
