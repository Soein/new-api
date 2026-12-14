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
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { FlowCharts } from '../components/flow/flow-charts'
import { Dashboard } from '../index'

vi.mock('@visactor/react-vchart', () => ({
  VChart: ({ spec }: { spec: { type: string } }) => (
    <output>{spec.type}</output>
  ),
}))
vi.mock('@visactor/vchart', () => ({
  ThemeManager: { setCurrentTheme: vi.fn() },
}))

let client: QueryClient
beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(() => {
  cleanup()
  client.clear()
  localStorage.clear()
})

test('saving a new model chart default leaves the temporary quota chart selection intact', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ data: { success: true, data: [] } })
  const root = createRootRoute()
  const authenticated = createRoute({
    getParentRoute: () => root,
    id: '_authenticated',
  })
  const dashboard = createRoute({
    getParentRoute: () => authenticated,
    path: 'dashboard/$section',
    component: Dashboard,
  })
  const router = createRouter({
    routeTree: root.addChildren([authenticated.addChildren([dashboard])]),
    history: createMemoryHistory({ initialEntries: ['/dashboard/models'] }),
  })
  await router.load()
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Area Chart' }))
  await user.click(
    await screen.findByRole('button', { name: 'Call Count Ranking' })
  )
  expect(await screen.findByText('bar')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Preferences' }))
  await user.click(
    screen.getByRole('combobox', { name: 'Default model call chart' })
  )
  await user.click(
    await screen.findByRole('option', { name: 'Call Count Distribution' })
  )
  await user.click(screen.getByRole('button', { name: 'Save Preferences' }))
  expect(await screen.findByText('pie')).toBeInTheDocument()
  expect(screen.getByText('area')).toBeInTheDocument()
  expect(screen.queryByText('bar')).not.toBeInTheDocument()
})

test('hiding a flow column clears only its filters and showing it again does not restore them', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({
    data: {
      success: true,
      data: [
        {
          token_id: 1,
          token_name: 'primary',
          use_group: 'team',
          model_name: 'example-model',
          quota: 10,
          count: 1,
          token_used: 2,
        },
      ],
    },
  })
  render(
    <QueryClientProvider client={client}>
      <FlowCharts />
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Filter by node' }))
  await user.click(await screen.findByRole('option', { name: /example-model/ }))
  await user.click(screen.getByRole('option', { name: /team/ }))
  await user.keyboard('{Escape}')
  expect(screen.getByText('Model: example-model')).toBeInTheDocument()
  const model = screen.getByRole('button', { name: 'Model' })
  await user.click(model)
  expect(model).toHaveAttribute('aria-pressed', 'false')
  expect(screen.queryByText('Model: example-model')).not.toBeInTheDocument()
  expect(screen.getByText('Group: team')).toBeInTheDocument()
  await user.click(model)
  expect(model).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByText('Model: example-model')).not.toBeInTheDocument()
})
