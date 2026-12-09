// =============================================================================
// Campus Lost & Found Registry — Protected Route Guard
// Author: Parth | Roll Number: 2410998556
// =============================================================================

import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/useAuth';

export function ProtectedRoute({ children, requireAdmin = false }) {
  const { isAuthenticated, isAdmin, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <main className="page">
        <div className="loading-card">
          <div className="loading-spinner" aria-label="Verifying session…" />
          <p>Verifying session…</p>
        </div>
      </main>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (requireAdmin && !isAdmin) {
    return (
      <main className="page">
        <div className="not-found-card">
          <div className="not-found-icon">🚫</div>
          <h2 className="not-found-title">Access Denied</h2>
          <p className="not-found-message">
            You do not have administrator permissions to view this page.
          </p>
        </div>
      </main>
    );
  }

  return children;
}

export default ProtectedRoute;
