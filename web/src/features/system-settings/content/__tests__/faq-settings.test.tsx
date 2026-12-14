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
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { FAQSection } from '../faq-section'

const initial = '[{"question":"When?","answer":"Today"}]'

function renderFAQ() {
  const client = new QueryClient()
  return render(<FAQSection enabled data={initial} />, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  })
}

test('an availability refresh preserves unsaved FAQ entries and generated IDs', async () => {
  const user = userEvent.setup()
  const save = vi
    .spyOn(api, 'put')
    .mockResolvedValue({ data: { success: true } })
  const { rerender } = renderFAQ()
  await user.click(screen.getByRole('button', { name: 'Add FAQ' }))
  await user.type(screen.getByRole('textbox', { name: 'Question' }), 'Where?')
  await user.type(screen.getByRole('textbox', { name: 'Answer' }), 'Here')
  await user.click(screen.getByRole('button', { name: 'Add' }))
  await screen.findByRole('cell', { name: 'Where?' })

  rerender(<FAQSection enabled={false} data={initial} />)
  expect(screen.getByRole('switch')).not.toBeChecked()
  await user.click(screen.getByRole('button', { name: 'Save Settings' }))
  await waitFor(() =>
    expect(save).toHaveBeenCalledWith('/api/option/', {
      key: 'console_setting.faq',
      value: expect.any(String),
    })
  )
  const payload = save.mock.calls[0][1] as { value: string }
  expect(JSON.parse(payload.value)).toEqual([
    { id: 1, question: 'When?', answer: 'Today' },
    { id: 2, question: 'Where?', answer: 'Here' },
  ])
})

test('replacing the FAQ list clears the old selection even when IDs are reused', async () => {
  const user = userEvent.setup()
  const { rerender } = renderFAQ()
  await user.click(screen.getAllByRole('checkbox')[0])
  expect(screen.getByRole('button', { name: 'Delete (1)' })).toBeEnabled()

  rerender(
    <FAQSection enabled data='[{"question":"Who?","answer":"Anyone"}]' />
  )
  expect(screen.getByRole('cell', { name: 'Who?' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Delete (0)' })).toBeDisabled()
})
