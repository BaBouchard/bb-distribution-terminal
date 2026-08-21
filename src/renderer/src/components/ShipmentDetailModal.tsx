import { useEffect, useState, type JSX } from 'react'
import { carrierLabel } from '@shared/carrier'
import type { OrderTrackingDetail, ShipmentPin } from '@shared/types'
import { Modal } from './Modal'

function when(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

function badge(status: string): string {
  if (status === 'delivered' || status === 'received') return 'ok'
  if (status === 'shipped') return 'warn'
  if (status === 'cancelled') return 'danger'
  return 'info'
}

export function ShipmentDetailModal({
  pin,
  onClose
}: {
  pin: ShipmentPin
  onClose: () => void
}): JSX.Element {
  const [detail, setDetail] = useState<OrderTrackingDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void window.api.getOrderTrackingDetail(pin.id).then((result) => {
      if (cancelled) return
      if (!result.ok || !result.data) {
        setError(result.error || 'Could not load tracking details')
        setDetail(null)
      } else {
        setDetail(result.data)
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [pin.id])

  const tracking = detail?.tracking

  return (
    <Modal title={`Shipment ${pin.reference}`} wide onClose={onClose}>
      <div className="form-grid">
        <label>
          Supplier
          <div>{detail?.supplier || pin.supplier}</div>
        </label>
        <label>
          Vendor order #
          <div>{detail?.vendorOrderNumber || '—'}</div>
        </label>
        <label>
          Status
          <div>
            <span className={`badge ${badge(detail?.status || pin.status)}`}>{detail?.status || pin.status}</span>
          </div>
        </label>
        <label>
          Ordered
          <div>{when(detail?.orderedAt)}</div>
        </label>
        <label>
          Tracking #
          <div className="num">{tracking?.trackingNumber || pin.trackingNumber || '—'}</div>
        </label>
        <label>
          Carrier
          <div>{carrierLabel(tracking?.carrier || pin.carrier) || '—'}</div>
        </label>
        <label>
          Current location
          <div>{tracking?.locationLabel || pin.locationLabel || detail?.lastLocation || 'Not scanned yet'}</div>
        </label>
        <label>
          Last checked
          <div>{when(detail?.lastCheckedAt || pin.lastCheckedAt)}</div>
        </label>
        {tracking?.serviceType ? (
          <label>
            Service
            <div>{tracking.serviceType}</div>
          </label>
        ) : null}
        {tracking?.estimatedDelivery ? (
          <label>
            Est. delivery
            <div>{tracking.estimatedDelivery}</div>
          </label>
        ) : null}
        {tracking?.daysInTransit != null ? (
          <label>
            Days in transit
            <div>{tracking.daysInTransit}</div>
          </label>
        ) : null}
        {tracking?.shipperLocation ? (
          <label>
            Origin
            <div>{tracking.shipperLocation}</div>
          </label>
        ) : null}
        {tracking?.recipientLocation ? (
          <label>
            Destination
            <div>{tracking.recipientLocation}</div>
          </label>
        ) : null}
        {detail?.eta ? (
          <label>
            ETA
            <div>{when(detail.eta)}</div>
          </label>
        ) : null}
        {detail?.confirmationUrl ? (
          <label className="full">
            Confirmation page
            <div>{detail.confirmationUrl}</div>
          </label>
        ) : null}
      </div>

      {loading ? <p className="hint tracking-detail-note">Loading live tracking history…</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {!loading && tracking?.message && !tracking.events.length ? (
        <p className="hint tracking-detail-note">{tracking.message}</p>
      ) : null}

      {tracking?.milestones.length ? (
        <div className="tracking-milestones">
          <h4>Progress</h4>
          <div className="milestone-row">
            {tracking.milestones.map((entry) => (
              <div key={`${entry.stage}-${entry.time || 'pending'}`} className="milestone-chip">
                <span>{entry.stage.replace(/([A-Z])/g, ' $1').trim()}</span>
                <small>{entry.time ? when(entry.time) : 'Pending'}</small>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {tracking?.providers.length ? (
        <div className="tracking-providers">
          <h4>Carriers</h4>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Service</th>
                  <th>Last sync</th>
                </tr>
              </thead>
              <tbody>
                {tracking.providers.map((provider) => (
                  <tr key={`${provider.name}-${provider.serviceType}`}>
                    <td>{provider.name || '—'}</td>
                    <td>{provider.serviceType || '—'}</td>
                    <td>{provider.lastSync ? when(provider.lastSync) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tracking?.events.length ? (
        <div className="tracking-history">
          <h4>Shipment history</h4>
          <div className="tracking-timeline">
            {tracking.events.map((event, index) => (
              <div key={`${event.time}-${event.description}-${index}`} className="tracking-event">
                <div className="tracking-event-time">{event.time || '—'}</div>
                <div className="tracking-event-body">
                  <strong>{event.description}</strong>
                  {event.location ? <div>{event.location}</div> : null}
                  {event.provider ? <div className="hint">{event.provider}</div> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="modal-actions">
        {tracking?.trackingUrl ? (
          <button
            className="btn ghost"
            onClick={() => void window.api.openOrderUrl(tracking.trackingUrl)}
          >
            Open on 17TRACK
          </button>
        ) : null}
        {detail?.confirmationUrl ? (
          <button className="btn ghost" onClick={() => void window.api.openOrderUrl(detail.confirmationUrl)}>
            Open confirmation
          </button>
        ) : null}
        <button className="btn primary" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  )
}
