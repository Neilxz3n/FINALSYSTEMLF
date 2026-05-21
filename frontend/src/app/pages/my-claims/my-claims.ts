import {
  Component, OnInit, OnDestroy, Inject, PLATFORM_ID,
  ChangeDetectorRef, HostListener
} from '@angular/core';
import { isPlatformBrowser, CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-my-claims',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './my-claims.html',
  styleUrls: ['./my-claims.css'],
})
export class MyClaimsComponent implements OnInit, OnDestroy {
  private isBrowser: boolean;
  private pollInterval: any;
  private claimsSub?: any;
  private refreshSub?: any;

  constructor(
    private router: Router,
    private apiService: ApiService,
    private authService: AuthService,
    private cdr: ChangeDetectorRef,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  welcomeName: string = '';
  profileImage: string = '';
  email: string = '';
  hideSidebar: boolean = false;
  loading: boolean = true;
  searchText: string = '';
  filterStatus: string = 'all';

  myClaims: any[] = [];
  toast: { message: string; type: 'success' | 'error' } | null = null;
  private toastTimer: any = null;

  // Cancel confirmation
  cancelTarget: any = null;
  cancelLoading: boolean = false;

  @HostListener('window:keydown', ['$event'])
  onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') this.cancelTarget = null;
  }

  ngOnInit() {
    if (!this.isBrowser) return;

    const user = this.authService.getCurrentUser();
    if (!user) { this.router.navigate(['/login']); return; }

    this.email       = user.email;
    this.welcomeName = localStorage.getItem('welcomeName') || user.name || user.email.split('@')[0];
    this.profileImage = localStorage.getItem(`profileImage_${this.email}`) || '';

    // Load from cache immediately
    this.loadFromCache();

    // Subscribe to claims BehaviorSubject
    this.claimsSub = this.apiService.claims$.subscribe((claims: any[]) => {
      if (claims && claims.length >= 0) {
        this.loading = false;
        this.myClaims = claims
          .filter((c: any) => c.reportedBy === this.email)
          .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
        this.cdr.detectChanges();
      }
    });

    this.refreshSub = this.apiService.refresh$.subscribe(() => this.cdr.detectChanges());

    // Fetch fresh data
    this.apiService.refreshClaims();

    // Poll every 15s
    this.pollInterval = setInterval(() => this.apiService.refreshClaims(), 15000);
  }

  ngOnDestroy() {
    if (this.pollInterval) clearInterval(this.pollInterval);
    if (this.claimsSub)    this.claimsSub.unsubscribe();
    if (this.refreshSub)   this.refreshSub.unsubscribe();
    if (this.toastTimer)   clearTimeout(this.toastTimer);
  }

  private loadFromCache() {
    if (!this.isBrowser) return;
    const raw = localStorage.getItem('claims');
    if (!raw) return;
    try {
      const all: any[] = JSON.parse(raw) || [];
      this.myClaims = all
        .filter((c: any) => c.reportedBy === this.email)
        .sort((a: any, b: any) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
      this.loading = false;
      setTimeout(() => this.cdr.detectChanges());
    } catch {}
  }

  get filteredClaims(): any[] {
    let result = [...this.myClaims];

    if (this.filterStatus !== 'all') {
      result = result.filter(c => (c.status || 'pending') === this.filterStatus);
    }

    if (this.searchText.trim()) {
      const s = this.searchText.toLowerCase();
      result = result.filter(c =>
        (c.name || c.item_name || '').toLowerCase().includes(s) ||
        (c.location || '').toLowerCase().includes(s) ||
        (c.status || '').toLowerCase().includes(s),
      );
    }

    return result;
  }

  // ── Stats ─────────────────────────────────────────────────────────────────
  get totalClaims()    { return this.myClaims.length; }
  get pendingCount()   { return this.myClaims.filter(c => c.status === 'pending').length; }
  get approvedCount()  { return this.myClaims.filter(c => c.status === 'approved').length; }
  get claimedCount()   { return this.myClaims.filter(c => c.status === 'claimed').length; }
  get rejectedCount()  { return this.myClaims.filter(c => c.status === 'rejected').length; }

  // ── Status helpers ────────────────────────────────────────────────────────
  getStatusLabel(status: string): string {
    const map: Record<string, string> = {
      pending:  'Pending Review',
      approved: 'Approved — Awaiting Pickup',
      claimed:  'Claimed',
      rejected: 'Rejected',
    };
    return map[status] || status;
  }

  getStatusClass(status: string): string {
    return status || 'pending';
  }

  getStatusIcon(status: string): string {
    const map: Record<string, string> = {
      pending:  'fas fa-clock',
      approved: 'fas fa-check-circle',
      claimed:  'fas fa-box-open',
      rejected: 'fas fa-times-circle',
    };
    return map[status] || 'fas fa-clock';
  }

  getStatusColor(status: string): string {
    const map: Record<string, string> = {
      pending:  'rgba(255,179,0,0.15)',
      approved: 'rgba(46,204,113,0.15)',
      claimed:  'rgba(52,152,219,0.15)',
      rejected: 'rgba(231,76,60,0.15)',
    };
    return map[status] || 'rgba(255,255,255,0.05)';
  }

  getStatusTextColor(status: string): string {
    const map: Record<string, string> = {
      pending:  '#ffb300',
      approved: '#2ecc71',
      claimed:  '#3498db',
      rejected: '#e74c3c',
    };
    return map[status] || 'white';
  }

  canCancel(claim: any): boolean {
    return claim.status === 'pending';
  }

  // ── Cancel claim ──────────────────────────────────────────────────────────
  promptCancel(claim: any) {
    this.cancelTarget = claim;
  }

  confirmCancel() {
    if (!this.cancelTarget) return;
    this.cancelLoading = true;
    const id = this.cancelTarget.id;

    this.apiService.deleteClaim(id).subscribe({
      next: (res: any) => {
        this.cancelLoading = false;
        this.cancelTarget  = null;
        // Remove from local list
        this.myClaims = this.myClaims.filter(c => c.id !== id);
        // Sync cache
        if (this.isBrowser) {
          const raw = localStorage.getItem('claims');
          if (raw) {
            const all: any[] = JSON.parse(raw).filter((c: any) => c.id !== id);
            localStorage.setItem('claims', JSON.stringify(all));
          }
        }
        this.apiService.pushClaims(
          (JSON.parse(localStorage.getItem('claims') || '[]'))
        );
        this.showToast('Claim cancelled successfully.', 'success');
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.cancelLoading = false;
        this.cancelTarget  = null;
        this.showToast(err?.error?.message || 'Failed to cancel claim.', 'error');
        this.cdr.detectChanges();
      },
    });
  }

  // ── Toast ─────────────────────────────────────────────────────────────────
  showToast(message: string, type: 'success' | 'error') {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = { message, type };
    this.toastTimer = setTimeout(() => { this.toast = null; this.cdr.detectChanges(); }, 5000);
  }

  toggleSidebar() { this.hideSidebar = !this.hideSidebar; }

  trackById(index: number, item: any) { return item.id || index; }

  logout() { this.authService.logout(); }
}
