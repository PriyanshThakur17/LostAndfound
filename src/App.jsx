import { Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import ProtectedRoute from './components/ProtectedRoute';
import Home from './pages/Home';
import Items from './pages/Items';
import ReportLost from './pages/ReportLost';
import ReportFound from './pages/ReportFound';
import ItemDetails from './pages/ItemDetails';
import MyClaims from './pages/MyClaims';
import Chats from './pages/Chats';
import AdminDashboard from './pages/AdminDashboard';
import Auth from './pages/Auth';

/**
 * App — Main layout & routing structure.
 */
const App = () => {
  return (
    <div className="app-container">
      <Navbar />

      <div className="app-content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/items" element={<Items key="all" initialType="all" />} />
          <Route path="/lost-items" element={<Items key="lost" initialType="lost" />} />
          <Route path="/found-items" element={<Items key="found" initialType="found" />} />
          <Route
            path="/report-lost"
            element={
              <ProtectedRoute>
                <ReportLost />
              </ProtectedRoute>
            }
          />
          <Route
            path="/report-found"
            element={
              <ProtectedRoute>
                <ReportFound />
              </ProtectedRoute>
            }
          />
          <Route
            path="/my-claims"
            element={
              <ProtectedRoute>
                <MyClaims />
              </ProtectedRoute>
            }
          />
          <Route
            path="/chats"
            element={
              <ProtectedRoute>
                <Chats />
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat/:id"
            element={
              <ProtectedRoute>
                <Chats />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute requireAdmin>
                <AdminDashboard />
              </ProtectedRoute>
            }
          />
          <Route path="/item/:id" element={<ItemDetails />} />
          <Route path="/login" element={<Auth defaultMode="login" />} />
          <Route path="/register" element={<Auth defaultMode="register" />} />
          <Route path="/forgot-password" element={<Auth defaultMode="forgot-password" />} />
          <Route path="/reset-password" element={<Auth defaultMode="reset-password" />} />
          <Route path="/auth/confirm" element={<Auth defaultMode="confirm" />} />
          <Route path="*" element={<Items key="fallback" initialType="all" />} />
        </Routes>
      </div>

      <Footer />
    </div>
  );
};

export default App;
