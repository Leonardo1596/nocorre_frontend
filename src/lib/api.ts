import axios from 'axios';

const api = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'https://nocorre-backend-ob6p.onrender.com',
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = typeof window !== 'undefined' ? localStorage.getItem('nocorre_token') : null;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      const isAccountDeletionRequest =
        error.config?.method?.toLowerCase() === 'delete' &&
        /(?:^|\/)auth\/account\/?(?:\?.*)?$/.test(requestUrl);
      const isIncorrectDeletionPassword =
        isAccountDeletionRequest && error.response?.data?.message === 'Invalid password';

      // This endpoint also uses 401 for an incorrect password. Keep the
      // session active so the dialog can show the error and allow a retry.
      if (isIncorrectDeletionPassword) {
        return Promise.reject(error);
      }

      if (typeof window !== 'undefined') {
        localStorage.removeItem('nocorre_token');
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default api;
