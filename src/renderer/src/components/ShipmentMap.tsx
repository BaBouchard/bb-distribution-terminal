import { useEffect, useRef, type JSX } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { ShipmentPin } from '@shared/types'

const STATUS_COLOR: Record<string, string> = {
  processing: '#6a8ea8',
  shipped: '#d4a017',
  delivered: '#6ea87a',
  cancelled: '#d4654f',
  received: '#8b93a0'
}

export function ShipmentMap({ pins }: { pins: ShipmentPin[] }): JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)

  useEffect(() => {
    if (!root.current || mapRef.current) return
    const map = L.map(root.current, {
      zoomControl: true,
      attributionControl: true,
      minZoom: 3
    }).setView([39.8, -98.5], 4)
    L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 18
    }).addTo(map)
    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    return () => {
      map.remove()
      mapRef.current = null
      layerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    const located = pins.filter((pin) => pin.lat != null && pin.lng != null)
    const bounds: L.LatLngExpression[] = []
    for (const pin of located) {
      const color = STATUS_COLOR[pin.status] || '#d4a017'
      const marker = L.circleMarker([pin.lat as number, pin.lng as number], {
        radius: 8,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: 0.85
      })
      marker.bindPopup(
        `<div class="map-popup">
          <strong>${escapeHtml(pin.reference)}</strong>
          <div>${escapeHtml(pin.supplier)}</div>
          <div class="status">${escapeHtml(pin.status)}</div>
          <div>${escapeHtml(pin.locationLabel || 'Location updating')}</div>
          ${pin.trackingNumber ? `<div class="num">${escapeHtml(pin.trackingNumber)}</div>` : ''}
        </div>`
      )
      marker.addTo(layer)
      bounds.push([pin.lat as number, pin.lng as number])
    }
    if (bounds.length === 1) {
      map.setView(bounds[0], 6)
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 6 })
    }
    setTimeout(() => map.invalidateSize(), 50)
  }, [pins])

  const waiting = pins.filter((pin) => pin.lat == null || pin.lng == null)

  return (
    <div className="map-card">
      <div ref={root} className="map-canvas" />
      {waiting.length ? (
        <div className="map-waiting">
          {waiting.map((pin) => (
            <span key={pin.id}>
              {pin.reference}: {pin.status === 'processing' ? 'awaiting ship scan' : 'awaiting location'}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
