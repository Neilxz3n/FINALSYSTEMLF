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
  selector: 'app-user',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './user.html',
  styleUrls: ['./user.css'],
})
export class UserComponent implements OnInit, OnDestroy {
  private isBrowser: boolean;
  private pollInterval: any;
  private refreshSub?: any;
  private reportsSub?: any;
  private claimsSub?: any;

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
  email: string = '';
  profileImage: string = '';
  loading: boolean = true;
  viewMode: string = 'grid';
  filterType: string = 'all';
  locationFilter: string = 'all';
  hideSidebar: boolean = false;

  stats = {
    totalReports: 0,
    pendingClaims: 0,
    foundMatches: 0,
  };

  filteredItems: any[] = [];
  allActivity: any[] = [];
  myReports: any[] = [];
  myClaims: any[] = [];

  // ─── Claim Modal State ────────────────────────────────────────────────────
  claimModalOpen: boolean = false;
  claimModalItem: any = null;
  claimForm = {
    proof_description: '',
    contact_number: '',
    proof_image: '',
  };
  proofImageFile: File | null = null;
  claimSubmitting: boolean = false;
  claimError: string = '';
  claimSuccess: boolean = false;

  // Toast
  toast: { message: string; type: 'success' | 'error' } | null = null;
  private toastTimer: any = null;

