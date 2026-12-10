import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  getAdminStats,
  getAdminItems,
  getAdminItemByIdApi,
  updateAdminItemStatusApi,
  deleteAdminItemApi,
  getAdminClaims,
  getAdminUsers,
  createAdminUserApi,
  updateAdminUserRole,
  updateAdminUserStatusApi,
  deleteAdminUserApi,
  getAdminDeletionJobsApi,
  retryAdminDeletionJobApi,
  getAdminMatches,
  updateAdminMatchStatus,
  getAdminReportsApi,
  getReportedConversationApi,
  moderateAdminReportApi,
  getAdminAuditLogsApi,
  updateClaimStatus,
} from '../services/api';
import { CATEGORIES } from '../data/sampleItems';
import { useAuth } from '../context/useAuth';
import StatusBadge from '../components/StatusBadge';
import './AdminDashboard.css';

const ADMIN_REPORT_STATUSES = [
  'Open',
  'Active',
  'Matched',
  'Claimed',
  'Returned',
  'Closed',
  'Rejected',
  'Archived',
];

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

  // Lost / Found Reports tab state
  const [items, setItems] = useState([]);
  const [itemsPage, setItemsPage] = useState(1);
  const [itemsPagination, setItemsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [itemFilters, setItemFilters] = useState({
    category: 'all',
    status: 'all',
    search: '',
    reporter: '',
    dateFrom: '',
    dateTo: '',
  });
  const [itemsLoading, setItemsLoading] = useState(false);
  const [inspectedItem, setInspectedItem] = useState(null);

  // Users tab state
  const [users, setUsers] = useState([]);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPagination, setUsersPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [userFilters, setUserFilters] = useState({ role: 'all', status: 'all', search: '' });
  const [usersLoading, setUsersLoading] = useState(false);
  const [deletionJobs, setDeletionJobs] = useState([]);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUserForm, setNewUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'user',
    sendInvite: false,
  });
  const [creatingUser, setCreatingUser] = useState(false);

  // Claims tab state
  const [claims, setClaims] = useState([]);
  const [claimsPage, setClaimsPage] = useState(1);
  const [claimsPagination, setClaimsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [claimFilters, setClaimFilters] = useState({ status: 'all', search: '' });
  const [claimsLoading, setClaimsLoading] = useState(false);

  // Matches tab state
  const [matches, setMatches] = useState([]);
  const [matchesPage, setMatchesPage] = useState(1);
  const [matchesPagination, setMatchesPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [matchStatusFilter, setMatchStatusFilter] = useState('all');
  const [matchesLoading, setMatchesLoading] = useState(false);

  // Reported Chats Moderation tab state
  const [reports, setReports] = useState([]);
  const [reportsPage, setReportsPage] = useState(1);
  const [reportsPagination, setReportsPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [reportStatusFilter, setReportStatusFilter] = useState('all');
  const [reportsLoading, setReportsLoading] = useState(false);
  const [inspectedReport, setInspectedReport] = useState(null);
  const [moderationNotes, setModerationNotes] = useState('');

  // Audit Logs tab state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPagination, setAuditPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [auditLoading, setAuditLoading] = useState(false);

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

  const loadItems = useCallback(
    async (reportType = 'all') => {
      setItemsLoading(true);
      try {
        const params = {
          type: reportType,
          category: itemFilters.category,
          status: itemFilters.status,
          search: itemFilters.search,
          reporter: itemFilters.reporter,
          ...(itemFilters.dateFrom ? { dateFrom: itemFilters.dateFrom } : {}),
          ...(itemFilters.dateTo ? { dateTo: itemFilters.dateTo } : {}),
          page: itemsPage,
          limit: 15,
        };
        const data = await getAdminItems(params);
        setItems(data.items);
        setItemsPagination(data.pagination);
      } catch (err) {
        setActionError(err.message || 'Failed to load reports.');
      } finally {
        setItemsLoading(false);
      }
    },
    [itemFilters, itemsPage]
  );

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const [data, jobs] = await Promise.all([
        getAdminUsers({ ...userFilters, page: usersPage, limit: 15 }),
        getAdminDeletionJobsApi().catch(() => []),
      ]);
      setUsers(data.users);
      setUsersPagination(data.pagination);
      setDeletionJobs(Array.isArray(jobs) ? jobs : []);
    } catch (err) {
      setActionError(err.message || 'Failed to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, [userFilters, usersPage]);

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

  const loadMatches = useCallback(async () => {
    setMatchesLoading(true);
    try {
      const data = await getAdminMatches({ status: matchStatusFilter, page: matchesPage, limit: 15 });
      setMatches(data.matches);
      setMatchesPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load matches.');
    } finally {
      setMatchesLoading(false);
    }
  }, [matchStatusFilter, matchesPage]);

  const loadReports = useCallback(async () => {
    setReportsLoading(true);
    try {
      const data = await getAdminReportsApi({ status: reportStatusFilter, page: reportsPage, limit: 15 });
      setReports(data.reports);
      setReportsPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load reported conversations.');
    } finally {
      setReportsLoading(false);
    }
  }, [reportStatusFilter, reportsPage]);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    try {
      const data = await getAdminAuditLogsApi({ page: auditPage, limit: 20 });
      setAuditLogs(data.logs);
      setAuditPagination(data.pagination);
    } catch (err) {
      setActionError(err.message || 'Failed to load audit logs.');
    } finally {
      setAuditLoading(false);
    }
  }, [auditPage]);

  useEffect(() => {
    if (activeTab === 'overview') loadStats();
    if (activeTab === 'lostReports') loadItems('lost');
    if (activeTab === 'foundReports') loadItems('found');
    if (activeTab === 'claims') loadClaims();
    if (activeTab === 'users') loadUsers();
    if (activeTab === 'matches') loadMatches();
    if (activeTab === 'moderation') loadReports();
    if (activeTab === 'auditLogs') loadAuditLogs();
  }, [
    activeTab,
    loadStats,
    loadItems,
    loadClaims,
    loadUsers,
    loadMatches,
    loadReports,
    loadAuditLogs,
  ]);

  const clearFeedback = () => {
    setActionMessage('');
    setActionError('');
  };

  const handleInspectReportItem = async (itemId) => {
    clearFeedback();
    try {
      const detail = await getAdminItemByIdApi(itemId);
      setInspectedItem(detail);
    } catch (err) {
      setActionError(err.message || 'Failed to load report details.');
    }
  };

  const handleReportStatusChange = async (itemId, newStatus, typeView) => {
    clearFeedback();
    try {
      const res = await updateAdminItemStatusApi(itemId, newStatus);
      setActionMessage(res?.message || `Updated report status to ${newStatus}.`);
      loadItems(typeView);
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to update report status.');
    }
  };

  const handleDeleteReport = async (item, typeView) => {
    clearFeedback();
    const typed = window.prompt(
      `Permanently delete "${item.title}" and remove its storage image? Type DELETE to confirm:`
    );
    if (typed !== 'DELETE') return;

    try {
      const res = await deleteAdminItemApi(item.id, 'Deleted by administrator');
      setActionMessage(res?.message || 'Report permanently deleted.');
      setInspectedItem(null);
      loadItems(typeView);
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to delete report.');
    }
  };

  const handleCreateUserSubmit = async (e) => {
    e.preventDefault();
    clearFeedback();
    setCreatingUser(true);
    try {
      const res = await createAdminUserApi(newUserForm);
      setActionMessage(res?.message || 'User account created successfully.');
      setCreateUserOpen(false);
      setNewUserForm({ name: '', email: '', password: '', role: 'user', sendInvite: false });
      loadUsers();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to create user.');
    } finally {
      setCreatingUser(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    clearFeedback();
    try {
      await updateAdminUserRole(userId, newRole);
      setActionMessage(`Updated user role to ${newRole}.`);
      loadUsers();
    } catch (err) {
      setActionError(err.message || 'Failed to update user role.');
    }
  };

  const handleToggleUserActive = async (targetUser) => {
    clearFeedback();
    const nextActive = targetUser.isActive === false;
    try {
      const res = await updateAdminUserStatusApi(targetUser.id, nextActive);
      setActionMessage(res?.message || 'Updated account status.');
      loadUsers();
    } catch (err) {
      setActionError(err.message || 'Failed to update account status.');
    }
  };

  const handlePermanentDeleteUser = async (targetUser) => {
    clearFeedback();
    const confirmInput = window.prompt(
      `WARNING: Permanently delete ${targetUser.email} across database, storage, and Supabase Auth? Type "${targetUser.email}" to confirm:`
    );
    if (confirmInput !== targetUser.email) return;

    try {
      const res = await deleteAdminUserApi(targetUser.id);
      setActionMessage(res?.message || `Deleted user ${targetUser.email}.`);
      loadUsers();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to delete user.');
      loadUsers();
    }
  };

  const handleRetryDeletionJob = async (jobId) => {
    clearFeedback();
    try {
      const res = await retryAdminDeletionJobApi(jobId);
      setActionMessage(res?.message || 'Deletion job retried.');
      loadUsers();
    } catch (err) {
      setActionError(err.message || 'Deletion retry failed.');
    }
  };

  const handleClaimReview = async (claimId, nextStatus) => {
    clearFeedback();
    try {
      await updateClaimStatus(claimId, {
        status: nextStatus,
        reviewNotes: `${nextStatus} by Administrator via Admin Dashboard`,
      });
      setActionMessage(`Claim ${nextStatus.toLowerCase()} successfully.`);
      loadClaims();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to review claim.');
    }
  };

  const handleMatchStatusChange = async (matchId, matchStatus) => {
    clearFeedback();
    try {
      await updateAdminMatchStatus(matchId, matchStatus);
      setActionMessage(`Match marked as ${matchStatus}.`);
      loadMatches();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to update match.');
    }
  };

  const handleInspectReportedConv = async (reportId) => {
    clearFeedback();
    try {
      const detail = await getReportedConversationApi(reportId);
      setInspectedReport(detail);
      setModerationNotes(detail?.moderationNotes || detail?.adminNotes || '');
    } catch (err) {
      setActionError(err.message || 'Failed to load reported conversation.');
    }
  };

  const handleModerateReport = async (reportId, status, action = 'none') => {
    clearFeedback();
    try {
      const res = await moderateAdminReportApi(reportId, {
        status,
        action,
        adminNotes: moderationNotes.trim() || null,
      });
      setActionMessage(res?.message || 'Moderation decision saved.');
      setInspectedReport(null);
      loadReports();
      loadStats();
    } catch (err) {
      setActionError(err.message || 'Failed to moderate report.');
    }
  };

  const formatDate = (value) => {
    if (!value) return '—';
    return new Date(value).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  const renderReportsView = (reportType) => (
    <section>
      <div className="admin-filters">
        <input
          type="text"
          className="form-control"
          placeholder={`Search ${reportType} title or description...`}
          value={itemFilters.search}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, search: e.target.value }));
          }}
        />
        <input
          type="text"
          className="form-control"
          placeholder="Reporter name or email..."
          value={itemFilters.reporter}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, reporter: e.target.value }));
          }}
        />
        <select
          className="form-select"
          value={itemFilters.category}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, category: e.target.value }));
          }}
        >
          <option value="all">All Categories</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <select
          className="form-select"
          value={itemFilters.status}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, status: e.target.value }));
          }}
        >
          <option value="all">All Statuses</option>
          {ADMIN_REPORT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <input
          type="date"
          className="form-control"
          aria-label="Date From"
          value={itemFilters.dateFrom}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, dateFrom: e.target.value }));
          }}
        />
        <input
          type="date"
          className="form-control"
          aria-label="Date To"
          value={itemFilters.dateTo}
          onChange={(e) => {
            setItemsPage(1);
            setItemFilters((prev) => ({ ...prev, dateTo: e.target.value }));
          }}
        />
      </div>

      {itemsLoading ? (
        <div className="admin-loading">Loading {reportType} reports…</div>
      ) : items.length === 0 ? (
        <div className="admin-empty">No {reportType} reports match your current filters.</div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Item Title</th>
                <th>Category</th>
                <th>Location &amp; Date</th>
                <th>Reporter</th>
                <th>Status</th>
                <th>Claims / Matches</th>
                <th>Admin Actions</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id}>
                  <td>
                    <Link to={`/item/${item.id}`} className="admin-link">
                      {item.title}
                    </Link>
                    {item.brand && <div className="admin-muted">{item.brand}{item.model ? ` · ${item.model}` : ''}</div>}
                  </td>
                  <td>{item.category}</td>
                  <td>
                    {item.location}
                    <div className="admin-muted">{formatDate(item.date)}</div>
                  </td>
                  <td>
                    {item.createdBy?.name || 'Member'}
                    <div className="admin-muted">{item.createdBy?.email || ''}</div>
                  </td>
                  <td>
                    <StatusBadge status={item.status} size="sm" />
                  </td>
                  <td>
                    {item._count?.claims || 0} claims ·{' '}
                    {(item._count?.lostMatches || 0) + (item._count?.foundMatches || 0)} matches
                  </td>
                  <td className="admin-actions-cell">
                    <button
                      type="button"
                      className="btn btn--outline btn-sm"
                      onClick={() => handleInspectReportItem(item.id)}
                    >
                      Inspect
                    </button>
                    <select
                      className="form-select"
                      style={{ width: 'auto', fontSize: '0.78rem', padding: '0.25rem 0.5rem' }}
                      aria-label={`Change status for ${item.title}`}
                      value={item.status}
                      onChange={(e) => handleReportStatusChange(item.id, e.target.value, reportType)}
                    >
                      {ADMIN_REPORT_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleDeleteReport(item, reportType)}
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

      {itemsPagination.totalPages > 1 && (
        <div className="admin-pagination">
          <button
            type="button"
            className="btn btn--outline btn-sm"
            disabled={itemsPage <= 1}
            onClick={() => setItemsPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>
            Page {itemsPage} of {itemsPagination.totalPages} ({itemsPagination.total} total)
          </span>
          <button
            type="button"
            className="btn btn--outline btn-sm"
            disabled={itemsPage >= itemsPagination.totalPages}
            onClick={() => setItemsPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );

  return (
    <main className="page admin-page">
      <div className="admin-container">
        <header className="admin-header">
          <div>
            <h1 className="admin-title">🛡️ Admin Portal &amp; Moderation</h1>
            <p className="admin-subtitle">
              User lifecycle, lost &amp; found report controls, AI matches, audited chat moderation, and audit logs.
            </p>
          </div>
          <Link to="/items" className="btn btn--outline">
            ← Back to Registry
          </Link>
        </header>

        {/* Navigation Tabs (8 Tabs) */}
        <div className="admin-tabs" role="tablist">
          {[
            { id: 'overview', label: '📊 Overview' },
            { id: 'users', label: '👥 Users' },
            { id: 'lostReports', label: '🔴 Lost Reports' },
            { id: 'foundReports', label: '🟢 Found Reports' },
            { id: 'claims', label: '📋 Claims' },
            { id: 'matches', label: '✨ AI Matches' },
            { id: 'moderation', label: '🚨 Chat Moderation' },
            { id: 'auditLogs', label: '📜 Audit Logs' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`admin-tab${activeTab === tab.id ? ' admin-tab--active' : ''}`}
              onClick={() => {
                clearFeedback();
                setActiveTab(tab.id);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {actionMessage && (
          <div className="admin-alert admin-alert--success" role="status">
            <span>✅ {actionMessage}</span>
            <button type="button" onClick={() => setActionMessage('')}>
              ✕
            </button>
          </div>
        )}
        {actionError && (
          <div className="admin-alert admin-alert--error" role="alert">
            <span>⚠️ {actionError}</span>
            <button type="button" onClick={() => setActionError('')}>
              ✕
            </button>
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <section>
            {statsLoading ? (
              <div className="admin-loading">Loading dashboard metrics…</div>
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
                    <span className="admin-stat-label">Lost Reports</span>
                    <strong className="admin-stat-value">{stats.totalLostItems}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Found Reports</span>
                    <strong className="admin-stat-value">{stats.totalFoundItems}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Open / Returned</span>
                    <strong className="admin-stat-value">
                      {stats.openItems} / {stats.returnedItems || 0}
                    </strong>
                  </div>
                  <div className="admin-stat-card admin-stat-card--warn">
                    <span className="admin-stat-label">Pending Claims</span>
                    <strong className="admin-stat-value">{stats.pendingClaims}</strong>
                  </div>
                  <div className="admin-stat-card admin-stat-card--success">
                    <span className="admin-stat-label">AI Matches</span>
                    <strong className="admin-stat-value">{stats.totalMatches}</strong>
                  </div>
                  <div className="admin-stat-card admin-stat-card--warn">
                    <span className="admin-stat-label">Flagged Reports</span>
                    <strong className="admin-stat-value">{stats.pendingMessageReports || 0}</strong>
                  </div>
                  <div className="admin-stat-card">
                    <span className="admin-stat-label">Active Match Chats</span>
                    <strong className="admin-stat-value">{stats.activeConversations || 0}</strong>
                  </div>
                </div>

                <div className="admin-panel">
                  <h2 className="admin-panel-title">Recent Platform Activity</h2>
                  {stats.recentActivity?.length ? (
                    <ul className="admin-activity-list">
                      {stats.recentActivity.map((act) => (
                        <li key={act.id} className="admin-activity-item">
                          <div>
                            <strong>{act.title}</strong>
                            <span className="admin-muted">
                              {' '}
                              · by {act.actor} · {formatDate(act.createdAt)}
                            </span>
                          </div>
                          <StatusBadge status={act.status} size="sm" />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="admin-muted">No recent activity recorded yet.</p>
                  )}
                </div>
              </>
            ) : null}
          </section>
        )}

        {/* TAB 2: USER MANAGEMENT */}
        {activeTab === 'users' && (
          <section>
            <div className="admin-toolbar">
              <div className="admin-filters" style={{ flex: 1, marginBottom: 0 }}>
                <input
                  type="text"
                  className="form-control"
                  placeholder="Search user name or email..."
                  value={userFilters.search}
                  onChange={(e) => {
                    setUsersPage(1);
                    setUserFilters((prev) => ({ ...prev, search: e.target.value }));
                  }}
                />
                <select
                  className="form-select"
                  value={userFilters.role}
                  onChange={(e) => {
                    setUsersPage(1);
                    setUserFilters((prev) => ({ ...prev, role: e.target.value }));
                  }}
                >
                  <option value="all">All Roles</option>
                  <option value="user">User</option>
                  <option value="admin">Admin</option>
                </select>
                <select
                  className="form-select"
                  value={userFilters.status}
                  onChange={(e) => {
                    setUsersPage(1);
                    setUserFilters((prev) => ({ ...prev, status: e.target.value }));
                  }}
                >
                  <option value="all">All Account States</option>
                  <option value="active">Active</option>
                  <option value="inactive">Suspended</option>
                </select>
              </div>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setCreateUserOpen(true)}
              >
                + Create User
              </button>
            </div>

            {deletionJobs.some((j) => j.status === 'failed') && (
              <div className="admin-alert admin-alert--error" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.5rem' }}>
                <strong>⚠️ Unreconciled User Deletions Requiring Retry:</strong>
                {deletionJobs
                  .filter((j) => j.status === 'failed')
                  .map((job) => (
                    <div key={job.id} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span>
                        {job.targetEmail} ({job.lastError || job.errorMessage || 'Auth deletion failed'})
                      </span>
                      <button
                        type="button"
                        className="btn btn--outline btn-sm"
                        onClick={() => handleRetryDeletionJob(job.id)}
                      >
                        Retry Auth Delete
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {usersLoading ? (
              <div className="admin-loading">Loading campus users…</div>
            ) : users.length === 0 ? (
              <div className="admin-empty">No users match your search.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Email</th>
                      <th>Role</th>
                      <th>Status</th>
                      <th>Activity (Lost / Found / Claims)</th>
                      <th>Joined</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const isSelf = currentUser?.id === u.id;
                      const isActive = u.isActive !== false;
                      return (
                        <tr key={u.id}>
                          <td>{u.name}</td>
                          <td>{u.email}</td>
                          <td>
                            <select
                              className="form-select"
                              style={{ width: 'auto', fontSize: '0.82rem', padding: '0.25rem 0.5rem' }}
                              value={u.role}
                              disabled={isSelf}
                              aria-label={`Role for ${u.email}`}
                              onChange={(e) => handleRoleChange(u.id, e.target.value)}
                            >
                              <option value="user">user</option>
                              <option value="admin">admin</option>
                            </select>
                          </td>
                          <td>
                            <span className={isActive ? 'admin-badge-active' : 'admin-badge-inactive'}>
                              {isActive ? 'Active' : 'Suspended'}
                            </span>
                          </td>
                          <td>
                            {u.lostReportsCount || 0} lost · {u.foundReportsCount || 0} found ·{' '}
                            {u.claimsCount ?? u._count?.claims ?? 0} claims
                          </td>
                          <td>{formatDate(u.createdAt)}</td>
                          <td className="admin-actions-cell">
                            <button
                              type="button"
                              className="btn btn--outline btn-sm"
                              disabled={isSelf}
                              onClick={() => handleToggleUserActive(u)}
                            >
                              {isActive ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={isSelf}
                              onClick={() => handlePermanentDeleteUser(u)}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {usersPagination.totalPages > 1 && (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={usersPage <= 1}
                  onClick={() => setUsersPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {usersPage} of {usersPagination.totalPages} ({usersPagination.total} total)
                </span>
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={usersPage >= usersPagination.totalPages}
                  onClick={() => setUsersPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {/* TAB 3: LOST REPORTS */}
        {activeTab === 'lostReports' && renderReportsView('lost')}

        {/* TAB 4: FOUND REPORTS */}
        {activeTab === 'foundReports' && renderReportsView('found')}

        {/* TAB 5: CLAIMS */}
        {activeTab === 'claims' && (
          <section>
            <div className="admin-filters">
              <input
                type="text"
                className="form-control"
                placeholder="Search by item or claimant..."
                value={claimFilters.search}
                onChange={(e) => {
                  setClaimsPage(1);
                  setClaimFilters((prev) => ({ ...prev, search: e.target.value }));
                }}
              />
              <select
                className="form-select"
                value={claimFilters.status}
                onChange={(e) => {
                  setClaimsPage(1);
                  setClaimFilters((prev) => ({ ...prev, status: e.target.value }));
                }}
              >
                <option value="all">All Claims</option>
                <option value="Pending">Pending</option>
                <option value="Approved">Approved</option>
                <option value="Rejected">Rejected</option>
              </select>
            </div>

            {claimsLoading ? (
              <div className="admin-loading">Loading claims…</div>
            ) : claims.length === 0 ? (
              <div className="admin-empty">No claims match your filters.</div>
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
                    {claims.map((cl) => (
                      <tr key={cl.id}>
                        <td>
                          {cl.item ? (
                            <Link to={`/item/${cl.item.id}`} className="admin-link">
                              {cl.item.title}
                            </Link>
                          ) : (
                            'Item removed'
                          )}
                        </td>
                        <td>
                          {cl.claimant?.name || 'Member'}
                          <div className="admin-muted">{cl.claimant?.email}</div>
                        </td>
                        <td>{cl.claimType}</td>
                        <td>
                          <StatusBadge status={cl.status} size="sm" />
                        </td>
                        <td>{formatDate(cl.createdAt)}</td>
                        <td className="admin-actions-cell">
                          {cl.status === 'Pending' ? (
                            <>
                              <button
                                type="button"
                                className="btn btn--primary btn-sm"
                                onClick={() => handleClaimReview(cl.id, 'Approved')}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                onClick={() => handleClaimReview(cl.id, 'Rejected')}
                              >
                                Reject
                              </button>
                            </>
                          ) : (
                            <span className="admin-muted">
                              Reviewed by {cl.reviewedBy?.name || 'Owner/Admin'}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {claimsPagination.totalPages > 1 && (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={claimsPage <= 1}
                  onClick={() => setClaimsPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {claimsPage} of {claimsPagination.totalPages} ({claimsPagination.total} total)
                </span>
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={claimsPage >= claimsPagination.totalPages}
                  onClick={() => setClaimsPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {/* TAB 6: AI MATCHES */}
        {activeTab === 'matches' && (
          <section>
            <div className="admin-filters">
              <select
                className="form-select"
                value={matchStatusFilter}
                onChange={(e) => {
                  setMatchesPage(1);
                  setMatchStatusFilter(e.target.value);
                }}
              >
                <option value="all">All Matches</option>
                <option value="Pending">Pending Review</option>
                <option value="Confirmed">Confirmed</option>
                <option value="Dismissed">Dismissed</option>
              </select>
            </div>

            {matchesLoading ? (
              <div className="admin-loading">Loading AI matches…</div>
            ) : matches.length === 0 ? (
              <div className="admin-empty">No AI matches found for this filter.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Score &amp; Tier</th>
                      <th>Lost Item</th>
                      <th>Found Item</th>
                      <th>Reasons</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {matches.map((m) => (
                      <tr key={m.id}>
                        <td>
                          <strong>{Math.round(m.matchScore)}%</strong>
                          {m.matchTier && <div className="admin-muted">{m.matchTier}</div>}
                        </td>
                        <td>
                          {m.lostItem ? (
                            <Link to={`/item/${m.lostItem.id}`} className="admin-link">
                              {m.lostItem.title}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td>
                          {m.foundItem ? (
                            <Link to={`/item/${m.foundItem.id}`} className="admin-link">
                              {m.foundItem.title}
                            </Link>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="admin-muted">
                          {Array.isArray(m.reasons) && m.reasons.length > 0
                            ? m.reasons.slice(0, 2).join('; ')
                            : 'Multi-factor similarity'}
                        </td>
                        <td>
                          <StatusBadge status={m.matchStatus} size="sm" />
                        </td>
                        <td className="admin-actions-cell">
                          <button
                            type="button"
                            className="btn btn--primary btn-sm"
                            disabled={m.matchStatus === 'Confirmed'}
                            onClick={() => handleMatchStatusChange(m.id, 'Confirmed')}
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="btn btn--outline btn-sm"
                            disabled={m.matchStatus === 'Dismissed'}
                            onClick={() => handleMatchStatusChange(m.id, 'Dismissed')}
                          >
                            Dismiss
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {matchesPagination.totalPages > 1 && (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={matchesPage <= 1}
                  onClick={() => setMatchesPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {matchesPage} of {matchesPagination.totalPages} ({matchesPagination.total} total)
                </span>
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={matchesPage >= matchesPagination.totalPages}
                  onClick={() => setMatchesPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {/* TAB 7: CHAT MODERATION (REPORTED CONVERSATIONS ONLY) */}
        {activeTab === 'moderation' && (
          <section>
            <div className="admin-panel" style={{ marginBottom: '1rem', background: '#EFF6FF', borderColor: '#BFDBFE' }}>
              <strong>🔒 Student Chat Privacy Policy:</strong> Admins only have access to conversations explicitly flagged via a participant moderation report. Every inspection is recorded in Audit Logs.
            </div>

            <div className="admin-filters">
              <select
                className="form-select"
                value={reportStatusFilter}
                onChange={(e) => {
                  setReportsPage(1);
                  setReportStatusFilter(e.target.value);
                }}
              >
                <option value="all">All Reports</option>
                <option value="Open">Open</option>
                <option value="Reviewed">Reviewed</option>
                <option value="ActionTaken">Action Taken</option>
                <option value="Dismissed">Dismissed</option>
              </select>
            </div>

            {reportsLoading ? (
              <div className="admin-loading">Loading flagged message reports…</div>
            ) : reports.length === 0 ? (
              <div className="admin-empty">No reported messages or conversations found.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Reason &amp; Reporter</th>
                      <th>Flagged Snippet</th>
                      <th>Conversation Status</th>
                      <th>Report Status</th>
                      <th>Reported At</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((rep) => (
                      <tr key={rep.id}>
                        <td>
                          <strong>{rep.reason}</strong>
                          <div className="admin-muted">
                            By {rep.reporter?.name || rep.reporter?.email || 'Participant'}
                          </div>
                        </td>
                        <td className="admin-muted">
                          {(rep.message?.body || rep.message?.content)
                            ? `"${(rep.message?.body || rep.message?.content).slice(0, 70)}"`
                            : 'Conversation-level report'}
                        </td>
                        <td>
                          <StatusBadge status={rep.conversation?.status || 'Active'} size="sm" />
                        </td>
                        <td>
                          <StatusBadge status={rep.status} size="sm" />
                        </td>
                        <td>{formatDate(rep.createdAt)}</td>
                        <td className="admin-actions-cell">
                          <button
                            type="button"
                            className="btn btn--outline btn-sm"
                            onClick={() => handleInspectReportedConv(rep.id)}
                          >
                            Inspect Thread (Audited)
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {reportsPagination.totalPages > 1 && (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={reportsPage <= 1}
                  onClick={() => setReportsPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {reportsPage} of {reportsPagination.totalPages} ({reportsPagination.total} total)
                </span>
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={reportsPage >= reportsPagination.totalPages}
                  onClick={() => setReportsPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}

        {/* TAB 8: AUDIT LOGS */}
        {activeTab === 'auditLogs' && (
          <section>
            {auditLoading ? (
              <div className="admin-loading">Loading administrative audit logs…</div>
            ) : auditLogs.length === 0 ? (
              <div className="admin-empty">No audit log events recorded yet.</div>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>Administrator</th>
                      <th>Action</th>
                      <th>Target</th>
                      <th>Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td>{new Date(log.createdAt).toLocaleString()}</td>
                        <td>
                          {log.admin?.name || 'Admin'}
                          <div className="admin-muted">{log.admin?.email || ''}</div>
                        </td>
                        <td>
                          <strong>{log.action}</strong>
                        </td>
                        <td>
                          {log.targetType}
                          {log.targetId && (
                            <div className="admin-muted">{String(log.targetId).slice(0, 8)}…</div>
                          )}
                        </td>
                        <td className="admin-muted">
                          {log.details ? JSON.stringify(log.details).slice(0, 110) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {auditPagination.totalPages > 1 && (
              <div className="admin-pagination">
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={auditPage <= 1}
                  onClick={() => setAuditPage((p) => p - 1)}
                >
                  Previous
                </button>
                <span>
                  Page {auditPage} of {auditPagination.totalPages} ({auditPagination.total} total)
                </span>
                <button
                  type="button"
                  className="btn btn--outline btn-sm"
                  disabled={auditPage >= auditPagination.totalPages}
                  onClick={() => setAuditPage((p) => p + 1)}
                >
                  Next
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* CREATE USER MODAL */}
      {createUserOpen && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="admin-modal">
            <div className="admin-modal-header">
              <h2>Create Campus User Account</h2>
              <button
                type="button"
                className="btn btn--outline btn-sm"
                onClick={() => setCreateUserOpen(false)}
              >
                ✕
              </button>
            </div>
            <form className="admin-form-grid" onSubmit={handleCreateUserSubmit}>
              <div className="form-group">
                <label className="form-label">Full Name *</label>
                <input
                  type="text"
                  className="form-control"
                  value={newUserForm.name}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, name: e.target.value }))}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">Campus Email *</label>
                <input
                  type="email"
                  className="form-control"
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, email: e.target.value }))}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label">
                  Initial Password {newUserForm.sendInvite ? '(optional if sending invite)' : '(min 6 chars)'}
                </label>
                <input
                  type="password"
                  className="form-control"
                  value={newUserForm.password}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
                  disabled={newUserForm.sendInvite}
                />
              </div>
              <div className="form-group">
                <label className="form-label">Role</label>
                <select
                  className="form-select"
                  value={newUserForm.role}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, role: e.target.value }))}
                >
                  <option value="user">user</option>
                  <option value="admin">admin</option>
                </select>
              </div>
              <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.9rem' }}>
                <input
                  type="checkbox"
                  checked={newUserForm.sendInvite}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, sendInvite: e.target.checked }))}
                />
                Send Supabase email invitation instead of setting initial password
              </label>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn--outline"
                  onClick={() => setCreateUserOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn--primary" disabled={creatingUser}>
                  {creatingUser ? 'Creating…' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* INSPECT REPORT ITEM MODAL */}
      {inspectedItem && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="admin-modal">
            <div className="admin-modal-header">
              <h2>Inspect {inspectedItem.type?.toUpperCase()} Report</h2>
              <button
                type="button"
                className="btn btn--outline btn-sm"
                onClick={() => setInspectedItem(null)}
              >
                ✕
              </button>
            </div>
            {inspectedItem.imageUrl && (
              <img
                src={inspectedItem.imageUrl}
                alt={inspectedItem.title}
                style={{ width: '100%', maxHeight: '240px', objectFit: 'contain', borderRadius: '8px', marginBottom: '0.75rem' }}
              />
            )}
            <p><strong>Title:</strong> {inspectedItem.title}</p>
            <p>
              <strong>Category:</strong> {inspectedItem.category} · <strong>Status:</strong>{' '}
              <StatusBadge status={inspectedItem.status} size="sm" />
            </p>
            {(inspectedItem.brand || inspectedItem.model || inspectedItem.color) && (
              <p>
                <strong>Identifying Specs:</strong> {inspectedItem.brand || '—'} ·{' '}
                {inspectedItem.model || '—'} · {inspectedItem.color || '—'}
              </p>
            )}
            {inspectedItem.distinguishingFeatures && (
              <p><strong>Distinguishing Features:</strong> {inspectedItem.distinguishingFeatures}</p>
            )}
            <p><strong>Description:</strong> {inspectedItem.description}</p>
            <p>
              <strong>Owner:</strong> {inspectedItem.createdBy?.name} ({inspectedItem.createdBy?.email})
            </p>
            <p>
              <strong>Claims ({inspectedItem.claims?.length || 0}):</strong>{' '}
              {(inspectedItem.claims || []).map((c) => `${c.claimant?.name} [${c.status}]`).join(', ') || 'None'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '1rem' }}>
              <Link to={`/item/${inspectedItem.id}`} className="btn btn--outline btn-sm">
                Open Public Page
              </Link>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => handleDeleteReport(inspectedItem, inspectedItem.type)}
              >
                Permanently Delete Report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* INSPECT REPORTED CONVERSATION MODAL */}
      {inspectedReport && (
        <div className="admin-modal-backdrop" role="dialog" aria-modal="true">
          <div className="admin-modal">
            <div className="admin-modal-header">
              <h2>Audited Chat Moderation Inspection</h2>
              <button
                type="button"
                className="btn btn--outline btn-sm"
                onClick={() => setInspectedReport(null)}
              >
                ✕
              </button>
            </div>
            <p><strong>Reason:</strong> {inspectedReport.reason}</p>
            {(inspectedReport.messageExcerpt || inspectedReport.details) && (
              <p><strong>Excerpt / Details:</strong> {inspectedReport.messageExcerpt || inspectedReport.details}</p>
            )}
            <p>
              <strong>Participants:</strong>{' '}
              {(inspectedReport.conversation?.participants || [])
                .map((p) => `${p.user?.name || 'Member'} (${p.roleLabel})`)
                .join(' · ')}
            </p>

            <div className="admin-chat-log">
              {(inspectedReport.conversation?.messages || []).map((msg) => (
                <div
                  key={msg.id}
                  className={`admin-chat-log-msg${
                    msg.id === inspectedReport.messageId ? ' admin-chat-log-msg--flagged' : ''
                  }`}
                >
                  <div className="admin-muted">
                    <strong>{msg.sender?.name || 'Removed User'}</strong> ·{' '}
                    {new Date(msg.createdAt).toLocaleString()}
                    {msg.id === inspectedReport.messageId && ' [FLAGGED]'}
                    {msg.isHidden && ' [HIDDEN]'}
                  </div>
                  <div>{msg.content}</div>
                </div>
              ))}
            </div>

            <div className="form-group" style={{ marginBottom: '0.85rem' }}>
              <label className="form-label">Moderation Notes</label>
              <textarea
                className="form-control"
                rows={2}
                value={moderationNotes}
                onChange={(e) => setModerationNotes(e.target.value)}
                placeholder="Document moderation decision..."
              />
            </div>

            <div className="admin-actions-cell" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn--outline btn-sm"
                onClick={() => handleModerateReport(inspectedReport.id, 'Dismissed', 'none')}
              >
                Dismiss Report
              </button>
              {inspectedReport.messageId && (
                <button
                  type="button"
                  className="btn btn--primary btn-sm"
                  onClick={() =>
                    handleModerateReport(inspectedReport.id, 'ActionTaken', 'hide_message')
                  }
                >
                  Hide Flagged Message
                </button>
              )}
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() =>
                  handleModerateReport(inspectedReport.id, 'ActionTaken', 'close_conversation')
                }
              >
                Close Conversation
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

export default AdminDashboard;
