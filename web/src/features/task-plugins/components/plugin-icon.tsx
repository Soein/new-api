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
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { api } from '@/lib/api'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import {
  pluginIconUrl,
  resolvePluginIcon,
  textAvatarClass,
  type PluginIconInput,
} from '../lib/plugin-icon'

type PluginIconProps = {
  plugin: PluginIconInput
  size?: number
}

function GatewayPluginIcon(props: PluginIconProps) {
  const query = useQuery({
    queryKey: ['task-plugin', props.plugin.key, 'icon'],
    queryFn: async ({ signal }) => {
      // An img request cannot carry the dashboard Bearer token. Fetch through
      // the shared client, then keep SVG in the browser's inert image mode.
      const response = await api.get<Blob>(pluginIconUrl(props.plugin.key), {
        responseType: 'blob',
        signal,
        // React Query owns deduplication and cancellation for this key. The
        // HTTP client's shared promise can still belong to an aborted mount.
        disableDuplicate: true,
        skipErrorHandler: true,
        skipBusinessError: true,
      })
      return response.data.type.startsWith('image/') ? response.data : null
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
    meta: { errorToast: false },
  })
  if (query.data) {
    return <PluginImage {...props} src={query.data} />
  }
  return <PluginIcon {...props} plugin={{ ...props.plugin, hasIcon: false }} />
}

function PluginImage(props: PluginIconProps & { src: string | Blob }) {
  const size = props.size ?? 20
  const imageRef = useRef<HTMLImageElement>(null)
  const [failedSrc, setFailedSrc] = useState<string | Blob | null>(null)
  const src = props.src
  useEffect(() => {
    if (typeof src === 'string' || failedSrc === src || !imageRef.current) {
      return
    }
    const url = URL.createObjectURL(src)
    imageRef.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [src, failedSrc])

  if (failedSrc === src) {
    return (
      <PluginIcon
        plugin={{ ...props.plugin, hasIcon: false, iconSrc: undefined }}
        size={size}
      />
    )
  }

  // Keep SVG logos in the browser's inert image mode.
  return (
    <span
      aria-hidden='true'
      className='bg-muted/40 inline-flex shrink-0 items-center justify-center overflow-hidden rounded-md'
      style={{ width: size, height: size }}
    >
      <img
        ref={imageRef}
        src={typeof src === 'string' ? src : undefined}
        alt=''
        width={size}
        height={size}
        draggable={false}
        className='h-full w-full object-contain'
        onError={() => setFailedSrc(src)}
      />
    </span>
  )
}

export function PluginIcon(props: PluginIconProps) {
  const size = props.size ?? 20
  if (props.plugin.hasIcon && !props.plugin.iconSrc) {
    return <GatewayPluginIcon key={props.plugin.key} {...props} />
  }
  const descriptor = resolvePluginIcon(props.plugin)
  if (descriptor.kind === 'lobe') {
    return <>{getLobeIcon(descriptor.name, size)}</>
  }
  if (descriptor.kind === 'image') {
    return <PluginImage {...props} src={descriptor.src} />
  }
  return (
    <div
      aria-hidden='true'
      className={cn(
        'flex items-center justify-center rounded-md font-semibold select-none',
        textAvatarClass(descriptor.colorSeed)
      )}
      style={{
        width: size,
        height: size,
        fontSize: Math.max(8, Math.floor(size * 0.42)),
      }}
    >
      {descriptor.label}
    </div>
  )
}
