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

export default api;
