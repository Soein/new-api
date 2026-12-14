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
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { AnnouncementsSection } from '../announcements-section'
import { FAQSection } from '../faq-section'
import { UptimeKumaSection } from '../uptime-kuma-section'

let client: QueryClient
beforeEach(() => {
  client = new QueryClient()
  vi.spyOn(api, 'put').mockResolvedValue({ data: { success: true } })
})
afterEach(() => {
  cleanup()
  client.clear()
})

test.each([
  {
    Section: FAQSection,
    key: 'console_setting.faq',
    item: { question: 'Keep', answer: 'Yes' },
  },
  {
    Section: AnnouncementsSection,
    key: 'console_setting.announcements',
    item: {
      content: 'Keep',
      publishDate: '2026-10-01T10:00:00Z',
      type: 'default',
    },
  },
  {
    Section: UptimeKumaSection,
    key: 'console_setting.uptime_kuma_groups',
    item: { categoryName: 'Keep', url: 'https://example.com', slug: 'status' },
  },
])(
  '$key blocks overwriting invalid settings and retains edits until the saved list recovers',
  async ({ Section, key, item }) => {
    const first = { ...item, id: 1 }
    const second = { ...item, id: 2 }
    const saved = JSON.stringify([first, second])
    const section = (data: string) => (
      <QueryClientProvider client={client}>
        <Section enabled data={data} />
      </QueryClientProvider>
    )
    const user = userEvent.setup()
    const view = render(section(saved))
    await user.click(screen.getAllByRole('checkbox')[1])
    await user.click(screen.getByRole('button', { name: 'Delete (1)' }))
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Delete',
      })
    )
    const save = () => screen.getByRole('button', { name: 'Save Settings' })
    expect(save()).toBeEnabled()

    for (const invalid of ['[', '{}', 'null']) {
      view.rerender(section(invalid))
      expect(screen.getByRole('alert')).toHaveTextContent('Invalid JSON format')
      expect(screen.getByRole('cell', { name: 'Keep' })).toBeVisible()
      expect(save()).toBeDisabled()
      await user.click(save())
      expect(api.put).not.toHaveBeenCalled()
    }
    view.rerender(section(saved))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await user.click(save())
    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/option/', {
        key,
        value: JSON.stringify([second]),
      })
    )
  }
)

test.each(['', '[]'])(
  'a valid empty list %j clears an initial configuration error and allows adding an entry',
  async (empty) => {
    const section = (data: string) => (
      <QueryClientProvider client={client}>
        <FAQSection enabled data={data} />
      </QueryClientProvider>
    )
    const view = render(section('not JSON'))
    expect(screen.getByRole('alert')).toBeVisible()
    view.rerender(section(empty))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Add FAQ' }))
    await user.type(screen.getByRole('textbox', { name: 'Question' }), 'How?')
    await user.type(
      screen.getByRole('textbox', { name: 'Answer' }),
      'Like this'
    )
    await user.click(screen.getByRole('button', { name: 'Add' }))
    expect(await screen.findByRole('cell', { name: 'How?' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeEnabled()
  }
)
