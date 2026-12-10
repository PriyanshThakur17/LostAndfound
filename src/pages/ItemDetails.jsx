import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import StatusBadge from '../components/StatusBadge';
import VerificationForm from '../components/VerificationForm';
import { CATEGORY_ICONS } from '../data/sampleItems';
import {
  getItemById,
  getItemClaims,
  updateClaimStatus,
  updateItem,
  deleteItem,
  getItemMatchesApi,
  runAiMatchApi,
} from '../services/api';
import { useAuth } from '../context/useAuth';
 
/**
 * =============================================================================
 * ItemDetails — Item Details & Ownership Claim Verification Page
 * =============================================================================
 */
const ItemDetails = () => {
  const { id } = useParams();
  const navigate = useNavigate();

  const [item, setItem] = useState(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [submittedClaim, setSubmittedClaim] = useState(null);
  const [itemClaims, setItemClaims] = useState([]);
  const [isReviewing, setIsReviewing] = useState(false);
  const [reviewMessage, setReviewMessage] = useState('');
  const [reviewNotesMap, setReviewNotesMap] = useState({});
  const [ownerActionLoading, setOwnerActionLoading] = useState(false);
  const [ownerActionError, setOwnerActionError] = useState('');
  const [aiMatches, setAiMatches] = useState([]);
  const [aiMatchesLoading, setAiMatchesLoading] = useState(false);
  const [aiMatchesError, setAiMatchesError] = useState('');
  const [runningAiMatch, setRunningAiMatch] = useState(false);
  const { isAuthenticated, profile, isAdmin } = useAuth();

  const isOwner = Boolean(profile?.id && item?.createdById === profile.id);
  const canManageItem = Boolean(isOwner || isAdmin);

  // Load item from backend API
  useEffect(() => {
    let isMounted = true;

    async function loadItemData() {
      setLoading(true);
      try {
        const loadedItem = await getItemById(id);
        if (isMounted && loadedItem) {
          setItem(loadedItem);
          setNotFound(false);
          setLoading(false);
          return;
        }
        if (isMounted) {
          setNotFound(true);
          setLoading(false);
        }
      } catch {
        if (isMounted) {
          setNotFound(true);
          setLoading(false);
        }
      }
    }

    loadItemData();
    return () => {
      isMounted = false;
    };
  }, [id]);

  // Fetch claims & AI matches for this item only when user is item owner or admin
  useEffect(() => {
    if (!item || !isAuthenticated || !canManageItem) return;

    const itemId = item.id || item._id;
    getItemClaims(itemId)
      .then((claimsList) => {
        if (Array.isArray(claimsList)) {
          setItemClaims(claimsList);
        }
      })
      .catch(() => {
        // User is not authorized to view all claims for this item
      });

    let active = true;
    async function loadMatches() {
      await Promise.resolve();
      if (!active) return;
      setAiMatchesLoading(true);
      setAiMatchesError('');
      try {
        const matchList = await getItemMatchesApi(itemId);
        if (active && Array.isArray(matchList)) {
          setAiMatches(matchList);
        }
      } catch (err) {
        if (active) setAiMatchesError(err.message || 'Unable to load AI matches.');
      } finally {
        if (active) setAiMatchesLoading(false);
      }
    }
    loadMatches();

    return () => {
      active = false;
    };
  }, [item, isAuthenticated, canManageItem]);

  const formatDate = (dateString) => {
    if (!dateString) return 'Unknown date';
    const options = { day: '2-digit', month: 'short', year: 'numeric' };
    return new Date(dateString).toLocaleDateString('en-GB', options);
  };

  const handleActionClick = () => {
    setShowForm(true);
    setTimeout(() => {
      document.getElementById('verification-section')?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 100);
  };

  // Called when VerificationForm submits to POST /api/claims
  const handleVerificationSuccess = (claim) => {
    setShowForm(false);
    setSubmittedClaim(claim);

    // Prompt rule: "Do not mark an item Claimed merely because a claim was submitted.
    // A claim should be Pending until reviewed. Change the item status to Claimed only after an authorized approval."
    // Status remains consistent:
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCancel = () => {
    setShowForm(false);
  };

  // Handle authorized approval or rejection of a pending claim
  const handleReviewClaim = async (claimId, newStatus) => {
    setIsReviewing(true);
    setReviewMessage('');

    try {
      const customNote = (reviewNotesMap[claimId] || '').trim();
      const res = await updateClaimStatus(claimId, {
        status: newStatus,
        reviewNotes:
          customNote || `Reviewed and ${newStatus.toLowerCase()} via Item Details panel.`,
      });

      if (res?.success) {
        setReviewMessage(`Claim has been ${newStatus.toLowerCase()} successfully.`);

        // If approved, update item status to 'Claimed'
        if (newStatus === 'Approved') {
          setItem((prev) => ({ ...prev, status: 'Claimed' }));
        }

        // Refresh claims list
        const itemId = item.id || item._id;
        const updatedClaims = await getItemClaims(itemId).catch(() => null);
        if (Array.isArray(updatedClaims)) {
          setItemClaims(updatedClaims);
        }
      }
    } catch (err) {
      console.error('Error reviewing claim:', err);
      setReviewMessage(`Failed to update claim: ${err.message}`);
    } finally {
      setIsReviewing(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!item) return;
    setOwnerActionLoading(true);
    setOwnerActionError('');
    try {
      const nextStatus = item.status === 'Archived' ? 'Open' : 'Archived';
      const updated = await updateItem(item.id || item._id, { status: nextStatus });
      if (updated) setItem(updated);
    } catch (err) {
      setOwnerActionError(err.message || 'Failed to update item status.');
    } finally {
      setOwnerActionLoading(false);
    }
  };

  const handleDeleteItem = async () => {
    if (!item) return;
    if (!window.confirm(`Delete "${item.title}" permanently? This cannot be undone.`)) {
      return;
    }
    setOwnerActionLoading(true);
    setOwnerActionError('');
    try {
      await deleteItem(item.id || item._id);
      navigate('/items');
    } catch (err) {
      setOwnerActionError(err.message || 'Failed to delete item.');
      setOwnerActionLoading(false);
    }
  };

  const handleRunAiMatch = async () => {
    if (!item) return;
    setRunningAiMatch(true);
    setAiMatchesError('');
    try {
      const itemId = item.id || item._id;
      await runAiMatchApi(itemId);
      const updatedMatches = await getItemMatchesApi(itemId);
      if (Array.isArray(updatedMatches)) {
        setAiMatches(updatedMatches);
      }
    } catch (err) {
      setAiMatchesError(err.message || 'Failed to run AI matching.');
    } finally {
      setRunningAiMatch(false);
    }
  };

  // ---------------- Loading State ----------------
  if (loading) {
    return (
      <main className="page">
        <div className="loading-card">
          <div className="loading-spinner" aria-label="Loading item details…"></div>
          <p>Loading item details…</p>
        </div>
      </main>
    );
  }

  // ---------------- Not Found State ----------------
  if (notFound || !item) {
    return (
      <main className="page">
        <div className="not-found-card">
          <div className="not-found-icon">🔍</div>
          <h2 className="not-found-title">Item Not Found</h2>
          <p className="not-found-message">
            The item you are looking for does not exist or may have been removed from the registry.
          </p>
          <div className="not-found-actions">
            <Link to="/lost-items" className="btn btn--outline">
              Browse Lost Items
            </Link>
            <Link to="/found-items" className="btn btn--primary">
              Browse Found Items
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const {
    type,
    title,
    category,
    brand,
    model,
    color,
    distinguishingFeatures,
    description,
    location,
    date,
    status,
    createdBy,
    createdAt,
  } = item;
  const displayImage = item.imageUrl || item.image || '';

  const actionLabel = type === 'lost' ? '📦 I Found This Item' : '🔐 This Is My Item';
  const actionDesc =
    type === 'lost'
      ? 'Found this item? Help the owner get it back by submitting details.'
      : 'Lost this item? Verify your ownership details to initiate a claim.';

  const categoryIcon = CATEGORY_ICONS[category] || '📦';
  const typeBadgeClass = type === 'lost' ? 'type-badge type-badge--lost' : 'type-badge type-badge--found';
  const typeLabel = type === 'lost' ? 'LOST' : 'FOUND';

  return (
    <main className="page">
      {/* Back Navigation */}
      <div className="back-nav">
        <button className="back-btn" onClick={() => navigate(-1)} aria-label="Go back">
          ← Back to Items
        </button>
      </div>

      {/* Submitted Claim Alert (Pending Review) */}
      {submittedClaim && (
        <div className="success-card" style={{ maxWidth: '800px', margin: '0 auto 1.5rem', textAlign: 'left', alignItems: 'flex-start' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '1.75rem' }}>⏳</span>
            <h2 className="success-title" style={{ margin: 0, fontSize: '1.25rem', color: '#1E40AF' }}>
              Verification Submitted (Pending Review)
            </h2>
          </div>
          <p className="success-message" style={{ margin: '0.25rem 0 0.75rem', textAlign: 'left' }}>
            Your details for <strong>{title}</strong> have been recorded under Claim ID #{String(submittedClaim._id || submittedClaim.id).slice(-6)}.
          </p>
          <div className="success-status" style={{ margin: '0.25rem 0' }}>
            Claim Status: <StatusBadge status="Pending" size="sm" />
            <span style={{ marginLeft: '1rem', color: 'var(--color-muted)' }}>
              Item Status: <StatusBadge status={status} size="sm" />
            </span>
          </div>
          <p className="success-note" style={{ margin: '0.5rem 0 0', maxWidth: 'none', fontSize: '0.85rem' }}>
            ℹ️ As per registry policy, items remain in their current status until the owner or an administrator reviews and approves the claim.
          </p>
        </div>
      )}

      {/* Main Details Card */}
      <div className="item-details-card">
        {/* Left: Image Panel */}
        <div className="item-image-panel">
          {displayImage ? (
            <img src={displayImage} alt={`Photo of ${title}`} className="item-image" />
          ) : (
            <div className="item-image-placeholder" aria-label="No image available">
              <span className="placeholder-icon">{categoryIcon}</span>
              <span className="placeholder-text">No Image Available</span>
            </div>
          )}

          <div className="image-panel-footer">
            <span className={typeBadgeClass}>{typeLabel}</span>
            <StatusBadge status={status} size="sm" />
          </div>
        </div>

        {/* Right: Info Panel */}
        <div className="item-info-panel">
          <div className="item-header">
            <h1 className="item-title">
              {categoryIcon} {title}
            </h1>
          </div>

          <div className="item-meta">
            <div className="meta-row">
              <span className="meta-icon">🏷️</span>
              <span className="meta-label">Category:</span>
              <span className="meta-value">{category}</span>
            </div>
            <div className="meta-row">
              <span className="meta-icon">📍</span>
              <span className="meta-label">Location:</span>
              <span className="meta-value">{location}</span>
            </div>
            <div className="meta-row">
              <span className="meta-icon">📅</span>
              <span className="meta-label">Date:</span>
              <span className="meta-value">{formatDate(date)}</span>
            </div>
            {brand && (
              <div className="meta-row">
                <span className="meta-icon">🏭</span>
                <span className="meta-label">Brand:</span>
                <span className="meta-value">{brand}{model ? ` · ${model}` : ''}</span>
              </div>
            )}
            {color && (
              <div className="meta-row">
                <span className="meta-icon">🎨</span>
                <span className="meta-label">Color:</span>
                <span className="meta-value">{color}</span>
              </div>
            )}
            {distinguishingFeatures && (
              <div className="meta-row">
                <span className="meta-icon">✨</span>
                <span className="meta-label">Distinguishing Features:</span>
                <span className="meta-value">{distinguishingFeatures}</span>
              </div>
            )}
            {createdBy && (
              <div className="meta-row">
                <span className="meta-icon">👤</span>
                <span className="meta-label">Reported by:</span>
                <span className="meta-value">{typeof createdBy === 'object' ? (createdBy.name || createdBy.email || 'Campus Member') : createdBy}</span>
              </div>
            )}
            {createdAt && (
              <div className="meta-row">
                <span className="meta-icon">🗓️</span>
                <span className="meta-label">Posted on:</span>
                <span className="meta-value">{formatDate(createdAt)}</span>
              </div>
            )}
          </div>

          <div className="item-description">
            <h3 className="description-heading">Description</h3>
            <p className="description-text">{description || 'No description provided.'}</p>
          </div>

          <div className="item-status-row">
            <span className="status-label">Current Status:</span>
            <StatusBadge status={status} size="md" />
          </div>

          {/* Actions based on Status */}
          {status === 'Open' && !isOwner && (
            <div className="item-action">
              <p className="action-description">{actionDesc}</p>
              <button className="action-btn" onClick={handleActionClick} aria-label={actionLabel}>
                {actionLabel}
              </button>
            </div>
          )}

          {status === 'Open' && isOwner && (
            <div className="form-info-box" style={{ marginTop: '1rem' }}>
              <p>
                ℹ️ You reported this item. Incoming verification claims from other campus members will appear below for your review.
              </p>
            </div>
          )}

          {canManageItem && (
            <div style={{ marginTop: '1.25rem', paddingTop: '1rem', borderTop: '1px solid var(--color-border)' }}>
              {ownerActionError && (
                <p className="field-error" role="alert" style={{ marginBottom: '0.5rem' }}>
                  {ownerActionError}
                </p>
              )}
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                {((status === 'Open' && canManageItem) || (status === 'Archived' && isAdmin)) && (
                  <button
                    type="button"
                    className="btn btn--outline"
                    onClick={handleToggleArchive}
                    disabled={ownerActionLoading}
                    style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem' }}
                  >
                    {status === 'Archived' ? 'Reopen Item' : 'Archive Item'}
                  </button>
                )}
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={handleDeleteItem}
                  disabled={ownerActionLoading}
                  style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', color: '#DC2626', borderColor: '#FCA5A5' }}
                >
                  🗑️ Delete Item
                </button>
              </div>
            </div>
          )}

          {status === 'Claimed' && (
            <div className="claimed-notice">
              <span className="claimed-icon">✅</span>
              <div>
                <p className="claimed-title">This item has been successfully claimed.</p>
                <p className="claimed-subtitle">
                  The ownership verification was approved by the registry.
                </p>
              </div>
            </div>
          )}

          {status === 'Archived' && (
            <div className="archived-notice">
              <span className="archived-icon">🗄️</span>
              <div>
                <p className="archived-title">This item has been archived.</p>
                <p className="archived-subtitle">
                  This report is no longer active in the campus registry.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Review Claims Panel (Item Owner / Administrator Review Interface) */}
      {itemClaims.length > 0 && (
        <section className="claims-review-card" style={{ marginTop: '2rem', padding: '1.5rem', background: '#FFFFFF', border: '1px solid var(--color-border)', borderRadius: '12px', boxShadow: 'var(--shadow-sm)' }}>
          <h2 style={{ fontSize: '1.15rem', color: 'var(--color-primary)', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span>📋</span> Submitted Verifications ({itemClaims.length})
          </h2>

          {reviewMessage && (
            <div className="alert alert-info" style={{ marginBottom: '1rem' }}>
              <p className="alert-text">{reviewMessage}</p>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {itemClaims.map((cl) => {
              const answers = cl.verificationAnswers || {};
              const clId = cl._id || cl.id;
              const isPending = cl.status === 'Pending';

              return (
                <div key={clId} style={{ padding: '1rem', border: '1px solid var(--color-border)', borderRadius: '8px', background: '#F8FAFC' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                    <div>
                      <strong>{answers.contactName || 'Claimant'}</strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--color-muted)', marginLeft: '0.5rem' }}>
                        ({formatDate(cl.createdAt)})
                      </span>
                    </div>
                    <StatusBadge status={cl.status} size="sm" />
                  </div>

                  <div style={{ fontSize: '0.85rem', color: 'var(--color-text)', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.5rem', marginBottom: '0.75rem' }}>
                    {answers.itemColor && <div><strong>Color:</strong> {answers.itemColor}</div>}
                    {answers.uniqueFeature && <div><strong>Feature:</strong> {answers.uniqueFeature}</div>}
                    {answers.lostLocation && <div><strong>Lost at:</strong> {answers.lostLocation}</div>}
                    {answers.foundLocation && <div><strong>Found at:</strong> {answers.foundLocation}</div>}
                    {answers.foundDate && <div><strong>Found date:</strong> {formatDate(answers.foundDate)}</div>}
                    {answers.additionalInfo && <div><strong>Notes:</strong> {answers.additionalInfo}</div>}
                  </div>

                  {isPending && status !== 'Claimed' && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                      <input
                        type="text"
                        className="form-control"
                        placeholder="Optional review note for claimant..."
                        value={reviewNotesMap[clId] || ''}
                        onChange={(e) =>
                          setReviewNotesMap((prev) => ({ ...prev, [clId]: e.target.value }))
                        }
                        disabled={isReviewing}
                        style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem' }}
                      />
                      <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn--outline"
                          style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }}
                          onClick={() => handleReviewClaim(clId, 'Rejected')}
                          disabled={isReviewing}
                        >
                          ✕ Reject
                        </button>
                        <button
                          type="button"
                          className="btn btn--primary"
                          style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }}
                          onClick={() => handleReviewClaim(clId, 'Approved')}
                          disabled={isReviewing}
                        >
                          ✓ Approve Claim
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* AI Match Results Panel (Item Owner / Administrator) */}
      {canManageItem && (
        <section
          className="claims-review-card"
          style={{
            marginTop: '2rem',
            padding: '1.5rem',
            background: '#FFFFFF',
            border: '1px solid var(--color-border)',
            borderRadius: '12px',
            boxShadow: 'var(--shadow-sm)',
          }}
        >
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '0.75rem',
              marginBottom: '1rem',
            }}
          >
            <h2 style={{ fontSize: '1.15rem', color: 'var(--color-primary)', margin: 0 }}>
              ✨ AI Match Suggestions ({aiMatches.length})
            </h2>
            {status === 'Open' && (
              <button
                type="button"
                className="btn btn--outline"
                onClick={handleRunAiMatch}
                disabled={runningAiMatch}
                style={{ padding: '0.4rem 0.85rem', fontSize: '0.85rem' }}
              >
                {runningAiMatch ? 'Scanning Matches…' : '↻ Refresh AI Matches'}
              </button>
            )}
          </div>

          {aiMatchesError && (
            <p className="field-error" role="alert" style={{ marginBottom: '0.75rem' }}>
              {aiMatchesError}
            </p>
          )}

          {aiMatchesLoading ? (
            <p style={{ color: 'var(--color-muted)', fontSize: '0.9rem' }}>Loading AI match results…</p>
          ) : aiMatches.length === 0 ? (
            <p style={{ color: 'var(--color-muted)', fontSize: '0.9rem', margin: 0 }}>
              No high-confidence AI matches found yet for this item.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              {aiMatches.map((m) => {
                const counterItem = type === 'lost' ? m.foundItem : m.lostItem;
                if (!counterItem) return null;
                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: '0.75rem',
                      padding: '0.9rem 1rem',
                      borderRadius: '8px',
                      border: '1px solid var(--color-border)',
                      background: '#F8FAFC',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <Link
                          to={`/item/${counterItem.id}`}
                          style={{ fontWeight: 700, color: 'var(--color-primary)', textDecoration: 'none' }}
                        >
                          {counterItem.title}
                        </Link>
                        <StatusBadge status={m.matchStatus} size="sm" />
                        {m.matchTier && (
                          <span
                            style={{
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              padding: '0.15rem 0.5rem',
                              borderRadius: '999px',
                              background:
                                m.matchTier === 'Strong potential match' ? '#DCFCE7' : '#FEF3C7',
                              color:
                                m.matchTier === 'Strong potential match' ? '#166534' : '#92400E',
                            }}
                          >
                            {m.matchTier}
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            padding: '0.15rem 0.5rem',
                            borderRadius: '999px',
                            background: '#DBEAFE',
                            color: '#1E40AF',
                          }}
                        >
                          {Math.round(m.matchScore)}% similarity
                        </span>
                      </div>
                      <p style={{ fontSize: '0.82rem', color: 'var(--color-muted)', margin: '0.25rem 0 0' }}>
                        {counterItem.category} · {counterItem.location} · Status: {counterItem.status}
                      </p>
                      {Array.isArray(m.reasons) && m.reasons.length > 0 && (
                        <p style={{ fontSize: '0.78rem', color: '#475569', margin: '0.25rem 0 0' }}>
                          Match reasons: {m.reasons.join(' · ')}
                        </p>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                      {m.conversation?.id && (
                        <Link
                          to={`/chat/${m.conversation.id}`}
                          className="btn btn--primary"
                          style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem' }}
                        >
                          💬 Open Private Chat
                        </Link>
                      )}
                      <Link
                        to={`/item/${counterItem.id}`}
                        className="btn btn--outline"
                        style={{ padding: '0.35rem 0.75rem', fontSize: '0.82rem' }}
                      >
                        Inspect Match →
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Verification Form Section */}
      {showForm && (
        <section id="verification-section" className="verification-section">
          <VerificationForm item={item} onSuccess={handleVerificationSuccess} onCancel={handleCancel} />
        </section>
      )}
    </main>
  );
};

export default ItemDetails;
