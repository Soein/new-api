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
import { expect, test } from 'vitest'

import { HEADER_NAV_DEFAULT } from '../config'
import { HeaderNavigationSection } from '../header-navigation-section'
import { SidebarModulesSection } from '../sidebar-modules-section'

test('disabling one public page disables only its login requirement and preserves its selection', async () => {
  const user = userEvent.setup()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HeaderNavigationSection
        config={HEADER_NAV_DEFAULT}
        initialSerialized={JSON.stringify(HEADER_NAV_DEFAULT)}
      />
    </QueryClientProvider>
  )

  const catalog = screen.getByRole('switch', { name: 'Model Square' })
  const requirement = screen.getByRole('switch', {
    name: 'Require login to view models',
  })
  await user.click(requirement)
  await user.click(catalog)
  expect(requirement).toHaveAttribute('aria-disabled', 'true')
  expect(
    screen.getByRole('switch', { name: 'Require login to view rankings' })
  ).not.toHaveAttribute('aria-disabled', 'true')

  await user.click(catalog)
  expect(requirement).not.toHaveAttribute('aria-disabled', 'true')
  expect(requirement).toBeChecked()
})

test('sidebar switches follow their own section after a server refresh changes the section order', async () => {
  const user = userEvent.setup()
  const client = new QueryClient()
  const chat = { enabled: true, playground: true }
  const personal = { enabled: false, topup: true }
  const { rerender } = render(
    <SidebarModulesSection config={{ chat, personal }} initialSerialized='' />,
    {
      wrapper: ({ children }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    }
  )
  const wallet = screen.getByRole('switch', { name: 'Wallet' })
  expect(wallet).toHaveAttribute('aria-disabled', 'true')
  await user.click(screen.getByRole('switch', { name: 'Personal area' }))
  expect(wallet).not.toHaveAttribute('aria-disabled', 'true')
  rerender(
    <SidebarModulesSection config={{ personal, chat }} initialSerialized='' />
  )

  expect(wallet).toHaveAttribute('aria-disabled', 'true')
  expect(
    screen.getByRole('switch', { name: 'Playground' })
  ).not.toHaveAttribute('aria-disabled', 'true')
})
