import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

/**
 * Navbar — Primary responsive top navigation bar wired to Supabase AuthContext.
 */
const Navbar = () => {
  const [menuOpen, setMenuOpen] = useState(false);
  const { isAuthenticated, profile, user, signOut } = useAuth();
  const navigate = useNavigate();

  const toggleMenu = () => setMenuOpen((prev) => !prev);
  const closeMenu = () => setMenuOpen(false);

  const handleLogout = async () => {
    closeMenu();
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

        {isAuthenticated ? (
          <div className="navbar__user-section">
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
