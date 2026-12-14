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
import { useEffect, useState } from 'react'

/** Keep the skeleton visible for at least minimumTime ms from each loading start. */
export function useMinimumLoadingTime(
  loading: boolean,
  minimumTime = 1000
): boolean {
  const [cycle, setCycle] = useState({ loading, id: loading ? 1 : 0 })
  const [finished, setFinished] = useState(0)
  if (cycle.loading !== loading) {
    setCycle({ loading, id: loading ? cycle.id + 1 : cycle.id })
  }

  // The minimum interval spans both the request and any remaining wait.
  // A new request replaces the old timer, even if the skeleton never hid.
  useEffect(() => {
    if (cycle.id === 0 || minimumTime <= 0) return
    const timer = setTimeout(() => setFinished(cycle.id), minimumTime)
    return () => clearTimeout(timer)
  }, [cycle.id, minimumTime])

  return loading || (minimumTime > 0 && finished !== cycle.id)
}
