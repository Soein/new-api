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

/**
 * Return the time in milliseconds for expiry displays. Wake up at the next
 * deadline, or when an optional rounded-up countdown changes its displayed unit.
 */
export function useExpirationClock(
  deadlinesMs: readonly number[],
  countdownUnitMs?: number
): number {
  const [now, setNow] = useState(() => Date.now())
  let next = Infinity
  for (const deadline of deadlinesMs) {
    if (!Number.isFinite(deadline) || deadline <= now) continue
    const remaining = deadline - now
    const delay = countdownUnitMs
      ? remaining % countdownUnitMs || countdownUnitMs
      : remaining
    next = Math.min(next, now + delay)
  }

  useEffect(() => {
    if (!Number.isFinite(next)) return
    // Delays beyond the signed 32-bit browser limit need an intermediate check.
    const delay = Math.min(next - Date.now(), 2_147_483_647)
    const timer = window.setTimeout(() => setNow(Date.now()), delay)
    return () => window.clearTimeout(timer)
  }, [next, now])
  return now
}
