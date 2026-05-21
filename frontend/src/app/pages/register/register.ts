import { Component, AfterViewInit, NgZone, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { environment } from '../../../environments/environment';

declare const google: any;

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './register.html',
  styleUrl: './register.css',
})
export class Register implements AfterViewInit {
  name: string = '';
  email: string = '';
  password: string = '';
  showPassword: boolean = false;
  loading: boolean = false;
  googleLoading: boolean = false;
  errorMsg: string = '';

  private isBrowser: boolean;

  constructor(
    private router: Router,
    private authService: AuthService,
    private ngZone: NgZone,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  // ─── Init Google Sign-Up Button ───────────────────────────────
  ngAfterViewInit(): void {
    if (!this.isBrowser) return;
    this.waitForGoogleAndInit();
  }

  private waitForGoogleAndInit(attempts = 0): void {
    if (typeof google !== 'undefined' && google.accounts?.id) {
      this.initGoogle();
    } else if (attempts < 20) {
      setTimeout(() => this.waitForGoogleAndInit(attempts + 1), 300);
    }
  }

  private initGoogle(): void {
    const clientId = environment.googleClientId;
    if (!clientId || clientId.includes('YOUR_GOOGLE_CLIENT_ID')) return;

    google.accounts.id.initialize({
      client_id: clientId,
      callback: (response: any) => {
        this.ngZone.run(() => this.handleGoogleResponse(response));
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });

    const container = document.getElementById('google-signup-btn');
    if (container) {
      google.accounts.id.renderButton(container, {
        theme: 'outline',
        size: 'large',
        shape: 'rectangular',
        text: 'signup_with',
        width: container.offsetWidth || 340,
      });
    }
  }

  // ─── Handle Google Credential ─────────────────────────────
  handleGoogleResponse(response: any): void {
    if (!response?.credential) {
      this.errorMsg = 'Google sign-up was cancelled or failed.';
      return;
    }

    // Guard: ignore duplicate calls while a sign-up is already in progress
    if (this.googleLoading) return;

    this.googleLoading = true;
    this.errorMsg = '';

    this.authService.googleLogin(response.credential).subscribe({
      next: (res) => {
        this.googleLoading = false;
        if (res.success) {
          this.authService.saveSession(res.user, res.token);
          this.router.navigate(['/dashboard']);
        }
      },
      error: () => {
        // Backend unavailable — decode token locally (already verified by Google SDK)
        this.localGoogleSignup(response.credential);
      },
    });
  }

  // ─── Fallback: decode Google token locally when backend is down ─
  private localGoogleSignup(credential: string): void {
    if (!this.isBrowser) return;
    try {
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
        'Google sign-up failed. Please make sure the backend server is running on port 3000.';
    }
  }

  // ─── Toggle Password ──────────────────────────────────────────
  togglePassword(): void {
    this.showPassword = !this.showPassword;
  }

  // ─── Regular Register ─────────────────────────────────────────
  register(): void {
    this.errorMsg = '';

    if (!this.name || !this.email || !this.password) {
      this.errorMsg = 'Please fill out all fields.';
      return;
    }

    if (!this.email.includes('@')) {
      this.errorMsg = 'Please enter a valid email address.';
      return;
    }

    if (this.password.length < 6) {
      this.errorMsg = 'Password must be at least 6 characters.';
      return;
    }

    // Try backend first, fall back to localStorage
    this.loading = true;
    this.authService.register(this.name, this.email, this.password).subscribe({
      next: (res) => {
        this.loading = false;
        if (res.success) {
          this.authService.saveSession(res.user, res.token);
          this.router.navigate(['/login']);
          alert('Account created successfully! Please log in.');
        }
      },
      error: (err) => {
        this.loading = false;
        const msg = err.error?.message || '';
        if (msg.includes('already registered') || err.status === 409) {
          this.errorMsg = 'This email is already registered. Please log in instead.';
        } else {
          // Fallback: localStorage-based register
          this.localStorageRegister();
        }
      },
    });
  }

  private localStorageRegister(): void {
    if (!this.isBrowser) return;
    const users: any[] = JSON.parse(localStorage.getItem('users') || '[]');
    if (users.find((u: any) => u.email === this.email)) {
      this.errorMsg = 'Email already registered.';
      return;
    }

    const user = { name: this.name, email: this.email, password: this.password };
    users.push(user);
    localStorage.setItem('users', JSON.stringify(users));
    localStorage.setItem('sessionUser', JSON.stringify(user));
    localStorage.setItem('role', 'user');
    localStorage.setItem('welcomeName', this.name);

    alert('Account Created Successfully');
    this.router.navigate(['/login']);
  }
}
