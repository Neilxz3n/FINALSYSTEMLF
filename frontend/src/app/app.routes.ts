import { Routes } from '@angular/router';

import { Login } from './pages/login/login';
import { Register } from './pages/register/register';
import { UserComponent } from './pages/user/user';
import { ReportItemsComponent } from './pages/report-items/report-items';
import { MyClaimsComponent } from './pages/my-claims/my-claims';
import { AdminDashboardComponent } from './pages/admin-dashboard/admin-dashboard';
import { SettingsComponent } from './pages/settings/settings';
import { ResetPasswordComponent } from './pages/reset-password/reset-password';

export const routes: Routes = [
  // DEFAULT
  { path: '', redirectTo: 'login', pathMatch: 'full' },

  // AUTH
  { path: 'login', component: Login },
  { path: 'register', component: Register },
  { path: 'reset-password', component: ResetPasswordComponent },

  // USER
  { path: 'dashboard', component: UserComponent },
  { path: 'user', component: UserComponent },
  { path: 'report-items', component: ReportItemsComponent },
  { path: 'my-claims', component: MyClaimsComponent },
  { path: 'settings', component: SettingsComponent },

  // ADMIN
  { path: 'admin', component: AdminDashboardComponent },

  // CATCH-ALL
  { path: '**', redirectTo: 'login' },
];
