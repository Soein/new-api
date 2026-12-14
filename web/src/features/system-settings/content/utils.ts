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
import { useMemo, useState } from 'react'

import { useSettingsDraft } from '../hooks/use-settings-draft'

export function parseContentList<T extends { id: number }>(
  data: string
): T[] | null {
  if (data === '') return []
  try {
    const parsed: unknown = JSON.parse(data)
    if (
      !Array.isArray(parsed) ||
      parsed.some(
        (item) => !item || typeof item !== 'object' || Array.isArray(item)
      )
    ) {
      return null
    }
    return parsed.map((item, index) => ({
      ...item,
      id: item.id || index + 1,
    }))
  } catch {
    return null
  }
}

/** A malformed refresh must not replace the last editable list or discard its unsaved changes. */
export function useContentListDraft<T extends { id: number }>(data: string) {
  const parsed = useMemo(() => parseContentList<T>(data), [data])
  const [draftSource, setDraftSource] = useState(data)
  const source = parsed === null ? draftSource : data
  if (source !== draftSource) setDraftSource(source)
  const [items, setItems] = useSettingsDraft<T[]>(source, parsed ?? [])
  const [hasChanges, setHasChanges] = useSettingsDraft(source, false)
  const [selectedIds, setSelectedIds] = useSettingsDraft<number[]>(source, [])
  return {
    items,
    setItems,
    hasChanges,
    setHasChanges,
    selectedIds,
    setSelectedIds,
    invalid: parsed === null,
  }
}

export function formatJsonForEditor(value: string, fallback = '[]') {
  const target = value && value.trim() ? value : fallback
  try {
    const parsed = JSON.parse(target)
    return JSON.stringify(parsed, null, 2)
  } catch {
    return target
  }
}

export function normalizeJsonString(value: string, fallback = '[]') {
  const target = value && value.trim() ? value : fallback
  try {
    const parsed = JSON.parse(target)
    return JSON.stringify(parsed)
  } catch {
    return target.trim()
  }
}
