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
import type { Table } from '@tanstack/react-table'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { memo } from 'react'
import { expect, it } from 'vitest'

import { Button } from '@/components/ui/button'

import { useDataTable } from '../use-data-table'

const rows = [{ name: 'B' }, { name: 'A' }]
const columns = [{ accessorKey: 'name' }]

const FirstRow = memo(function FirstRow(props: {
  table: Table<(typeof rows)[number]>
}) {
  const first = props.table.getRowModel().rows[0]
  return (
    <Button
      type='button'
      aria-pressed={first.getIsSelected()}
      onClick={() => first.toggleSelected()}
    >
      {first.original.name}
    </Button>
  )
})

function Fixture(props: { data: typeof rows }) {
  const { table } = useDataTable({ columns, data: props.data })
  return (
    <>
      <Button
        type='button'
        onClick={() => table.setSorting([{ id: 'name', desc: false }])}
      >
        Sort
      </Button>
      <FirstRow table={table} />
    </>
  )
}

it('refreshes a memoized row when selection, sorting or data changes', async () => {
  const user = userEvent.setup()
  const { rerender } = render(<Fixture data={rows} />)
  await user.click(screen.getByRole('button', { name: 'B' }))
  expect(screen.getByRole('button', { name: 'B', pressed: true })).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Sort' }))
  expect(
    screen.getByRole('button', { name: 'A', pressed: false })
  ).toBeVisible()
  rerender(<Fixture data={[{ name: 'C' }]} />)
  expect(screen.getByRole('button', { name: 'C' })).toBeVisible()
})
