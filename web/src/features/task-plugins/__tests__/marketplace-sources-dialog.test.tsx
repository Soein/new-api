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

import { MarketplaceSourcesDialog } from '../components/marketplace-sources-dialog'

test('source edits survive row removal and are discarded when reopening the dialog', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: [
        { name: 'First', index_url: 'https://one.example/index.json' },
        { name: 'Second', index_url: 'https://two.example/index.json' },
      ],
    },
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const dialog = (open: boolean) => (
    <QueryClientProvider client={client}>
      <MarketplaceSourcesDialog open={open} onOpenChange={vi.fn()} />
    </QueryClientProvider>
  )
  const view = render(dialog(true))
  const user = userEvent.setup()
  const second = await screen.findByDisplayValue('Second')
  await user.type(second, ' edited')
  await user.click(screen.getByRole('button', { name: 'Remove source First' }))
  expect(screen.getByLabelText('Source name')).toHaveValue('Second edited')
  await user.click(screen.getByRole('button', { name: 'Add source' }))
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  view.rerender(dialog(false))
  view.rerender(dialog(true))
  expect(await screen.findByDisplayValue('First')).toBeInTheDocument()
  expect(screen.getByDisplayValue('Second')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  view.unmount()
  client.clear()
})
