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
import { afterEach, expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { ChannelsProvider, useChannels } from '../channels-provider'
import { EditTagDialog } from '../dialogs/edit-tag-dialog'

const getAnimations = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'getAnimations'
)

function TagEditor() {
  const { open, setOpen, setCurrentTag } = useChannels()
  return (
    <>
      <button
        type='button'
        onClick={() => {
          setCurrentTag('team')
          setOpen('edit-tag')
        }}
      >
        Edit
      </button>
      <EditTagDialog
        open={open === 'edit-tag'}
        onOpenChange={() => setOpen(null)}
      />
    </>
  )
}

afterEach(() => {
  vi.restoreAllMocks()
  if (getAnimations) {
    Object.defineProperty(HTMLElement.prototype, 'getAnimations', getAnimations)
  } else Reflect.deleteProperty(HTMLElement.prototype, 'getAnimations')
  localStorage.removeItem('channels-id-sort')
})

test('loading tag models preserves a name draft until the dialog closes', async () => {
  const client = new QueryClient()
  Object.defineProperty(HTMLElement.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
  let resolveModels!: (value: string) => void
  const models = new Promise<string>((resolve) => {
    resolveModels = resolve
  })
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data: url === '/api/channel/tag/models' ? await models : [],
    },
  }))
  const user = userEvent.setup()
  const view = render(
    <QueryClientProvider client={client}>
      <ChannelsProvider>
        <TagEditor />
      </ChannelsProvider>
    </QueryClientProvider>
  )
  await user.click(screen.getByRole('button', { name: 'Edit' }))
  const name = await screen.findByDisplayValue('team')
  await user.type(name, '-draft')
  resolveModels('alpha,beta')
  expect(await screen.findByText('alpha ×')).toBeVisible()
  expect(name).toHaveValue('team-draft')
  await user.click(screen.getByText('alpha ×'))
  await user.click(screen.getByRole('button', { name: 'Cancel' }))
  await user.click(screen.getByRole('button', { name: 'Edit' }))
  expect(await screen.findByDisplayValue('team')).toBeVisible()
  expect(screen.getByText('alpha ×')).toBeVisible()
  view.unmount()
  client.clear()
})
