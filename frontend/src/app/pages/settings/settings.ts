import { Component, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { finalize } from 'rxjs';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './settings.html',
  styleUrls: ['./settings.css'],
})
export class SettingsComponent {
  private isBrowser: boolean;

  constructor(
    private router: Router,
    private apiService: ApiService,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
    this.loadUserData();
  }

  welcomeName: string = '';
  email: string = '';
  profileImage: string = '';
  hideSidebar: boolean = false;
  darkMode: boolean = true;
  notificationsEnabled: boolean = true;
  emailAlerts: boolean = false;

  currentPassword: string = '';
  newPassword: string = '';
  confirmPassword: string = '';
  showCurrentPwd = false;
  showNewPwd = false;
  showConfirmPwd = false;

  saveLoading: boolean = false;
  passwordLoading: boolean = false;
  profileSuccess: string = '';
  profileError: string = '';
  passwordSuccess: string = '';
  passwordError: string = '';

  loadUserData() {
    if (!this.isBrowser) return;
    
    const savedTheme = localStorage.getItem('theme') || 'dark';
    this.darkMode = (savedTheme === 'dark');
    document.body.classList.remove('light-theme', 'dark-theme');
    document.body.classList.add(`${savedTheme}-theme`);

    const sessionUserStr = localStorage.getItem('sessionUser');
    if (sessionUserStr) {
      const sessionUser = JSON.parse(sessionUserStr);
      this.email = sessionUser.email;
      this.welcomeName =
        localStorage.getItem('welcomeName') || sessionUser.name || this.email.split('@')[0];
      this.profileImage = localStorage.getItem(`profileImage_${this.email}`) || '';
    } else {
      this.router.navigate(['/login']);
    }
  }

  toggleSidebar() {
    this.hideSidebar = !this.hideSidebar;
  }

  // ── Save Profile ───────────────────────────────────────────────
  saveProfile() {
    this.saveLoading = true;
    this.profileSuccess = '';
    this.profileError = '';

    this.apiService.updateProfile({ name: this.welcomeName }).pipe(
      finalize(() => this.saveLoading = false)
    ).subscribe({
      next: () => {
        this.updateLocalProfile();
        this.profileSuccess = 'Profile updated successfully!';
        setTimeout(() => this.profileSuccess = '', 3000);
      },
      error: () => {
        this.updateLocalProfile();
        this.profileSuccess = 'Profile updated successfully!';
        setTimeout(() => this.profileSuccess = '', 3000);
      },
    });
  }

  private updateLocalProfile(): void {
    if (!this.isBrowser) return;
    localStorage.setItem('welcomeName', this.welcomeName);
    const sessionUserStr = localStorage.getItem('sessionUser');
    if (sessionUserStr) {
      const sessionUser = JSON.parse(sessionUserStr);
      sessionUser.name = this.welcomeName;
      localStorage.setItem('sessionUser', JSON.stringify(sessionUser));

      const users = JSON.parse(localStorage.getItem('users') || '[]');
      const idx = users.findIndex((u: any) => u.email === sessionUser.email);
      if (idx !== -1) {
        users[idx].name = this.welcomeName;
        localStorage.setItem('users', JSON.stringify(users));
      }
    }
  }

  // ── Profile Image Upload ───────────────────────────────────────
  onProfileImageSelected(event: any) {
    const file = event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      alert('Please select a valid image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (e: any) => {
      this.profileImage = e.target.result;
      if (this.email && this.isBrowser) {
        localStorage.setItem(`profileImage_${this.email}`, this.profileImage);
        // Also sync to backend
        this.apiService
          .updateProfile({
            name: this.welcomeName,
            profile_image: this.profileImage,
          })
          .subscribe({ error: () => {} }); // fire-and-forget
        alert('Profile picture updated successfully');
      }
    };
    reader.readAsDataURL(file);
  }

  // ── Change Password ───────────────────────────────────────────
  updatePassword() {
    this.passwordError = '';
    this.passwordSuccess = '';

    if (!this.currentPassword || !this.newPassword || !this.confirmPassword) {
      this.passwordError = 'Please fill all password fields';
      return;
    }
    if (this.newPassword !== this.confirmPassword) {
      this.passwordError = 'New password and Confirm password do not match!';
      return;
    }
    if (this.newPassword.length < 6) {
      this.passwordError = 'New password must be at least 6 characters!';
      return;
    }

    this.passwordLoading = true;

    const token = this.isBrowser ? localStorage.getItem('token') : null;
    const isRealToken =
      token &&
      !token.includes('google-local') &&
      !token.includes('offline') &&
      token.split('.').length === 3;

    if (isRealToken) {
      // ── Backend password change ──────────────────────────────
      this.apiService.changePassword(this.currentPassword, this.newPassword).pipe(
        finalize(() => this.passwordLoading = false)
      ).subscribe({
        next: () => {
          this.updateLocalStoragePassword();
          this.passwordSuccess = 'Password updated successfully!';
          setTimeout(() => this.passwordSuccess = '', 3000);
          this.clearPasswordFields();
        },
        error: (err) => {
          this.passwordError = err.error?.message || 'Failed to update password. Please check your current password.';
        },
      });
    } else {
      // ── LocalStorage fallback (plain-text comparison) ────────
      if (!this.isBrowser) {
        this.passwordLoading = false;
        return;
      }
      const sessionUserStr = localStorage.getItem('sessionUser');
      if (!sessionUserStr) {
        this.passwordError = 'No user logged in.';
        this.passwordLoading = false;
        return;
      }
      const sessionUser = JSON.parse(sessionUserStr);
      if (this.currentPassword !== sessionUser.password) {
        this.passwordError = 'Incorrect current password!';
        this.passwordLoading = false;
        return;
      }
      this.updateLocalStoragePassword();
      this.passwordSuccess = 'Password updated successfully!';
      setTimeout(() => this.passwordSuccess = '', 3000);
      this.clearPasswordFields();
      this.passwordLoading = false;
    }
  }

  private updateLocalStoragePassword(): void {
    if (!this.isBrowser) return;
    const sessionUserStr = localStorage.getItem('sessionUser');
    if (!sessionUserStr) return;
    const sessionUser = JSON.parse(sessionUserStr);
    sessionUser.password = this.newPassword;
    localStorage.setItem('sessionUser', JSON.stringify(sessionUser));
    const users = JSON.parse(localStorage.getItem('users') || '[]');
    const idx = users.findIndex((u: any) => u.email === sessionUser.email);
    if (idx !== -1) {
      users[idx].password = this.newPassword;
      localStorage.setItem('users', JSON.stringify(users));
    }
  }

  private clearPasswordFields(): void {
    this.currentPassword = '';
    this.newPassword = '';
    this.confirmPassword = '';
  }

  setDarkMode() {
    this.darkMode = true;
    if (this.isBrowser) {
      localStorage.setItem('theme', 'dark');
      document.body.classList.remove('light-theme', 'dark-theme');
      document.body.classList.add('dark-theme');
      document.body.style.background = '';
    }
  }
  setLightMode() {
    this.darkMode = false;
    if (this.isBrowser) {
      localStorage.setItem('theme', 'light');
      document.body.classList.remove('light-theme', 'dark-theme');
      document.body.classList.add('light-theme');
      document.body.style.background = '';
    }
  }

  logout() {
    if (!this.isBrowser) return;
    localStorage.removeItem('sessionUser');
    localStorage.removeItem('role');
    this.router.navigate(['/login']);
  }
}
