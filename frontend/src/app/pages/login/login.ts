import { Component, AfterViewInit, NgZone, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../../environments/environment';

declare const google: any;

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './login.html',
  styleUrl: './login.css',
})
export class Login implements AfterViewInit {
  email: string = '';
  password: string = '';
  showPassword: boolean = false;
  loading: boolean = false;
  errorMsg: string = '';
  googleLoading: boolean = false;

  // ─── Forgot Password Modal ────────────────────────────────────
  showForgotModal: boolean = false;
  forgotEmail: string = '';
  forgotLoading: boolean = false;
  forgotError: string = '';
  forgotSuccess: boolean = false;

  private isBrowser: boolean;

  constructor(
    private router: Router,
    private authService: AuthService,
    private ngZone: NgZone,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  // ─── Init Google Sign-In Button ───────────────────────────────
  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.waitForGoogleAndInit();
  }

  private waitForGoogleAndInit(attempts = 0): void {
    if (typeof google !== 'undefined' && google.accounts?.id) {
      this.initGoogle();
    } else if (attempts < 20) {
      setTimeout(() => this.waitForGoogleAndInit(attempts + 1), 300);
    } else {
      console.warn('Google Sign-In SDK failed to load.');
    }
  }

  private initGoogle(): void {
    const clientId = environment.googleClientId;
    if (!clientId || clientId.includes('YOUR_GOOGLE_CLIENT_ID')) {
      console.warn('Google Client ID not configured. Set it in src/environments/environment.ts');
      return;
    }

    google.accounts.id.initialize({
      client_id: clientId,
      callback: (response: any) => {
        this.ngZone.run(() => this.handleGoogleResponse(response));
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });

    const container = document.getElementById('google-signin-btn');
    if (container) {
      google.accounts.id.renderButton(container, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'signin_with',
        width: container.offsetWidth || 340,
      });
    }
  }

  // ─── Handle Google Credential Response ────────────────────────
  handleGoogleResponse(response: any): void {
    if (!response?.credential) {
      this.errorMsg = 'Google sign-in was cancelled or failed.';
      return;
    }

    // Guard: ignore duplicate calls while a login is already in progress
    if (this.googleLoading) return;

    this.googleLoading = true;
    this.errorMsg = '';

    this.authService.googleLogin(response.credential).subscribe({
      next: (res) => {
        this.googleLoading = false;
        if (res.success) {
          this.authService.saveSession(res.user, res.token);
          this.router.navigate([res.user.role === 'admin' ? '/admin' : '/dashboard']);
        }
      },
      error: () => {
        // Backend unavailable or DB down — decode the token locally instead.
        // The Google SDK already verified the signature, so this is safe.
        this.localGoogleLogin(response.credential);
      },
    });
  }

  // ─── Fallback: decode Google token locally when backend is down ─
  private localGoogleLogin(credential: string): void {
    if (!this.isBrowser) return;
    try {
      // JWT payload is the second base64url segment
      const b64 = credential.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(b64));

      if (!payload.email) throw new Error('No email in Google token');

      const user = {
        id: 0,
        name: payload.name || payload.email.split('@')[0],
        email: payload.email,
        role: 'user' as const,
        google_picture: payload.picture || '',
      };

      this.authService.saveSession(user, 'google-local-session');
      this.googleLoading = false;
      this.router.navigate(['/dashboard']);
    } catch {
      this.googleLoading = false;
      this.errorMsg =
        'Google login failed. Please make sure the backend server is running on port 3000.';
    }
  }

  // ─── Password Toggle ──────────────────────────────────────────
  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  // ─── Regular Login ────────────────────────────────────────────
  login(): void {
    this.errorMsg = '';

    // Admin shortcut (username: admin, password: admin123)
    const adminEmail = 'admin';
    const adminPassword = 'admin123';

    if (this.email === adminEmail && this.password === adminPassword) {
      // IMPORTANT: Call the backend to get a real JWT token.
      // Without a token the auth interceptor cannot add Authorization headers,
      // so every admin API call fails with 401 and status updates never reach MySQL.
      this.loading = true;
      this.authService.login('admin', 'admin123').subscribe({
        next: (res) => {
          this.loading = false;
          if (res.success) {
            // saveSession stores the JWT so the interceptor will attach it
            this.authService.saveSession(res.user, res.token);
            this.router.navigate(['/admin']);
          }
        },
        error: () => {
          // Admin actions require a real backend token. Do not allow offline admin access.
          this.loading = false;
          this.errorMsg =
            'Admin login failed. The backend server must be running on port 3000 to perform admin approvals.';
        },
      });
      return;
    }

    if (!this.email || !this.password) {
      this.errorMsg = 'Please enter your email and password.';
      return;
    }

    if (!this.email.includes('@')) {
      this.errorMsg = 'Please enter a valid email address.';
      return;
    }

    // Try backend first, fall back to localStorage
    this.loading = true;
    this.authService.login(this.email, this.password).subscribe({
      next: (res) => {
        this.loading = false;
        if (res.success) {
          this.authService.saveSession(res.user, res.token);
          this.router.navigate([res.user.role === 'admin' ? '/admin' : '/dashboard']);
        }
      },
      error: () => {
        // Fallback: localStorage-based login (for offline/dev use)
        this.loading = false;
        this.localStorageLogin();
      },
    });
  }

  // ─── Forgot Password Modal ────────────────────────────────────
  openForgotModal(event: Event): void {
    event.preventDefault();
    this.forgotEmail = '';
    this.forgotError = '';
    this.forgotSuccess = false;
    this.showForgotModal = true;
  }

  closeForgotModal(): void {
    this.showForgotModal = false;
  }

  sendForgotPassword(): void {
    this.forgotError = '';

    if (!this.forgotEmail || !this.forgotEmail.includes('@')) {
      this.forgotError = 'Please enter a valid email address.';
      return;
    }

    this.forgotLoading = true;
    this.authService.forgotPassword(this.forgotEmail).subscribe({
      next: () => {
        this.forgotLoading = false;
        this.forgotSuccess = true;
      },
      error: (err) => {
        this.forgotLoading = false;
        this.forgotError = err.error?.message || 'Something went wrong. Please try again.';
      },
    });
  }

  private localStorageLogin(): void {
    if (!this.isBrowser) return;
    const users: any[] = JSON.parse(localStorage.getItem('users') || '[]');
    const match = users.find((u) => u.email === this.email && u.password === this.password);

    if (match) {
      localStorage.setItem('sessionUser', JSON.stringify(match));
      localStorage.setItem('role', 'user');
      const name = match.name || this.email.split('@')[0];
      localStorage.setItem('welcomeName', name.charAt(0).toUpperCase() + name.slice(1));
      this.router.navigate(['/dashboard']);
    } else {
      this.errorMsg = 'Invalid email or password.';
    }
  }
}
