import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  getAdminStats,
  getAdminItems,
  getAdminClaims,
  getAdminUsers,
  updateAdminUserRole,
  getAdminMatches,
  updateAdminMatchStatus,
  updateItem,
  deleteItem,
  updateClaimStatus,
} from '../services/api';
import { CATEGORIES, STATUSES } from '../data/sampleItems';
import { useAuth } from '../context/useAuth';
import StatusBadge from '../components/StatusBadge';
import './AdminDashboard.css';

function AdminDashboard() {
  const { user: currentUser } = useAuth();
  const [activeTab, setActiveTab] = useState('overview');

  // Overview state
  const [stats, setStats] = useState(null);
  const [statsLoading, setStatsLoading] = useState(true);
  const [statsError, setStatsError] = useState('');

  // Action feedback
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState('');

  // Items tab state
  const [items, setItems] = useState([]);
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPagination, setItemsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [itemFilters, setItemFilters] = useState({
    type: 'all',
    category: 'all',
    status: 'all',
    search: '',
  });
  const [itemsLoading, setItemsLoading] = useState(false);

  // Claims tab state
  const [claims, setClaims] = useState([]);
  const [claimsPage, setClaimsPage] = useState(1);
  const [claimsPagination, setClaimsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [claimFilters, setClaimFilters] = useState({ status: 'all', search: '' });
  const [claimsLoading, setClaimsLoading] = useState(false);

  // Users tab state
  const [users, setUsers] = useState([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPagination, setUsersPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [userFilters, setUserFilters] = useState({ role: 'all', search: '' });
  const [usersLoading, setUsersLoading] = useState(false);

  // Matches tab state
  const [matches, setMatches] = useState([]);
  const [matchesPage, setMatchesPage] = useState(1);
  const [matchesPagination, setMatchesPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [matchStatusFilter, setMatchStatusFilter] = useState('all');
  const [matchesLoading, setMatchesLoading] = useState(false);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      const data = await getAdminStats();
      setStats(data);
    } catch (err) {
      setStatsError(err.message || 'Failed to load dashboard statistics.');
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const loadItems = useCallback(async () => {
    setItemsLoading(true);
    try {
      const data = await getAdminItems({ ...itemFilters, page: itemsPage, limit: 15 });
      setItems(data.items);
      setItemsPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load items.');
    } finally {
      setItemsLoading(false);
    }
  }, [itemFilters, itemsPage]);

  const loadClaims = useCallback(async () => {
    setClaimsLoading(true);
    try {
      const data = await getAdminClaims({ ...claimFilters, page: claimsPage, limit: 15 });
      setClaims(data.claims);
      setClaimsPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load claims.');
    } finally {
      setClaimsLoading(false);
    }
  }, [claimFilters, claimsPage]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const data = await getAdminUsers({ ...userFilters, page: usersPage, limit: 15 });
      setUsers(data.users);
      setUsersPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, [userFilters, usersPage]);

  const loadMatches = useCallback(async () => {
    setMatchesLoading(true);
    try {
      const data = await getAdminMatches({
        status: matchStatusFilter,
        page: matchesPage,
        limit: 15,
      });
      setMatches(data.matches);
      setMatchesPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load AI matches.');
    } finally {
      setMatchesLoading(false);
    }
  }, [matchStatusFilter, matchesPage]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadStats();
    });
    return () => {
      active = false;
    };
  }, [loadStats]);

  useEffect(() => {
    if (activeTab !== 'items') return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadItems();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadItems]);

  useEffect(() => {
    if (activeTab !== 'claims') return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadClaims();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadClaims]);

  useEffect(() => {
    if (activeTab !== 'users') return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadUsers();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadUsers]);

  useEffect(() => {
    if (activeTab !== 'matches') return undefined;
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadMatches();
    });
    return () => {
      active = false;
    };
  }, [activeTab, loadMatches]);

  const clearFeedback = () => {
    setActionMessage('');
    setActionError('');
  };

  const handleArchiveToggle = async (item) => {
    clearFeedback();
    const nextStatus = item.status === 'Archived' ? 'Open' : 'Archived';
    try {
      await updateItem(item.id, { status: nextStatus });
      setActionMessage(`Item "${item.title}" updated to ${nextStatus}.`);
      loadItems();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to update item status.');
    }
  };

  const handleDeleteItem = async (item) => {
    clearFeedback();
    if (!window.confirm(`Delete "${item.title}" permanently?`)) return;
    try {
      await deleteItem(item.id);
      setActionMessage(`Item "${item.title}" deleted.`);
      loadItems();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to delete item.');
    }
  };

  const handleReviewClaim = async (claimId, status) => {
    clearFeedback();
    try {
      await updateClaimStatus(claimId, { status });
      setActionMessage(`Claim ${status.toLowerCase()} successfully.`);
      loadClaims();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to review claim.');
    }
  };

  const handleRoleChange = async (userId, nextRole) => {
    clearFeedback();
    try {
      await updateAdminUserRole(userId, nextRole);
      setActionMessage(`User role updated to ${nextRole}.`);
      loadUsers();
    } catch (err) {
      setActionError(err.message || 'Failed to update user role.');
    }
  };

  const handleMatchStatus = async (matchId, matchStatus) => {
    clearFeedback();
    try {
      await updateAdminMatchStatus(matchId, matchStatus);
      setActionMessage(`Match marked as ${matchStatus}.`);
      loadMatches();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to update match status.');
    }
  };

  return (
    <main className="page admin-page">
      <div className="admin-container">
        <header className="admin-header">
          <div>
            <h1 className="admin-title">🛡️ Admin Dashboard</h1>
            <p className="admin-subtitle">
              Manage campus lost &amp; found items, claims, users, and AI-powered matches.
            </p>
          </div>
          <button type="button" className="btn btn-secondary" onClick={loadStats}>
            ↻ Refresh
          </button>
        </header>

        {actionMessage && (
          <div className="admin-alert admin-alert--success" role="status">
            <span>✅ {actionMessage}</span>
            <button type="button" onClick={clearFeedback} aria-label="Close">
              ✕
            </button>
          </div>
        )}

        {actionError && (
          <div className="admin-alert admin-alert--error" role="alert">
            <span>⚠️ {actionError}</span>
            <button type="button" onClick={clearFeedback} aria-label="Close">
              ✕
            </button>
          </div>
        )}

        <nav className="admin-tabs" aria-label="Admin sections">
          {[
            { id: 'overview', label: 'Overview' },
            { id: 'items', label: 'Items' },
            { id: 'claims', label: 'Claims' },
            { id: 'users', label: 'Users' },
            { id: 'matches', label: 'AI Matches' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`admin-tab ${activeTab === tab.id ? 'admin-tab--active' : ''}`}
              onClick={() => {
                clearFeedback();
                setActiveTab(tab.id);
              }}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        {/* OVERVIEW TAB */}
        {activeTab === 'overview' && (
          <section className="admin-section">
            {statsLoading ? (
              <div className="admin-loading">Loading platform statistics…</div>
            ) : statsError ? (
              <div className="admin-alert admin-alert--error">{statsError}</div>
            ) : stats ? (
              <>
                <div className="admin-stats-grid">
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Registered Users</span>
                    <strong className="admin-stat-value">{stats.totalUsers}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Lost Items</span>
                    <strong className="admin-stat-value">{stats.totalLostItems}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Found Items</span>
                    <strong className="admin-stat-value">{stats.totalFoundItems}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Total Claims</span>
                    <strong className="admin-stat-value">{stats.totalClaims}</strong>
                  </div>
                  <div className="admin-stat-card admin-stat-card--warn">
                    <span className="admin-stat-label">Pending Claims</span>
                    <strong className="admin-stat-value">{stats.pendingClaims}</strong>
                  </div>
                  <div className="admin-stat-card admin-stat-card--success">
                    <span className="admin-stat-label">Successful Matches</span>
                    <strong className="admin-stat-value">{stats.successfulMatches}</strong>
                  </div>
                </div>

                <div className="admin-panel">
                  <h2 className="admin-panel-title">Recent Platform Activity</h2>
                  {Array.isArray(stats.recentActivity) && stats.recentActivity.length > 0 ? (
                    <ul className="admin-activity-list">
                      {stats.recentActivity.map((entry) => (
                        <li key={entry.id} className="admin-activity-item">
                          <div>
                            <strong>{entry.title}</strong>
                            <span className="admin-muted">
                              {' '}
                              by {entry.actor} · {new Date(entry.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <StatusBadge status={entry.status} />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="admin-empty">No recent activity recorded yet.</p>
                  )}
                </div>
              </>
            ) : null}
          </section>
        )}

        {/* ITEMS TAB */}
        {activeTab === 'items' && (
          <section className="admin-section">
            <div className="admin-filters">
              <input
                type="search"
                placeholder="Search title, description, location…"
                value={itemFilters.search}
                onChange={(e) => {
                  setItemsPage(1);
                  setItemFilters((p) => ({ ...p, search: e.target.value }));
                }}
                className="form-control"
              />
              <select
                value={itemFilters.type}
                onChange={(e) => {
                  setItemsPage(1);
                  setItemFilters((p) => ({ ...p, type: e.target.value }));
                }}
                className="form-control"
              >
                <option value="all">All Types</option>
                <option value="lost">Lost</option>
                <option value="found">Found</option>
              </select>
              <select
                value={itemFilters.category}
                onChange={(e) => {
                  setItemsPage(1);
                  setItemFilters((p) => ({ ...p, category: e.target.value }));
                }}
                className="form-control"
              >
                <option value="all">All Categories</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={itemFilters.status}
                onChange={(e) => {
                  setItemsPage(1);
                  setItemFilters((p) => ({ ...p, status: e.target.value }));
                }}
                className="form-control"
              >
                <option value="all">All Statuses</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>

            {itemsLoading ? (
              <div className="admin-loading">Loading items…</div>
            ) : items.length === 0 ? (
              <div className="admin-empty">No items match the selected filters.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Type</th>
                      <th>Category</th>
                      <th>Location</th>
                      <th>Status</th>
                      <th>Reporter</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link to={`/item/${item.id}`} className="admin-link">
                            {item.title}
                          </Link>
                        </td>
                        <td>{item.type}</td>
                        <td>{item.category}</td>
                        <td>{item.location}</td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                        <td>{item.createdBy?.name || 'Member'}</td>
                        <td className="admin-actions-cell">
                          {item.status !== 'Claimed' && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleArchiveToggle(item)}
                            >
                              {item.status === 'Archived' ? 'Reopen' : 'Archive'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => handleDeleteItem(item)}
                          >
                            Delete
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={itemsPage <= 1}
                onClick={() => setItemsPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {itemsPagination.page} of {itemsPagination.totalPages} ({itemsPagination.total}{' '}
                total)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={itemsPage >= itemsPagination.totalPages}
                onClick={() => setItemsPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </section>
        )}

        {/* CLAIMS TAB */}
        {activeTab === 'claims' && (
          <section className="admin-section">
            <div className="admin-filters">
              <input
                type="search"
                placeholder="Search item or claimant…"
                value={claimFilters.search}
                onChange={(e) => {
                  setClaimsPage(1);
                  setClaimFilters((p) => ({ ...p, search: e.target.value }));
                }}
                className="form-control"
              />
              <select
                value={claimFilters.status}
                onChange={(e) => {
                  setClaimsPage(1);
                  setClaimFilters((p) => ({ ...p, status: e.target.value }));
                }}
                className="form-control"
              >
                <option value="all">All Claims</option>
                <option value="Pending">Pending</option>
                <option value="resolved">Resolved (Approved/Rejected)</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            {claimsLoading ? (
              <div className="admin-loading">Loading claims…</div>
            ) : claims.length === 0 ? (
              <div className="admin-empty">No claims found.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Claimant</th>
                      <th>Type</th>
                      <th>Status</th>
                      <th>Submitted</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {claims.map((claim) => (
                      <tr key={claim.id}>
                        <td>
                          {claim.item ? (
                            <Link to={`/item/${claim.item.id}`} className="admin-link">
                              {claim.item.title}
                            </Link>
                          ) : (
                            'Item'
                          )}
                        </td>
                        <td>
                          {claim.claimant?.name}
                          <div className="admin-muted">{claim.claimant?.email}</div>
                          {claim.verificationAnswers && (
                            <div className="admin-muted">
                              {[
                                claim.verificationAnswers.itemColor,
                                claim.verificationAnswers.uniqueFeature,
                                claim.verificationAnswers.foundLocation ||
                                  claim.verificationAnswers.lostLocation,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                                .slice(0, 90)}
                            </div>
                          )}
                        </td>
                        <td>{claim.claimType}</td>
                        <td>
                          <StatusBadge status={claim.status} />
                        </td>
                        <td>{new Date(claim.createdAt).toLocaleDateString()}</td>
                        <td className="admin-actions-cell">
                          {claim.status === 'Pending' && claim.claimantId !== currentUser?.id ? (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleReviewClaim(claim.id, 'Approved')}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => handleReviewClaim(claim.id, 'Rejected')}
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <span className="admin-muted">
                              {claim.reviewedBy ? `By ${claim.reviewedBy.name}` : '—'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={claimsPage <= 1}
                onClick={() => setClaimsPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {claimsPagination.page} of {claimsPagination.totalPages} ({claimsPagination.total}{' '}
                total)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={claimsPage >= claimsPagination.totalPages}
                onClick={() => setClaimsPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </section>
        )}

        {/* USERS TAB */}
        {activeTab === 'users' && (
          <section className="admin-section">
            <div className="admin-filters">
              <input
                type="search"
                placeholder="Search name or email…"
                value={userFilters.search}
                onChange={(e) => {
                  setUsersPage(1);
                  setUserFilters((p) => ({ ...p, search: e.target.value }));
                }}
                className="form-control"
              />
              <select
                value={userFilters.role}
                onChange={(e) => {
                  setUsersPage(1);
                  setUserFilters((p) => ({ ...p, role: e.target.value }));
                }}
                className="form-control"
              >
                <option value="all">All Roles</option>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </div>

            {usersLoading ? (
              <div className="admin-loading">Loading users…</div>
            ) : users.length === 0 ? (
              <div className="admin-empty">No users match the search criteria.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Verified</th>
                      <th>Items / Claims</th>
                      <th>Role</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td>{u.name}</td>
                        <td>{u.email}</td>
                        <td>{u.emailVerified ? '✅ Yes' : 'Pending'}</td>
                        <td>
                          {u._count?.items ?? 0} / {u._count?.claims ?? 0}
                        </td>
                        <td>
                          <select
                            aria-label={`Role for ${u.name}`}
                            value={u.role}
                            disabled={u.id === currentUser?.id}
                            onChange={(e) => handleRoleChange(u.id, e.target.value)}
                            className="form-control"
                          >
                            <option value="user">user</option>
                            <option value="admin">admin</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={usersPage <= 1}
                onClick={() => setUsersPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {usersPagination.page} of {usersPagination.totalPages} ({usersPagination.total}{' '}
                total)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={usersPage >= usersPagination.totalPages}
                onClick={() => setUsersPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </section>
        )}

        {/* AI MATCHES TAB */}
        {activeTab === 'matches' && (
          <section className="admin-section">
            <div className="admin-filters">
              <select
                value={matchStatusFilter}
                onChange={(e) => {
                  setMatchesPage(1);
                  setMatchStatusFilter(e.target.value);
                }}
                className="form-control"
              >
                <option value="all">All Match Statuses</option>
                <option value="Pending">Pending</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Dismissed">Dismissed</option>
              </select>
            </div>

            {matchesLoading ? (
              <div className="admin-loading">Loading AI matches…</div>
            ) : matches.length === 0 ? (
              <div className="admin-empty">No AI matches recorded yet.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Lost Item</th>
                      <th>Found Item</th>
                      <th>Score</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((m) => (
                      <tr key={m.id}>
                        <td>
                          {m.lostItem ? (
                            <Link to={`/item/${m.lostItem.id}`} className="admin-link">
                              {m.lostItem.title}
                            </Link>
                          ) : (
                            'Lost Item'
                          )}
                        </td>
                        <td>
                          {m.foundItem ? (
                            <Link to={`/item/${m.foundItem.id}`} className="admin-link">
                              {m.foundItem.title}
                            </Link>
                          ) : (
                            'Found Item'
                          )}
                        </td>
                        <td>
                          <strong>{Math.round(m.matchScore)}%</strong>
                        </td>
                        <td>
                          <StatusBadge status={m.matchStatus} />
                        </td>
                        <td className="admin-actions-cell">
                          {m.matchStatus !== 'Confirmed' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleMatchStatus(m.id, 'Confirmed')}
                            >
                              Confirm
                            </button>
                          )}
                          {m.matchStatus !== 'Dismissed' && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleMatchStatus(m.id, 'Dismissed')}
                            >
                              Dismiss
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="admin-pagination">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={matchesPage <= 1}
                onClick={() => setMatchesPage((p) => p - 1)}
              >
                Previous
              </button>
              <span>
                Page {matchesPagination.page} of {matchesPagination.totalPages} (
                {matchesPagination.total} total)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={matchesPage >= matchesPagination.totalPages}
                onClick={() => setMatchesPage((p) => p + 1)}
              >
                Next
              </button>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}

export default AdminDashboard;
