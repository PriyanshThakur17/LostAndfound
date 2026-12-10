// =============================================================================
// Campus Lost & Found Registry — Shared Axios API Client
// Author: Parth | Roll Number: 2410998556
// =============================================================================
// Consolidated single API client for the entire frontend.
// Automatically attaches the active Supabase access token on outgoing requests
// and handles expired sessions cleanly.
// =============================================================================

import axios from 'axios';
import { supabase } from '../lib/supabase';

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim().replace(/\/$/, '');
const API_BASE_URL = rawApiUrl
  ? rawApiUrl.endsWith('/api')
    ? rawApiUrl
    : `${rawApiUrl}/api`
  : '/api';

export const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15000,
});

// Request interceptor: attach current Supabase JWT access token
api.interceptors.request.use(
  async (config) => {
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const token = data?.session?.access_token;
      if (token && !config.headers.Authorization) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: normalize errors and handle expired sessions cleanly
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    if (status === 401 && supabase && error.config?.headers?.Authorization) {
      await supabase.auth.signOut().catch(() => {});
    }

    const message =
      error.response?.data?.message ||
      error.response?.data?.error ||
      error.message ||
      'An unexpected network error occurred. Please try again.';

    const normalized = new Error(message);
    normalized.status = status;
    return Promise.reject(normalized);
  }
);

// =============================================================================
// Auth & Profile API (Parth)
// =============================================================================

export const registerUser = async (data) => {
  const response = await api.post('/auth/register', data);
  return response.data;
};

export const loginUser = async (data) => {
  const response = await api.post('/auth/login', data);
  return response.data;
};

export const requestLoginOtpApi = async (email) => {
  const response = await api.post('/auth/otp/send', { email });
  return response.data;
};

export const verifyLoginOtpApi = async ({ email, token, type = 'email' }) => {
  const response = await api.post('/auth/otp/verify', { email, token, type });
  return response.data;
};

export const syncProfileApi = async () => {
  const response = await api.post('/auth/sync-profile');
  return response.data?.data?.profile || null;
};

export const fetchMe = async () => {
  const response = await api.get('/auth/me');
  return response.data?.data?.profile || null;
};

export const updateMyProfile = async (updates) => {
  const response = await api.patch('/auth/me', updates);
  return response.data?.data?.profile || null;
};

export const requestForgotPassword = async (email) => {
  const response = await api.post('/auth/forgot-password', { email });
  return response.data;
};

export const logoutUser = async () => {
  const response = await api.post('/auth/logout');
  return response.data;
};

export const fetchHealth = async () => {
  const response = await api.get('/health');
  return response.data;
};

// =============================================================================
// Items, Claims & Notifications API (Pukhraj — Member 2)
// =============================================================================

function buildItemQueryParams(params = {}) {
  const cleanParams = {};
  if (params.type && params.type !== 'all') cleanParams.type = params.type;
  if (params.category && params.category !== 'all') cleanParams.category = params.category;
  if (params.location && params.location !== 'all') cleanParams.location = params.location;
  if (params.status && params.status !== 'all') cleanParams.status = params.status;

  const searchQuery = params.search || params.q;
  if (searchQuery && searchQuery.trim() !== '') {
    cleanParams.search = searchQuery.trim();
  }
  if (params.sort) cleanParams.sort = params.sort;
  if (params.page) cleanParams.page = params.page;
  if (params.limit) cleanParams.limit = params.limit;

  return cleanParams;
}

export const getItemsPaginated = async (params = {}) => {
  const cleanParams = buildItemQueryParams(params);
  const response = await api.get('/items', { params: cleanParams });
  return {
    items: response.data?.data || [],
    pagination: response.data?.pagination || {
      page: 1,
      limit: 24,
      total: (response.data?.data || []).length,
      totalPages: 1,
    },
  };
};

export const getItems = async (params = {}) => {
  const { items } = await getItemsPaginated(params);
  return items;
};

export const getItemById = async (id) => {
  if (!id) throw new Error('Item ID is required.');
  const response = await api.get(`/items/${id}`);
  return response.data?.data || response.data?.item || response.data || null;
};

export const createItem = async (itemData) => {
  const isFormData = typeof FormData !== 'undefined' && itemData instanceof FormData;
  const config = isFormData ? { headers: { 'Content-Type': undefined } } : {};
  const response = await api.post('/items', itemData, config);
  return response.data?.data || response.data || null;
};

export const updateItem = async (id, itemData) => {
  if (!id) throw new Error('Item ID is required.');
  const isFormData = typeof FormData !== 'undefined' && itemData instanceof FormData;
  const config = isFormData ? { headers: { 'Content-Type': undefined } } : {};
  const response = await api.patch(`/items/${id}`, itemData, config);
  return response.data?.data || response.data || null;
};

export const deleteItem = async (id) => {
  if (!id) throw new Error('Item ID is required.');
  const response = await api.delete(`/items/${id}`);
  return response.data;
};

export const createClaim = async (claimData) => {
  if (!claimData?.itemId) throw new Error('itemId is required to submit a claim.');
  const response = await api.post('/claims', claimData);
  return response.data;
};

export const getMyClaims = async () => {
  const response = await api.get('/claims/mine');
  return response.data?.data || [];
};

export const getItemClaims = async (itemId) => {
  const response = await api.get(`/items/${itemId}/claims`);
  return response.data?.data || response.data?.claims || [];
};

