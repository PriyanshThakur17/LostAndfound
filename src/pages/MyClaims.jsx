import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import { getMyClaims } from '../services/api';
import { CATEGORY_ICONS } from '../data/sampleItems';

/**
 * MyClaims — Personal Claims Tracking Page (Member 2).
 * Route: /my-claims (Protected)
 */
const MyClaims = () => {
  const [claims, setClaims] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadClaims = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getMyClaims();
      setClaims(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err.message || 'Unable to load your submitted claims.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function initClaims() {
      try {
        const data = await getMyClaims();
        if (active) {
          setClaims(Array.isArray(data) ? data : []);
          setError('');
        }
      } catch (err) {
        if (active) {
          setError(err.message || 'Unable to load your submitted claims.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    initClaims();
    return () => {
      active = false;
    };
  }, []);

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Unknown';
    try {
      return new Date(dateStr).toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return String(dateStr);
    }
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1 className="page__title">My Submitted Claims</h1>
        <p className="page__subtitle">
          Track the review status of your ownership claims and found-item reports.
        </p>
      </header>

      {loading && (
        <div className="status-container status-container--loading" role="status" aria-live="polite">
          <div className="loading-spinner" aria-label="Loading your claims…" />
          <p className="status-container__text">Loading your claims…</p>
        </div>
      )}

      {!loading && error && (
        <div className="status-container status-container--error" role="alert">
          <span className="status-container__icon">⚠️</span>
          <h2 className="status-container__title">Unable to Load Claims</h2>
          <p className="status-container__text">{error}</p>
          <button type="button" className="btn btn--primary" onClick={loadClaims}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && claims.length === 0 && (
        <div className="empty-state">
          <span className="empty-state__icon">📋</span>
          <h2 className="empty-state__title">No claims submitted yet</h2>
          <p className="empty-state__text">
            Browse lost or found items on campus to verify ownership or report a match.
          </p>
          <Link to="/items" className="btn btn--primary empty-state__btn">
            Browse Items
          </Link>
        </div>
      )}

      {!loading && !error && claims.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', maxWidth: '900px', margin: '0 auto' }}>
          {claims.map((claim) => {
            const item = claim.item;
            const icon = CATEGORY_ICONS[item?.category] || '📦';
            return (
              <article
                key={claim.id}
                style={{
                  background: '#FFFFFF',
                  border: '1px solid var(--color-border)',
                  borderRadius: '12px',
                  padding: '1.25rem',
                  boxShadow: 'var(--shadow-sm)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '1rem',
                }}
              >
                <div style={{ flex: '1 1 280px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginBottom: '0.4rem' }}>
                    <h2 style={{ fontSize: '1.1rem', fontWeight: 700, margin: 0, color: 'var(--color-primary)' }}>
                      {icon} {item?.title || 'Reported Item'}
                    </h2>
                    <StatusBadge status={claim.status} size="sm" />
                    {item?.status && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-muted)' }}>
                        Item: {item.status}
                      </span>
                    )}
                  </div>
                  <p style={{ fontSize: '0.85rem', color: 'var(--color-muted)', margin: '0 0 0.4rem' }}>
                    {item?.category ? `${item.category} • ` : ''}
                    {item?.location ? `${item.location} • ` : ''}
                    Submitted {formatDate(claim.createdAt)}
                  </p>
                  {claim.reviewNotes && (
                    <p style={{ fontSize: '0.85rem', color: 'var(--color-text)', margin: 0 }}>
                      <strong>Reviewer Notes:</strong> {claim.reviewNotes}
                    </p>
                  )}
                </div>

                {item?.id && (
                  <Link to={`/item/${item.id}`} className="btn btn--outline">
                    View Item →
                  </Link>
                )}
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
};

export default MyClaims;
