import { useEffect, useRef, useState, type JSX } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { carrierLabel } from '@shared/carrier'
import type { ShipmentPin } from '@shared/types'
import { ShipmentDetailModal } from './ShipmentDetailModal'

const STATUS_COLOR: Record<string, string> = {
  processing: '#3d4f6a',
  shipped: '#c9a227',
  delivered: '#2d5a3a',
  cancelled: '#8b2e2e',
  received: '#5a5a5a'
}

const ESRI_LIGHT = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}'
const ESRI_LIGHT_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
const ESRI_DARK = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
const ESRI_DARK_LABELS = 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'

function waitingLabel(pin: ShipmentPin): string {
  const carrier = pin.carrier ? carrierLabel(pin.carrier) : 'carrier'
  if (pin.lastCheckedAt && pin.status === 'processing') {
    return `${carrier} — no location yet (checked ${formatChecked(pin.lastCheckedAt)})`
  }
  if (pin.lastCheckedAt && pin.status !== 'processing') {
    return `${carrier} — locating shipment (checked ${formatChecked(pin.lastCheckedAt)})`
  }
  if (pin.status === 'processing') {
    return `${carrier} — awaiting first scan`
  }
  return `${carrier} — awaiting map location`
}

function formatChecked(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function hasValidCoords(pin: ShipmentPin): boolean {
  if (pin.lat == null || pin.lng == null) return false
  if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) return false
  if (Math.abs(pin.lat) > 90 || Math.abs(pin.lng) > 180) return false
  if (pin.lat === 0 && pin.lng === 0) return false
  return true
}

function createBaseTiles(darkMode: boolean): L.LayerGroup {
  const attribution = 'Tiles &copy; Esri'
  const base = L.tileLayer(darkMode ? ESRI_DARK : ESRI_LIGHT, { attribution, maxZoom: 16 })
  const labels = L.tileLayer(darkMode ? ESRI_DARK_LABELS : ESRI_LIGHT_LABELS, { maxZoom: 16 })
  return L.layerGroup([base, labels])
}

export function ShipmentMap({
  pins,
  darkMode = false
}: {
  pins: ShipmentPin[]
  darkMode?: boolean
}): JSX.Element {
  const root = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const tilesRef = useRef<L.LayerGroup | null>(null)
  const [detailPin, setDetailPin] = useState<ShipmentPin | null>(null)
  const [brief, setBrief] = useState<{ pin: ShipmentPin; x: number; y: number } | null>(null)

  useEffect(() => {
    if (!root.current || mapRef.current) return
    const map = L.map(root.current, {
      zoomControl: true,
      attributionControl: true,
      minZoom: 3,
      keyboard: false
    }).setView([39.8, -98.5], 4)

    layerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map

    map.on('click', () => setBrief(null))
    map.on('movestart', () => setBrief(null))
    map.on('zoomstart', () => setBrief(null))

    setTimeout(() => map.invalidateSize(), 0)
    setTimeout(() => map.invalidateSize(), 120)

    return () => {
      map.off('click')
      map.off('movestart')
      map.off('zoomstart')
      map.remove()
      mapRef.current = null
      layerRef.current = null
      tilesRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (tilesRef.current) {
      map.removeLayer(tilesRef.current)
      tilesRef.current = null
    }
    const tiles = createBaseTiles(darkMode)
    tiles.addTo(map)
    tilesRef.current = tiles
  }, [darkMode])

  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return

    layer.clearLayers()
    setBrief(null)

    const located = pins.filter(hasValidCoords)
    const bounds: L.LatLngExpression[] = []

    for (const pin of located) {
      const color = STATUS_COLOR[pin.status] || '#d4a017'
      const marker = L.circleMarker([pin.lat as number, pin.lng as number], {
        radius: 5,
        color,
        weight: 1.5,
        fillColor: color,
        fillOpacity: 0.9,
        bubblingMouseEvents: false
      })

      marker.on('click', (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event)
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur()
        }
        const point = map.latLngToContainerPoint(event.latlng)
        const size = map.getSize()
        const x = Math.min(Math.max(point.x, 110), size.x - 110)
        const y = Math.max(point.y, 8)
        setBrief({ pin, x, y })
      })

      marker.addTo(layer)
      bounds.push([pin.lat as number, pin.lng as number])
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 6)
    } else if (bounds.length > 1) {
      map.fitBounds(L.latLngBounds(bounds), { padding: [36, 36], maxZoom: 6 })
    } else {
      map.setView([39.8, -98.5], 4)
    }

    setTimeout(() => map.invalidateSize(), 50)
  }, [pins])

  const waiting = pins.filter((pin) => !hasValidCoords(pin))

  return (
    <div className="map-card">
      <div className="map-stage">
        <div ref={root} className="map-canvas" />
        {brief ? (
          <div
            className="map-info-box"
            style={{ left: brief.x, top: brief.y }}
            onClick={(event) => event.stopPropagation()}
          >
            <strong>{brief.pin.reference}</strong>
            <div>{brief.pin.supplier}</div>
            <div className="status">{brief.pin.status}</div>
            <div>{brief.pin.locationLabel || 'Location updating'}</div>
            {brief.pin.carrier ? <div>{carrierLabel(brief.pin.carrier)}</div> : null}
            {brief.pin.trackingNumber ? <div className="num">{brief.pin.trackingNumber}</div> : null}
            <button
              type="button"
              className="map-see-more"
              onClick={() => {
                setDetailPin(brief.pin)
                setBrief(null)
              }}
            >
              See more
            </button>
            <button type="button" className="map-info-close" onClick={() => setBrief(null)} aria-label="Close">
              ×
            </button>
          </div>
        ) : null}
      </div>
      {waiting.length ? (
        <div className="map-waiting">
          {waiting.map((pin) => (
            <span key={pin.id}>
              {pin.reference}: {waitingLabel(pin)}
              <button type="button" className="linkish" onClick={() => setDetailPin(pin)}>
                See more
              </button>
            </span>
          ))}
        </div>
      ) : null}
      {detailPin ? <ShipmentDetailModal pin={detailPin} onClose={() => setDetailPin(null)} /> : null}
    </div>
  )
}
