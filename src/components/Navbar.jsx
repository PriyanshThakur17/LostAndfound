import { useState, useEffect, useCallback, useRef } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
} from '../services/api';

/**
 * Navbar — Primary responsive top navigation bar wired to Supabase AuthContext
 * and persistent notifications (Member 2).
 */
const Navbar = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifLoading, setNotifLoading] = useState(false);
  const [notifError, setNotifError] = useState('');
  const notifRef = useRef(null);

  const { isAuthenticated, isAdmin, profile, user, signOut } = useAuth();
  const navigate = useNavigate();

  const toggleMenu = () => setMenuOpen((prev) => !prev);
  const closeMenu = () => setMenuOpen(false);

  const loadNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      return;
    }

    setNotifLoading(true);
    setNotifError('');
    try {
      const data = await getNotifications({ limit: 15 });
      setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
      setUnreadCount(Number(data?.unreadCount || 0));
    } catch (err) {
      setNotifError(err.message || 'Failed to load notifications.');
    } finally {
      setNotifLoading(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    let active = true;

    async function syncNotifications() {
      if (!isAuthenticated) {
        await Promise.resolve();
        if (active) {
          setNotifications([]);
          setUnreadCount(0);
        }
        return;
      }

      try {
        const data = await getNotifications({ limit: 15 });
        if (active) {
          setNotifications(Array.isArray(data?.notifications) ? data.notifications : []);
          setUnreadCount(Number(data?.unreadCount || 0));
          setNotifError('');
        }
      } catch (err) {
        if (active) {
          setNotifError(err.message || 'Failed to load notifications.');
        }
      }
    }

    syncNotifications();
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  useEffect(() => {
    if (!notifOpen) return undefined;

    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setNotifOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [notifOpen]);

  const handleToggleNotif = () => {
    const nextState = !notifOpen;
    setNotifOpen(nextState);
    if (nextState) {
      loadNotifications();
    }
  };

  const handleNotificationClick = async (notif) => {
    if (!notif.isRead) {
      try {
        await markNotificationRead(notif.id, true);
        setNotifications((prev) =>
          prev.map((n) => (n.id === notif.id ? { ...n, isRead: true } : n))
        );
        setUnreadCount((prev) => Math.max(0, prev - 1));
      } catch {
        // Ignore non-fatal mark-read failure before navigation
      }
    }

    setNotifOpen(false);
    closeMenu();
    if (notif.conversationId) {
      navigate(`/chat/${notif.conversationId}`);
      return;
    }
    const targetItemId = notif.matchedItemId || notif.itemId;
    if (targetItemId) {
      navigate(`/item/${targetItemId}`);
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setNotifError(err.message || 'Could not mark notifications as read.');
    }
  };

  const handleLogout = async () => {
    closeMenu();
    setNotifOpen(false);
    await signOut();
    navigate('/login');
  };

  const displayName = profile?.name || user?.user_metadata?.name || user?.email || 'Account';

  return (
    <nav className="navbar">
      <NavLink to="/" className="navbar__brand" onClick={closeMenu}>
        <span className="navbar__brand-icon">📦</span>
        Campus Lost &amp; Found
      </NavLink>

      <button
        className="navbar__toggle"
        onClick={toggleMenu}
        aria-label="Toggle navigation menu"
        id="nav-toggle"
      >
        {menuOpen ? '✕' : '☰'}
      </button>

      <div className={`navbar__links${menuOpen ? ' navbar__links--open' : ''}`}>
        <NavLink
          to="/"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
          end
        >
          Home
        </NavLink>
        <NavLink
          to="/lost-items"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
          id="nav-lost-items"
        >
          🔴 Lost Items
        </NavLink>
        <NavLink
          to="/found-items"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
          id="nav-found-items"
        >
          🟢 Found Items
        </NavLink>
        <NavLink
          to="/items"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
          id="nav-all-items"
        >
          🔍 All Items
        </NavLink>
        <NavLink
          to="/report-lost"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
        >
          + Report Lost
        </NavLink>
        <NavLink
          to="/report-found"
          className={({ isActive }) =>
            `navbar__link${isActive ? ' navbar__link--active' : ''}`
          }
          onClick={closeMenu}
        >
          + Report Found
        </NavLink>

        {isAuthenticated && (
          <>
            <NavLink
              to="/chats"
              className={({ isActive }) =>
                `navbar__link${isActive ? ' navbar__link--active' : ''}`
              }
              onClick={closeMenu}
              id="nav-chats"
            >
              💬 Chats
            </NavLink>
            <NavLink
              to="/my-claims"
              className={({ isActive }) =>
                `navbar__link${isActive ? ' navbar__link--active' : ''}`
              }
              onClick={closeMenu}
              id="nav-my-claims"
            >
              📋 My Claims
            </NavLink>
          </>
        )}

        {isAuthenticated && isAdmin && (
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              `navbar__link${isActive ? ' navbar__link--active' : ''}`
            }
            onClick={closeMenu}
            id="nav-admin-dashboard"
          >
            🛡️ Admin
          </NavLink>
        )}

        {isAuthenticated ? (
          <div className="navbar__user-section" style={{ position: 'relative' }}>
            {/* Notification Bell & Unread Badge */}
            <div ref={notifRef} style={{ position: 'relative' }}>
              <button
                type="button"
                className="navbar__link"
                onClick={handleToggleNotif}
                aria-label={`Notifications (${unreadCount} unread)`}
                aria-expanded={notifOpen}
                id="nav-notifications-bell"
                style={{
                  position: 'relative',
                  background: 'rgba(255, 255, 255, 0.14)',
                  border: '1px solid rgba(255, 255, 255, 0.28)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.3rem',
                }}
              >
                <span aria-hidden="true">🔔</span>
                {unreadCount > 0 && (
                  <span
                    data-testid="unread-notification-count"
                    style={{
                      backgroundColor: '#DC2626',
                      color: '#FFFFFF',
                      borderRadius: '999px',
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      padding: '0.05rem 0.42rem',
                      lineHeight: 1.3,
                    }}
                  >
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div
                  role="dialog"
                  aria-label="Notifications"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    width: 'min(360px, 90vw)',
                    maxHeight: '420px',
                    overflowY: 'auto',
                    background: '#FFFFFF',
                    color: '#0F172A',
                    borderRadius: '12px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 12px 28px rgba(15, 23, 42, 0.18)',
                    zIndex: 250,
                    padding: '0.75rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      paddingBottom: '0.5rem',
                      marginBottom: '0.5rem',
                      borderBottom: '1px solid #E2E8F0',
                    }}
                  >
                    <strong style={{ fontSize: '0.95rem', color: '#1E3A8A' }}>
                      Notifications {unreadCount > 0 ? `(${unreadCount})` : ''}
                    </strong>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#2563EB',
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Mark all read
                      </button>
                    )}
                  </div>

                  {notifLoading && (
                    <p style={{ fontSize: '0.85rem', color: '#64748B', padding: '0.75rem 0' }}>
                      Loading notifications…
                    </p>
                  )}

                  {!notifLoading && notifError && (
                    <p style={{ fontSize: '0.85rem', color: '#DC2626', padding: '0.5rem 0' }}>
                      {notifError}
                    </p>
                  )}

                  {!notifLoading && !notifError && notifications.length === 0 && (
                    <p style={{ fontSize: '0.85rem', color: '#64748B', padding: '0.75rem 0', textAlign: 'center' }}>
                      No notifications yet.
                    </p>
                  )}

                  {!notifLoading && notifications.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                      {notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => handleNotificationClick(n)}
                          style={{
                            textAlign: 'left',
                            width: '100%',
                            padding: '0.6rem 0.7rem',
                            borderRadius: '8px',
                            border: '1px solid #E2E8F0',
                            background: n.isRead ? '#FFFFFF' : '#EFF6FF',
                            cursor: 'pointer',
                            color: '#0F172A',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
                            <strong style={{ fontSize: '0.84rem', color: '#1E3A8A' }}>
                              {!n.isRead ? '● ' : ''}
                              {n.title}
                            </strong>
                          </div>
                          <p style={{ fontSize: '0.8rem', color: '#475569', margin: '0.2rem 0 0' }}>
                            {n.message}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <span className="navbar__user-label" title={profile?.email || user?.email}>
              👤 {displayName}
            </span>
            <button
              type="button"
              className="navbar__link navbar__link--logout"
              onClick={handleLogout}
              aria-label="Sign out"
            >
              Sign Out
            </button>
          </div>
        ) : (
          <div className="navbar__auth-group" style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
            <NavLink
              to="/login"
              className={({ isActive }) =>
                `navbar__link navbar__link--login${isActive ? ' navbar__link--active' : ''}`
              }
              onClick={closeMenu}
              id="nav-login"
            >
              Sign In
            </NavLink>
            <NavLink
              to="/register"
              className={({ isActive }) =>
                `navbar__link navbar__link--register${isActive ? ' navbar__link--active' : ''}`
              }
              onClick={closeMenu}
              id="nav-register"
              style={{ backgroundColor: 'rgba(255, 255, 255, 0.2)', fontWeight: '700' }}
            >
              ✨ Register
            </NavLink>
          </div>
        )}
      </div>
    </nav>
  );
};

export default Navbar;
