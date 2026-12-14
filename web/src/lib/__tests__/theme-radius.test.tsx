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
import { useEffect } from 'react'
import { afterEach, expect, it, vi } from 'vitest'

import { useThemeRadiusPx } from '../theme-radius'

function Preview(props: { preset: string }) {
  const radius = useThemeRadiusPx('--radius-md', props.preset)
  return <output>{radius}</output>
}

function Theme(props: { preset: string }) {
  // ThemeCustomizationProvider applies its DOM attributes in an effect.
  useEffect(() => {
    document.documentElement.dataset.testRadius = props.preset
  }, [props.preset])
  return <Preview preset={props.preset} />
}

afterEach(() => {
  delete document.documentElement.dataset.testRadius
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('measures after the theme provider has applied the new radius', () => {
  vi.useFakeTimers()
  const getStyle = window.getComputedStyle
  vi.spyOn(window, 'getComputedStyle').mockImplementation((node) => {
    const style = getStyle(node)
    if (
      node.parentElement === document.documentElement &&
      node.tagName === 'DIV'
    ) {
      style.borderTopLeftRadius =
        document.documentElement.dataset.testRadius ?? '0px'
    }
    return style
  })
  const { rerender } = render(<Theme preset='8px' />)
  act(() => vi.advanceTimersToNextFrame())
  expect(screen.getByRole('status')).toHaveTextContent('8')
  rerender(<Theme preset='12px' />)
  act(() => vi.advanceTimersToNextFrame())
  expect(screen.getByRole('status')).toHaveTextContent('12')
})
