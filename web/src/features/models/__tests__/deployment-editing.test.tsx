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
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { CreateDeploymentDrawer } from '../components/dialogs/create-deployment-drawer'
import { ExtendDeploymentDialog } from '../components/dialogs/extend-deployment-dialog'
import { RenameDeploymentDialog } from '../components/dialogs/rename-deployment-dialog'

let client: QueryClient

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  vi.spyOn(api, 'get').mockResolvedValue({
    data: { success: true, data: { available: true } },
  })
})

afterEach(() => {
  client.clear()
})

test('creating a deployment estimates with the selected hardware and submits the edited port', async () => {
  vi.mocked(api.get).mockImplementation(async (url) => {
    if (url === '/api/deployments/hardware-types') {
      return {
        data: {
          success: true,
          data: { hardware_types: [{ id: 4, name: 'A100', max_gpus: 2 }] },
        },
      }
    }
    if (url === '/api/deployments/available-replicas') {
      return {
        data: {
          success: true,
          data: { replicas: [{ location_id: 7, location_name: 'Tokyo' }] },
        },
      }
    }
    return { data: { success: true, data: { available: true } } }
  })
  const post = vi
    .spyOn(api, 'post')
    .mockResolvedValue({ data: { success: true } })
  render(
    <QueryClientProvider client={client}>
      <CreateDeploymentDrawer open onOpenChange={vi.fn()} />
    </QueryClientProvider>
  )
  const user = userEvent.setup()
  fireEvent.change(screen.getByLabelText('Container name'), {
    target: { value: 'worker' },
  })
  await screen.findByText('Name is available')
  await user.click(screen.getByRole('combobox', { name: 'Hardware type' }))
  await user.click(await screen.findByRole('option', { name: 'A100' }))
  await user.click(await screen.findByPlaceholderText('Select locations'))
  await user.click(await screen.findByRole('option', { name: 'Tokyo' }))
  await user.keyboard('{Escape}')
  fireEvent.change(screen.getByLabelText('Duration (hours)'), {
    target: { value: '4' },
  })
  fireEvent.change(screen.getByLabelText('Port'), { target: { value: '8080' } })
  const resources = { hardware_id: 4, location_ids: [7], duration_hours: 4 }
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/deployments/price-estimation',
      expect.objectContaining(resources)
    )
  )
  await user.click(screen.getByRole('button', { name: 'Create' }))
  await waitFor(() =>
    expect(post).toHaveBeenCalledWith(
      '/api/deployments/',
      expect.objectContaining({
        ...resources,
        container_config: { replica_count: 1, traffic_port: 8080 },
      })
    )
  )
})

test('extension hours stay local to the open deployment and restart at one hour on reopen', async () => {
  const dialog = (id: string, open = true) => (
    <QueryClientProvider client={client}>
      <ExtendDeploymentDialog
        open={open}
        deploymentId={id}
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
  const view = render(dialog('first'))
  fireEvent.change(await screen.findByRole('spinbutton'), {
    target: { value: '6' },
  })
  view.rerender(dialog('first'))
  expect(screen.getByRole('spinbutton')).toHaveValue(6)
  view.rerender(dialog('second'))
  expect(await screen.findByRole('spinbutton')).toHaveValue(1)
  fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
  view.rerender(dialog('second', false))
  view.rerender(dialog('second'))
  expect(await screen.findByRole('spinbutton')).toHaveValue(1)
})

test('rename drafts reset when the deployment changes or the dialog reopens', async () => {
  const dialog = (id: string, open = true) => (
    <QueryClientProvider client={client}>
      <RenameDeploymentDialog
        open={open}
        deploymentId={id}
        currentName='worker'
        onOpenChange={vi.fn()}
      />
    </QueryClientProvider>
  )
  const view = render(dialog('first'))
  fireEvent.change(await screen.findByRole('textbox'), {
    target: { value: 'draft' },
  })
  view.rerender(dialog('first'))
  expect(screen.getByRole('textbox')).toHaveValue('draft')
  view.rerender(dialog('second'))
  expect(screen.getByRole('textbox')).toHaveValue('worker')
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'another' },
  })
  view.rerender(dialog('second', false))
  view.rerender(dialog('second'))
  expect(await screen.findByRole('textbox')).toHaveValue('worker')
})
