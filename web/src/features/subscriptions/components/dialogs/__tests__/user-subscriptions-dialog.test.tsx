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
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'

import { api } from '@/lib/api'

import { UserSubscriptionsDialog } from '../user-subscriptions-dialog'

test('does not replace the current user’s subscriptions with a late response', async () => {
  let finishFirst!: () => void
  const first = new Promise<void>((resolve) => {
    finishFirst = resolve
  })
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/admin/plans') {
      return { data: { success: true, data: [] } }
    }
    const previousUser = url === '/api/subscription/admin/users/1/subscriptions'
    if (previousUser) await first
    return {
      data: {
        success: true,
        data: [
          {
            subscription: {
              id: 1,
              plan_id: previousUser ? 71 : 82,
              status: 'active',
            },
          },
        ],
      },
    }
  })
  const dialog = (id: number) => (
    <UserSubscriptionsDialog open user={{ id }} onOpenChange={vi.fn()} />
  )
  const view = render(dialog(1))
  view.rerender(dialog(2))
  await screen.findByText('#82')
  await act(async () => {
    finishFirst()
  })
  expect(screen.getByText('#82')).toBeVisible()
  expect(screen.queryByText('#71')).not.toBeInTheDocument()
})

test('keeps a subscription grant locked until the refreshed list arrives', async () => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  const onSuccess = vi.fn()
  let grant!: () => void
  const pendingGrant = new Promise<void>((resolve) => {
    grant = resolve
  })
  let refresh!: () => void
  const pendingRefresh = new Promise<void>((resolve) => {
    refresh = resolve
  })
  let granted = false
  vi.spyOn(api, 'get').mockImplementation(async (url) => {
    if (url === '/api/subscription/admin/plans') {
      return {
        data: { success: true, data: [{ plan: { id: 9, title: 'Monthly' } }] },
      }
    }
    if (granted) await pendingRefresh
    return {
      data: {
        success: true,
        data: granted
          ? [{ subscription: { id: 1, plan_id: 9, status: 'active' } }]
          : [],
      },
    }
  })
  const post = vi.spyOn(api, 'post').mockImplementation(async () => {
    await pendingGrant
    granted = true
    return { data: { success: true } }
  })
  render(
    <UserSubscriptionsDialog
      open
      user={{ id: 1 }}
      onOpenChange={onOpenChange}
      onSuccess={onSuccess}
    />
  )
  await user.click(await screen.findByRole('combobox'))
  await user.click(await screen.findByRole('option', { name: /Monthly/ }))
  const add = screen.getByRole('button', { name: 'Add subscription' })
  await user.click(add)
  expect(post).toHaveBeenCalledWith(
    '/api/subscription/admin/users/1/subscriptions',
    { plan_id: 9 }
  )
  await user.keyboard('{Escape}')
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(
    screen.queryByRole('button', { name: 'Close' })
  ).not.toBeInTheDocument()
  expect(add).toBeDisabled()
  await user.click(add)
  expect(post).toHaveBeenCalledTimes(1)

  await act(async () => grant())
  await user.keyboard('{Escape}')
  expect(onOpenChange).not.toHaveBeenCalled()
  expect(onSuccess).not.toHaveBeenCalled()
  await act(async () => refresh())
  expect(await screen.findByText('Monthly')).toBeVisible()
  expect(onSuccess).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Close' }))
  expect(onOpenChange).toHaveBeenCalledWith(false)
})

test('blocks duplicate deletion and unlocks the dialog after a failed request', async () => {
  const user = userEvent.setup()
  const onOpenChange = vi.fn()
  vi.spyOn(api, 'get').mockImplementation(async (url) => ({
    data: {
      success: true,
      data:
        url === '/api/subscription/admin/plans'
          ? []
          : [{ subscription: { id: 4, plan_id: 9, status: 'active' } }],
    },
  }))
  let fail!: () => void
  const pending = new Promise<void>((resolve) => {
    fail = resolve
  })
  const remove = vi.spyOn(api, 'delete').mockImplementation(async () => {
    await pending
    return { data: { success: false, message: 'Deletion failed' } }
  })
  render(
    <UserSubscriptionsDialog
      open
      user={{ id: 1 }}
      onOpenChange={onOpenChange}
    />
  )
  await user.click(await screen.findByRole('button', { name: 'Actions' }))
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
  const confirm = await screen.findByRole('button', { name: 'Continue' })
  await user.click(confirm)
  await user.keyboard('{Escape}')
  expect(confirm).toBeDisabled()
  await user.click(confirm)
  expect(remove).toHaveBeenCalledTimes(1)
  expect(onOpenChange).not.toHaveBeenCalled()
  await act(async () => fail())
  expect(screen.getByText('#9')).toBeVisible()
  await user.keyboard('{Escape}')
  expect(onOpenChange).toHaveBeenCalledWith(false)
})
