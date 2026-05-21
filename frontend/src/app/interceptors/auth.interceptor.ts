import { HttpInterceptorFn } from '@angular/common/http';
import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

/**
 * Automatically attaches the JWT Bearer token to every outgoing HTTP request.
 * This is required for all protected backend routes that use verifyToken middleware.
 * Skips attachment if there is no token (public routes like login/register).
 * Also skips during SSR (Node.js) where localStorage is not available.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const platformId = inject(PLATFORM_ID);
  if (!isPlatformBrowser(platformId)) {
    return next(req);
  }

  const token = localStorage.getItem('token');

  // Skip tokens that are local-only fallbacks (not real JWTs)
  const isRealToken = token &&
    !token.includes('google-local-session') &&
    !token.includes('google-offline-token') &&
    token.split('.').length === 3;

  if (isRealToken) {
    const cloned = req.clone({
      headers: req.headers.set('Authorization', `Bearer ${token}`)
    });
    return next(cloned);
  }

  return next(req);
};
