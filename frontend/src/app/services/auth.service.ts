import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'user' | 'admin';
  google_picture?: string;
  profile_image?: string;
}

export interface AuthResponse {
  success: boolean;
  token: string;
  user: AuthUser;
  message?: string;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private apiUrl = environment.apiUrl;
  private isBrowser: boolean;

  constructor(
    private http: HttpClient,
    private router: Router,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  // ─── Google OAuth ─────────────────────────────────────────────
  googleLogin(idToken: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/auth/google`, { idToken });
  }

  // ─── Regular Login / Register ────────────────────────────────
  login(email: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/auth/login`, { email, password });
  }

  register(name: string, email: string, password: string): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.apiUrl}/auth/register`, { name, email, password });
  }

  forgotPassword(email: string): Observable<{ success: boolean; message: string }> {
    return this.http.post<{ success: boolean; message: string }>(
      `${this.apiUrl}/auth/forgot-password`,
      { email },
    );
  }

  resetPassword(
    token: string,
    newPassword: string,
  ): Observable<{ success: boolean; message: string }> {
    return this.http.post<{ success: boolean; message: string }>(
      `${this.apiUrl}/auth/reset-password`,
      { token, newPassword },
    );
  }

  // ─── Session Management ───────────────────────────────────────
  saveSession(user: AuthUser, token: string): void {
    if (!this.isBrowser) return;
    localStorage.setItem('sessionUser', JSON.stringify(user));
    localStorage.setItem('role', user.role);
    localStorage.setItem('token', token);

    // Clear stale cached data so fresh data loads from the API
    localStorage.removeItem('reports');
    localStorage.removeItem('claims');
    localStorage.removeItem('notifications');

    // Set welcome name — capitalize first letter
    const welcomeName = user.name
      ? user.name.charAt(0).toUpperCase() + user.name.slice(1)
      : user.email.split('@')[0];
    localStorage.setItem('welcomeName', welcomeName);

    // Store profile picture (Google or uploaded)
    const picture = user.google_picture || user.profile_image;
    if (picture) {
      localStorage.setItem(`profileImage_${user.email}`, picture);
    }

    // ── Upsert into 'users' list so the Admin panel always sees this user ──
    this.upsertUserInLocalList(user);
  }


  // Keeps the localStorage 'users' array in sync with whoever just logged in.
  // This covers Google logins, backend logins, and any future auth method.
  private upsertUserInLocalList(user: AuthUser): void {
    if (!this.isBrowser) return;
    // Admins must not appear in the regular users list
    if (user.role === 'admin') return;

    const users: any[] = JSON.parse(localStorage.getItem('users') || '[]');
    const idx = users.findIndex((u: any) => u.email === user.email);

    const record = {
      name: user.name || user.email.split('@')[0],
      email: user.email,
      role: user.role || 'user',
      // preserve any password already stored — Google users have none
      password: idx !== -1 ? users[idx].password || '' : '',
      // store picture so admin can show avatars
      picture: user.google_picture || user.profile_image || '',
      // 'google' when signed in via Google OAuth, 'email' otherwise
      // This is the canonical source for the Type badge in the admin panel.
      provider: user.google_picture ? 'google' : 'email',
    };

    if (idx !== -1) {
      users[idx] = { ...users[idx], ...record };
    } else {
      users.push(record);
    }

    localStorage.setItem('users', JSON.stringify(users));

    // Fire a storage event so any open admin tab refreshes its user list instantly
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'users',
        newValue: JSON.stringify(users),
      }),
    );
  }

  getToken(): string | null {
    if (!this.isBrowser) return null;
    return localStorage.getItem('token');
  }

  getCurrentUser(): AuthUser | null {
    if (!this.isBrowser) return null;
    const raw = localStorage.getItem('sessionUser');
    return raw ? JSON.parse(raw) : null;
  }

  isLoggedIn(): boolean {
    if (!this.isBrowser) return false;
    return !!this.getToken() || !!localStorage.getItem('sessionUser');
  }

  isAdmin(): boolean {
    if (!this.isBrowser) return false;
    return localStorage.getItem('role') === 'admin';
  }

  logout(): void {
    if (!this.isBrowser) return;
    localStorage.removeItem('sessionUser');
    localStorage.removeItem('role');
    localStorage.removeItem('token');
    localStorage.removeItem('welcomeName');
    this.router.navigate(['/login']);
  }
}