export const updateClaimStatus = async (claimId, data) => {
  const response = await api.patch(`/claims/${claimId}`, data);
  return response.data;
};

export const getNotifications = async (params = {}) => {
  const response = await api.get('/notifications', { params });
  return response.data?.data || { notifications: [], unreadCount: 0, total: 0 };
};

export const markNotificationRead = async (notificationId, isRead = true) => {
  const response = await api.patch(`/notifications/${notificationId}`, { isRead });
  return response.data?.data || null;
};

export const markAllNotificationsRead = async () => {
  const response = await api.patch('/notifications/read-all');
  return response.data;
};

// =============================================================================
// Gemini AI & Admin Dashboard API (Asnsh — Member 3)
// =============================================================================

export const classifyItemImageApi = async (file) => {
  if (!file) throw new Error('Image file is required.');
  const formData = new FormData();
  formData.append('image', file);
  const response = await api.post('/ai/classify', formData, {
    headers: { 'Content-Type': undefined },
    timeout: 25000,
  });
  return response.data?.data || null;
};

export const runAiMatchApi = async (itemId) => {
  const response = await api.post(`/ai/match/${itemId}`);
  return response.data?.data || null;
};

export const getItemMatchesApi = async (itemId) => {
  const response = await api.get(`/ai/matches/${itemId}`);
  return response.data?.data || [];
};

export const getAdminStats = async () => {
  const response = await api.get('/admin/stats');
  return response.data?.data || null;
};

export const getAdminItems = async (params = {}) => {
  const response = await api.get('/admin/items', { params });
  return {
    items: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export const getAdminClaims = async (params = {}) => {
  const response = await api.get('/admin/claims', { params });
  return {
    claims: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export const getAdminUsers = async (params = {}) => {
  const response = await api.get('/admin/users', { params });
  return {
    users: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export const updateAdminUserRole = async (userId, role) => {
  const response = await api.patch(`/admin/users/${userId}/role`, { role });
  return response.data;
};

export const getAdminMatches = async (params = {}) => {
  const response = await api.get('/admin/matches', { params });
  return {
    matches: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export const updateAdminMatchStatus = async (matchId, matchStatus) => {
  const response = await api.patch(`/admin/matches/${matchId}`, { matchStatus });
  return response.data;
};

// =============================================================================
// Private In-App Chat API (Matched Students Only)
// =============================================================================

export const listMyChatsApi = async () => {
  const response = await api.get('/chats');
  return response.data?.data || { conversations: [], totalUnread: 0 };
};

export const getChatByIdApi = async (conversationId) => {
  const response = await api.get(`/chats/${conversationId}`);
  return response.data?.data || null;
};

export const sendChatMessageApi = async (conversationId, content) => {
  const response = await api.post(`/chats/${conversationId}/messages`, { content });
  return response.data?.data || null;
};

export const markChatReadApi = async (conversationId) => {
  const response = await api.patch(`/chats/${conversationId}/read`);
  return response.data?.data || null;
};

export const resolveChatApi = async (conversationId, markItemReturned = false) => {
  const response = await api.patch(`/chats/${conversationId}/resolve`, { markItemReturned });
  return response.data;
};

export const toggleBlockChatApi = async (conversationId, blocked) => {
  const response = await api.patch(`/chats/${conversationId}/block`, { blocked });
  return response.data;
};

export const reportChatMessageApi = async (conversationId, payload) => {
  const response = await api.post(`/chats/${conversationId}/report`, payload);
  return response.data;
};

// =============================================================================
// Admin User, Report, Chat Moderation & Audit Log APIs
// =============================================================================

export const getAdminItemByIdApi = async (itemId) => {
  const response = await api.get(`/admin/items/${itemId}`);
  return response.data?.data || null;
};

export const updateAdminItemStatusApi = async (itemId, status, reason = '') => {
  const response = await api.patch(`/admin/items/${itemId}/status`, { status, reason });
  return response.data;
};

export const deleteAdminItemApi = async (itemId, reason = '') => {
  const response = await api.delete(`/admin/items/${itemId}`, { data: { reason } });
  return response.data;
};

export const createAdminUserApi = async (payload) => {
  const response = await api.post('/admin/users', payload);
  return response.data;
};

export const updateAdminUserStatusApi = async (userId, isActive) => {
  const response = await api.patch(`/admin/users/${userId}/status`, { isActive });
  return response.data;
};

export const deleteAdminUserApi = async (userId) => {
  const response = await api.delete(`/admin/users/${userId}`);
  return response.data;
};

export const getAdminDeletionJobsApi = async () => {
  const response = await api.get('/admin/deletion-jobs');
  return response.data?.data || [];
};

export const retryAdminDeletionJobApi = async (jobId) => {
  const response = await api.post(`/admin/deletion-jobs/${jobId}/retry`);
  return response.data;
};

export const getAdminReportsApi = async (params = {}) => {
  const response = await api.get('/admin/reports', { params });
  return {
    reports: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export const getReportedConversationApi = async (reportId) => {
  const response = await api.get(`/admin/reports/${reportId}/conversation`);
  return response.data?.data || null;
};

export const moderateAdminReportApi = async (reportId, payload) => {
  const response = await api.patch(`/admin/reports/${reportId}`, payload);
  return response.data;
};

export const getAdminAuditLogsApi = async (params = {}) => {
  const response = await api.get('/admin/audit-logs', { params });
  return {
    logs: response.data?.data || [],
    pagination: response.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
  };
};

export default api;