  // ─── Keyboard listener ────────────────────────────────────────────────────
  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape' && this.claimModalOpen) {
      this.closeClaimModal();
    }
  }

  ngOnInit() {
    if (!this.isBrowser) return;

    const sessionUser = this.authService.getCurrentUser();
    if (!sessionUser) {
      this.router.navigate(['/login']);
      return;
    }

    this.email      = sessionUser.email;
    this.welcomeName = localStorage.getItem('welcomeName') || sessionUser.name || this.email.split('@')[0];
    this.profileImage = localStorage.getItem(`profileImage_${this.email}`) || '';

    // Load from cache immediately
    this.loadFromLocalStorage();

    // Subscribe to reports BehaviorSubject
    this.reportsSub = this.apiService.reports$.subscribe((reports) => {
      if (reports && reports.length >= 0) {
        this.loading = false;
        // Community activity: only unclaimed + claimed items (NOT pending or rejected)
        this.allActivity = reports.filter((r: any) => {
          const s = (r.status || 'unclaimed').toLowerCase();
          return s === 'unclaimed' || s === 'claimed';
        });
        this.myReports = reports.filter((r: any) => r.reportedBy === this.email);
        this.applyFilter();
        this.updateUserStats();
        this.cdr.detectChanges();
      }
    });

    // Subscribe to claims BehaviorSubject
    this.claimsSub = this.apiService.claims$.subscribe((claims) => {
      if (claims && claims.length >= 0) {
        this.loading = false;
        this.myClaims = claims.filter((c: any) => c.reportedBy === this.email);
        this.applyFilter();
        this.updateUserStats();
        this.cdr.detectChanges();
      }
    });

    // General refresh trigger
    this.refreshSub = this.apiService.refresh$.subscribe(() => {
      this.cdr.detectChanges();
    });

    this.loadDashboardData();

    // Poll every 10 seconds
    this.pollInterval = setInterval(() => this.loadDashboardData(), 10000);
  }

  ngOnDestroy() {
    if (this.pollInterval)  clearInterval(this.pollInterval);
    if (this.refreshSub)    this.refreshSub.unsubscribe();
    if (this.reportsSub)    this.reportsSub.unsubscribe();
    if (this.claimsSub)     this.claimsSub.unsubscribe();
    if (this.toastTimer)    clearTimeout(this.toastTimer);
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent) {
    if (!this.isBrowser) return;
    const trackedKeys = ['reports', 'claims'];
    if (trackedKeys.includes(event.key!)) {
      this.loadFromLocalStorage();
      this.loadDashboardData();
    }
  }

  loadDashboardData() {
    if (!this.isBrowser) return;
    this.loading = true;
    this.apiService.refreshDashboard();
  }

  updateUserStats() {
    this.stats = {
      totalReports: this.myReports.length,
      pendingClaims: this.myClaims.filter((c: any) =>
        c.status === 'pending' || c.status === 'approved'
      ).length,
      foundMatches: this.myReports.filter(
        (r: any) => (r.status || '').toLowerCase() === 'claimed',
      ).length,
    };
    this.cdr.detectChanges();
  }

  private safeParse(key: string): any[] {
    if (!this.isBrowser) return [];
    const data = localStorage.getItem(key);
    if (!data || data === 'undefined') return [];
    try { return JSON.parse(data); } catch { return []; }
  }

  private loadFromLocalStorage() {
    if (!this.isBrowser) return;
    const allReports = this.safeParse('reports');
    const allClaims  = this.safeParse('claims');

    // Only show unclaimed + claimed publicly
    this.allActivity = allReports.filter((r: any) => {
      const s = (r.status || 'unclaimed').toLowerCase();
      return s === 'unclaimed' || s === 'claimed';
    });
    this.filteredItems = this.allActivity.slice(0, 20);
    this.myReports     = allReports.filter((r: any) => r.reportedBy === this.email);
    this.myClaims      = allClaims.filter((c: any) => c.reportedBy === this.email);

    this.stats = {
      totalReports:  this.myReports.length,
      pendingClaims: this.myClaims.filter((c: any) =>
        c.status === 'pending' || c.status === 'approved'
      ).length,
      foundMatches: this.myReports.filter(
        (r: any) => (r.status || '').toLowerCase() === 'claimed',
      ).length,
    };
    setTimeout(() => this.cdr.detectChanges());
  }

  applyFilter(type?: string) {
    if (type) this.filterType = type;

    this.filteredItems = this.allActivity.filter(item => {
      const matchType     = this.filterType === 'all'     || item.type === this.filterType;
      const matchLocation = this.locationFilter === 'all' || item.location === this.locationFilter;
      return matchType && matchLocation;
    });

    this.cdr.detectChanges();
  }

  toggleView(mode: string)  { this.viewMode = mode; }
  toggleSidebar()           { this.hideSidebar = !this.hideSidebar; }

  getStatus(item: any): string {
    const status = (item?.status || 'unclaimed').toLowerCase();
    if (status === 'available' || status === 'approved') return 'unclaimed';
    return status;
  }

  canClaim(item: any): boolean {
    if (!item) return false;
    const status    = this.getStatus(item);
    const isOwnReport = item.reportedBy === this.email;
    return status === 'unclaimed' && !isOwnReport;
  }

  isClaimDisabled(item: any): boolean {
    if (!item) return true;
    if (this.isClaimed(item)) return true;
    // Already has a pending or approved claim from this user
    return this.myClaims.some((c: any) =>
      (c.report_id === item.id || c.reportId === item.id ||
       c.found_item_id === item.id || c.lost_item_id === item.id) &&
      (c.status === 'pending' || c.status === 'approved')
    );
  }

  getClaimButtonText(item: any): string {
    if (!item) return 'CLAIM THIS ITEM';
    if (this.isClaimed(item)) return 'ITEM RECOVERED';

    const hasPending = this.myClaims.some((c: any) =>
      (c.report_id === item.id || c.reportId === item.id ||
       c.found_item_id === item.id || c.lost_item_id === item.id) &&
      c.status === 'pending'
    );
    if (hasPending) return 'CLAIM REQUEST PENDING';

    const hasApproved = this.myClaims.some((c: any) =>
      (c.report_id === item.id || c.reportId === item.id ||
       c.found_item_id === item.id || c.lost_item_id === item.id) &&
      c.status === 'approved'
    );
    if (hasApproved) return 'CLAIM APPROVED — AWAITING PICKUP';

    return 'CLAIM THIS ITEM';
  }

  isClaimed(item: any): boolean {
    return this.getStatus(item) === 'claimed';
  }

  // ─── Claim Modal ───────────────────────────────────────────────────────────

  openClaimModal(item: any) {
    if (!item || this.isClaimDisabled(item)) return;
    this.claimModalItem    = item;
    this.claimModalOpen    = true;
    this.claimError        = '';
    this.claimSuccess      = false;
    this.claimSubmitting   = false;
    this.claimForm = {
      proof_description: '',
      contact_number:    '',
      proof_image:       '',
    };
    this.proofImageFile = null;
    this.cdr.detectChanges();
  }

  closeClaimModal() {
    this.claimModalOpen  = false;
    this.claimModalItem  = null;
    this.claimError      = '';
    this.claimSuccess    = false;
    this.claimSubmitting = false;
    this.cdr.detectChanges();
  }

  onProofImageChange(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || !input.files[0]) return;
    const file = input.files[0];
    
    // Filter valid types (jpg, jpeg, png, webp)
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      this.claimError = 'Invalid file type selected. Only JPG, PNG, and WEBP are allowed.';
      input.value = '';
      return;
    }

    this.proofImageFile = file;
    this.claimForm.proof_image = URL.createObjectURL(file);
    input.value = '';
    this.cdr.detectChanges();
  }

  removeProofImage() {
    if (this.claimForm.proof_image) {
      URL.revokeObjectURL(this.claimForm.proof_image);
      this.claimForm.proof_image = '';
      this.proofImageFile = null;
      this.cdr.detectChanges();
    }
  }

  submitClaim() {
    if (!this.claimModalItem) return;
    if (!this.claimForm.proof_description.trim()) {
      this.claimError = 'Please provide a proof description.';
      return;
    }
    if (!this.claimForm.contact_number.trim()) {
      this.claimError = 'Please provide a contact number.';
      return;
    }

    this.claimSubmitting = true;
    this.claimError      = '';

    const formData = new FormData();
    formData.append('report_id', this.claimModalItem.id.toString());
    formData.append('item_name', this.claimModalItem.name);
    formData.append('item_type', this.claimModalItem.type);
    formData.append('category', this.claimModalItem.category);
    formData.append('proof_description', this.claimForm.proof_description.trim());
    formData.append('description', this.claimForm.proof_description.trim());
    formData.append('contact_number', this.claimForm.contact_number.trim());
    formData.append('location', this.claimModalItem.location);

    if (this.proofImageFile) {
      formData.append('proofImage', this.proofImageFile);
    }

    this.apiService.createClaim(formData).subscribe({
      next: (res: any) => {
        this.claimSubmitting = false;
        if (res.success) {
          this.claimSuccess = true;
          this.showToast('Claim submitted successfully! Admin will review your request.', 'success');
          // Refresh claims list so the button state updates instantly
          setTimeout(() => {
            this.apiService.refreshClaims();
            this.closeClaimModal();
          }, 1500);
        } else {
          this.claimError = res.message || 'Failed to submit claim.';
        }
        this.cdr.detectChanges();
      },
      error: (err: any) => {
        this.claimSubmitting = false;
        this.claimError = err?.error?.message || 'Failed to submit claim. Please try again.';
        this.cdr.detectChanges();
      },
    });
  }

  // ─── Toast ─────────────────────────────────────────────────────────────────
  showToast(message: string, type: 'success' | 'error') {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = { message, type };
    this.toastTimer = setTimeout(() => { this.toast = null; this.cdr.detectChanges(); }, 5000);
  }

  trackById(index: number, item: any) {
    return item.id || index;
  }

  logout() {
    this.authService.logout();
  }
}
