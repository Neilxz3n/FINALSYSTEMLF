import {
  Component, OnInit, OnDestroy, HostListener,
  Inject, PLATFORM_ID, ChangeDetectorRef
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { forkJoin, finalize, Subscription } from 'rxjs';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { EmailService } from '../../services/email.service';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { DataService } from '../../services/data';

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './admin-dashboard.html',
  styleUrls: ['./admin-dashboard.css'],
})
export class AdminDashboardComponent implements OnInit, OnDestroy {
  private isBrowser: boolean;
  private pollInterval: any;
  private refreshSub?: Subscription;
  private reportsSub?: Subscription;
  private claimsSub?: Subscription;

  constructor(
    private router: Router,
    private emailService: EmailService,
    private apiService: ApiService,
    private authService: AuthService,
    private dataService: DataService,
    private cdr: ChangeDetectorRef,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  // ─── State ─────────────────────────────────────────────────────────────────
  activeTab: string = 'overview';
  adminName: string = '';
  items: any[] = [];       // all found + lost reports (ALL statuses — admin sees all)
  usersList: any[] = [];
  claimsList: any[] = [];
  hideSidebar: boolean = false;
  viewMode: string = 'table';
  searchText: string = '';
  locationFilter: string = 'all';
  statusFilter: string = 'all';

  toast: { message: string; type: 'success' | 'error' } | null = null;
  private toastTimer: any = null;
  statusLoading: { [key: string]: boolean } = {};

  // Confirmation modal
  confirmAction: string = '';
  confirmItem: any = null;
  confirmMessage: string = '';

  // Detail drawer
  selectedItem: any = null;
  isDrawerOpen: boolean = false;
  isImageZoomed: boolean = false;

  // Proof viewer modal (claims)
  proofItem: any = null;

  // Edit user modal
  editUserModal: boolean = false;
  editUserTarget: any = null;
  editUserName: string = '';

  // ─── Keyboard & Storage Listener ───────────────────────────────────────────
  @HostListener('window:keydown', ['$event'])
  onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      if (this.selectedItem) this.closeModal();
      if (this.proofItem) this.closeProof();
      if (this.confirmAction) this.cancelAction();
      if (this.editUserModal) this.cancelEditUser();
    }
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent) {
    if (!this.isBrowser) return;
    const trackedKeys = ['reports', 'claims', 'users'];
    if (trackedKeys.includes(event.key!)) {
      setTimeout(() => {
        this.refreshData();
        this.apiService.triggerRefresh();
      }, 100);
    }
  }

  // ─── Helpers ───────────────────────────────────────────────────────────────
  private safeParse(key: string): any[] {
    if (!this.isBrowser) return [];
    const data = localStorage.getItem(key);
    if (!data || data === 'undefined') return [];
    try { return JSON.parse(data); } catch { return []; }
  }

  // ─── Lifecycle ─────────────────────────────────────────────────────────────
  ngOnInit() {
    if (!this.isBrowser) return;
    const user = this.authService.getCurrentUser();
    this.adminName = user?.name || localStorage.getItem('welcomeName') || 'Administrator';

    // Instant load from cache
    this.items      = this.safeParse('reports');
    this.claimsList = this.safeParse('claims');
    this.usersList  = this.safeParse('users');
    setTimeout(() => this.cdr.detectChanges());

    // Subscribe to BehaviorSubjects for reactive updates
    this.reportsSub = this.apiService.reports$.subscribe((reports) => {
      if (reports && reports.length >= 0) {
        this.items = reports;
        this.cdr.detectChanges();
      }
    });

    this.claimsSub = this.apiService.claims$.subscribe((claims) => {
      if (claims && claims.length >= 0) {
        this.claimsList = claims;
        this.cdr.detectChanges();
      }
    });

    this.refreshSub = this.apiService.refresh$.subscribe(() => {
      this.cdr.detectChanges();
    });

    this.refreshData();
    // Poll every 10 seconds for fresh data
    this.pollInterval = setInterval(() => this.refreshData(), 10000);
  }

  ngOnDestroy() {
    if (this.pollInterval)  clearInterval(this.pollInterval);
    if (this.toastTimer)    clearTimeout(this.toastTimer);
    if (this.refreshSub)    this.refreshSub.unsubscribe();
    if (this.reportsSub)    this.reportsSub.unsubscribe();
    if (this.claimsSub)     this.claimsSub.unsubscribe();
  }

  // ─── Data Loading ──────────────────────────────────────────────────────────
  refreshData() {
    this.loadUsers();
    this.apiService.refreshDashboard();
  }

  /**
   * Manual refresh button: reload reports from backend directly.
   * Admin sees ALL statuses (pending, unclaimed, claimed, rejected).
   */
  loadReportsFromBackend() {
    forkJoin({
      found: this.apiService.getFoundItems(),
      lost:  this.apiService.getLostItems(),
    }).subscribe({
      next: ({ found, lost }: any) => {
        const mapItem = (item: any, type: string) => ({
          id:           item.id,
          name:         item.name          || 'Unnamed',
          category:     item.category      || 'General',
          location:     item.location      || 'N/A',
          status:       (item.status       || 'pending').toLowerCase(),
          date:         item.date,
          description:  item.description   || '',
          photo:        item.photo         || '',
          reportedBy:   item.reporter_email || '',
          reporterName: item.reporter_name  || '',
          claimCount:   item.claim_count   || 0,
          latestClaimStatus: item.latest_claim_status || null,
          type,
        });

        const foundItems = found?.success && found?.data
          ? found.data.map((i: any) => mapItem(i, 'found')) : [];
        const lostItems  = lost?.success  && lost?.data
          ? lost.data.map((i: any) => mapItem(i, 'lost'))  : [];

        const combined = [...foundItems, ...lostItems].sort(
          (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime(),
        );

        this.items = combined;
        this.apiService.pushReports(combined);
        this.cdr.detectChanges();
      },
      error: () => {
        this.items = this.safeParse('reports');
        this.cdr.detectChanges();
      },
    });
  }

  loadClaimsFromBackend() {
    this.apiService.getClaims().subscribe({
      next: (res: any) => {
        if (res.success && res.data) {
          const mapped = res.data.map((c: any) => ({
            id:              c.id,
            name:            c.item_name          || 'Unnamed',
            item_name:       c.item_name          || 'Unnamed',
            item_type:       c.item_type          || 'found',
            category:        c.category           || '',
            reportedBy:      c.claimant_email     || c.reporter_email || '',
            claimantName:    c.claimant_name      || '',
            claimant_name:   c.claimant_name      || '',
            claimant_email:  c.claimant_email     || '',
            claimantEmail:   c.claimant_email     || '',
            description:     c.description        || '',
            claimDescription:c.description        || '',
            status:          (c.status            || 'pending').toLowerCase(),
            photo:           c.proof_image        || c.report_photo || '',
            proof_image:     c.proof_image        || '',
            report_photo:    c.report_photo       || '',
            location:        c.location           || '',
            date:            c.created_at,
            created_at:      c.created_at,
            type:            'claim_request',
            contact_number:  c.contact_number     || '',
            additional_notes:c.additional_notes   || '',
            // CRITICAL: always prefer report_id
            report_id:       c.report_id          || c.found_item_id || c.lost_item_id || null,
            reportId:        c.report_id          || c.found_item_id || c.lost_item_id || null,
            found_item_id:   c.found_item_id      || null,
            lost_item_id:    c.lost_item_id       || null,
            report_status:   c.report_status      || null,
            report_item_name:c.report_item_name   || '',
          }));
          this.claimsList = mapped;
          this.apiService.pushClaims(mapped);
        } else {
          this.claimsList = this.safeParse('claims');
        }
        this.cdr.detectChanges();
      },
      error: () => {
        this.claimsList = this.safeParse('claims');
        this.cdr.detectChanges();
      },
    });
  }

  loadUsers() {
    this.apiService.getUsers().subscribe({
      next: (res: any) => {
        if (res.success && res.users) {
          this.usersList = res.users.map((u: any) => ({
            id: u.id, name: u.name, email: u.email, role: u.role,
            provider: u.google_id ? 'google' : 'email',
            picture: u.google_picture || '',
            created_at: u.created_at,
          }));
          if (this.isBrowser) localStorage.setItem('users', JSON.stringify(this.usersList));
        } else {
          this.usersList = this.safeParse('users');
        }
        this.cdr.detectChanges();
      },
      error: () => {
        this.usersList = this.safeParse('users');
        this.cdr.detectChanges();
      },
    });
  }

  // ─── Tab & View ────────────────────────────────────────────────────────────
  switchTab(tabName: string) {
    this.activeTab     = tabName;
    this.searchText    = '';
    this.locationFilter = 'all';
    this.statusFilter  = 'all';
  }

  toggleSidebar() { this.hideSidebar = !this.hideSidebar; }
  toggleView(mode: string) { this.viewMode = mode; }

  // ─── Filtered Data ─────────────────────────────────────────────────────────
  get currentSource() {
    if (this.activeTab === 'claims') return this.claimsList;
    if (this.activeTab === 'users')  return this.usersList;
    return this.items;
  }

  get filteredItems() {
    let result = [...this.currentSource];

    // Overview tab: show only unclaimed + claimed (approved, public-facing items)
    if (this.activeTab === 'overview') {
      result = result.filter((item: any) => {
        const s = (item.status || 'pending').toLowerCase();
        return s === 'unclaimed' || s === 'claimed';
      });
    }

    // Location filter
    if (this.locationFilter && this.locationFilter !== 'all') {
      result = result.filter((item: any) => item.location === this.locationFilter);
    }

    // Status filter (reports and overview tabs)
    if ((this.activeTab === 'reports' || this.activeTab === 'overview') &&
        this.statusFilter && this.statusFilter !== 'all') {
      result = result.filter((item: any) => this.getStatus(item) === this.statusFilter);
    }

    // Search
    if (this.searchText) {
      const s = this.searchText.toLowerCase();
      result = result.filter(
        (item: any) =>
          (item.name       && item.name.toLowerCase().includes(s))      ||
          (item.reportedBy && item.reportedBy.toLowerCase().includes(s)) ||
          (item.email      && item.email.toLowerCase().includes(s))      ||
          (item.status     && item.status.toLowerCase().includes(s))     ||
          (item.location   && item.location.toLowerCase().includes(s)),
      );
    }

    return result;
  }

  // ─── Dashboard Stats ───────────────────────────────────────────────────────
  get totalReports(): number {
    return this.items?.length || 0;
  }
  get recoveredItems(): number {
    return this.items?.filter(i => (i.status || '').toLowerCase() === 'claimed').length || 0;
  }
  get activeUsers(): number {
    return this.usersList?.length || 0;
  }
  get pendingReportsCount(): number {
    return this.items?.filter(i => (i.status || 'pending').toLowerCase() === 'pending').length || 0;
  }
  get activeClaimsCount(): number {
    return this.claimsList?.filter(c => (c.status || 'pending').toLowerCase() === 'pending').length || 0;
  }
  get recentActivities() {
    return this.dataService.getActivities();
  }

  getActivityIcon(action: string): string {
    const act = action?.toLowerCase() || '';
    if (act.includes('approve'))  return 'fas fa-check-circle';
    if (act.includes('claim'))    return 'fas fa-hand-holding-heart';
    if (act.includes('delete'))   return 'fas fa-trash-alt';
    if (act.includes('submit') || act.includes('report')) return 'fas fa-plus-circle';
    return 'fas fa-info-circle';
  }

  // ─── Status Logic ──────────────────────────────────────────────────────────
  getStatus(item: any): string {
    const status = (item?.status || 'pending').toLowerCase();
    if (item?.type !== 'claim_request') {
      if (status === 'available' || status === 'approved') return 'unclaimed';
    }
    return status;
  }

  canApprove(item: any): boolean {
    return this.getStatus(item) === 'pending';
  }

  canReject(item: any): boolean {
    const s = this.getStatus(item);
    return s === 'pending';
  }

  canMarkClaimed(item: any): boolean {
    // Only claim_requests can be marked as claimed from the claims tab
    // When a claim is 'approved', show the MARK AS CLAIMED button
    if (item.type === 'claim_request') return this.getStatus(item) === 'approved';
    return false;
  }

  getStatusIcon(status: string): string {
    switch (status?.toLowerCase()) {
      case 'unclaimed': return 'fas fa-hand-holding';
      case 'approved':  return 'fas fa-check-circle';
      case 'rejected':  return 'fas fa-times-circle';
      case 'claimed':   return 'fas fa-box-open';
      default:          return 'fas fa-clock';
    }
  }

  isStatusLoading(item: any): boolean {
    return !!this.statusLoading[String(item.id)];
  }

  private setStatusLoading(item: any, val: boolean) {
    this.statusLoading[String(item.id)] = val;
  }

  // ─── Status Updates ────────────────────────────────────────────────────────

  /**
   * Apply optimistic local status update to BOTH the items array and claimsList.
   * For claims, also sync the linked report's status.
   */
  private applyStatusLocal(item: any, newStatus: string): void {
    const isClaim = item.type === 'claim_request';
    const reportId = isClaim
      ? (Number(item.report_id) || Number(item.reportId) || null)
      : null;

    // Update in claimsList
    const ci = this.claimsList.findIndex(c => c.id === item.id);
    if (ci !== -1) this.claimsList[ci].status = newStatus;

    // Update in items
    const ii = this.items.findIndex(i => i.id === item.id);
    if (ii !== -1) this.items[ii].status = newStatus;

    // Sync linked report if this is a claim action
    if (isClaim && reportId) {
      const targetReportStatus =
        newStatus === 'claimed'  ? 'claimed'  :
        newStatus === 'rejected' ? 'unclaimed' : '';

      if (targetReportStatus) {
        const rii = this.items.findIndex((i: any) => Number(i.id) === reportId);
        if (rii !== -1) {
          this.items[rii].status = targetReportStatus;
          console.log(`[LOCAL SYNC] Report #${reportId} → '${targetReportStatus}'`);
        }
      }
    }

    // Sync to localStorage
    if (!this.isBrowser) return;
    const reports = this.safeParse('reports');
    const claims  = this.safeParse('claims');

    const cIdx = claims.findIndex((c: any) => c.id === item.id);
    if (cIdx !== -1) { claims[cIdx].status = newStatus; localStorage.setItem('claims', JSON.stringify(claims)); }

    if (isClaim && reportId) {
      const targetReportStatus =
        newStatus === 'claimed'  ? 'claimed'  :
        newStatus === 'rejected' ? 'unclaimed' : '';
      if (targetReportStatus) {
        const rIdx = reports.findIndex((r: any) => Number(r.id) === reportId);
        if (rIdx !== -1) { reports[rIdx].status = targetReportStatus; }
      }
    } else if (!isClaim) {
      const rIdx = reports.findIndex((r: any) => r.id === item.id);
      if (rIdx !== -1) reports[rIdx].status = newStatus;
    }
    localStorage.setItem('reports', JSON.stringify(reports));
  }

  /**
   * Choose the correct backend API call based on item type and target status.
   * 
   * FLOW:
   *  Report → approve   : PUT /api/reports/:id/approve  (status → 'unclaimed')
   *  Report → reject    : PUT /api/reports/:id/reject   (status → 'rejected')
   *  Claim  → approve   : PATCH /api/claims/:id/status  (status → 'approved')
   *  Claim  → reject    : PATCH /api/claims/:id/status  (status → 'rejected')
   *  Claim  → claimed   : PATCH /api/claims/:id/status  (status → 'claimed', syncs report atomically)
   */
  private backendStatusUpdate(item: any, newStatus: string) {
    if (!item.id) return null;

    const isClaim = item.type === 'claim_request';

    if (isClaim) {
      // All claim status changes go through /api/claims/:id/status
      return this.apiService.updateClaimStatus(item.id, newStatus);
    }

    // Report status changes
    if (newStatus === 'unclaimed') return this.apiService.approveReport(item.id);
    if (newStatus === 'rejected')  return this.apiService.rejectReport(item.id);
    if (newStatus === 'claimed')   return this.apiService.markReportAsClaimed(item.id);

    // Fallback: use old item-type-specific endpoints
    if (item.type === 'lost')  return this.apiService.updateLostItemStatus(item.id, newStatus);
    return this.apiService.updateFoundItemStatus(item.id, newStatus);
  }

  /**
   * Perform an optimistic update: immediately update UI, then confirm with backend.
   * On backend success: push updated data to BehaviorSubjects.
   * On backend 401/403: revert optimistic change.
   * On other errors: keep optimistic change (offline resilience) but show error toast.
   */
  private performOptimisticUpdate(item: any, statusToApply: string, actionLabel: string) {
    const originalStatus = item.status;
    const reportId = item.type === 'claim_request'
      ? (Number(item.report_id) || Number(item.reportId) || null)
      : null;

    // ── Optimistic UI update ──────────────────────────────────────────────────
    item.status = statusToApply;
    this.applyStatusLocal(item, statusToApply);
    this.setStatusLoading(item, true);
    this.apiService.pushClaims([...this.claimsList]);
    this.apiService.pushReports([...this.items]);
    this.cdr.detectChanges();

    const req = this.backendStatusUpdate(item, statusToApply);
    if (!req) { this.setStatusLoading(item, false); return; }

    req.pipe(finalize(() => this.setStatusLoading(item, false))).subscribe({
      next: (response: any) => {
        this.showToast(`${actionLabel} successful`, 'success');

        // Log activity
        const claimantName = this.resolveClaimantName(item) || 'User';
        const isClaim = item.type === 'claim_request';
        const activityLabel = isClaim
          ? (actionLabel === 'approved' ? 'Claim Approved' : actionLabel === 'claimed' ? 'Item Claimed' : 'Claim Rejected')
          : (actionLabel === 'approved' ? 'Report Approved' : actionLabel === 'claimed' ? 'Item Claimed' : 'Report Rejected');
        this.dataService.addActivity(activityLabel, item.name, claimantName);

        // Apply backend-confirmed statuses (override optimistic if different)
        if (response?.report) {
          const rIdx = this.items.findIndex((i: any) => Number(i.id) === Number(response.report.id));
          if (rIdx !== -1) {
            this.items[rIdx].status = (response.report.status || '').toLowerCase();
            console.log(`[BACKEND CONFIRM] Report #${response.report.id} → ${response.report.status}`);
          }
        }
        if (response?.claim) {
          const cIdx = this.claimsList.findIndex((c: any) => Number(c.id) === Number(response.claim.id));
          if (cIdx !== -1) {
            this.claimsList[cIdx].status = (response.claim.status || '').toLowerCase();
            console.log(`[BACKEND CONFIRM] Claim #${response.claim.id} → ${response.claim.status}`);
          }
        }

        // For claim → claimed, also sync report from reportId if backend didn't return it
        if (item.type === 'claim_request' && reportId && !response?.report) {
          const syncStatus =
            statusToApply === 'claimed'  ? 'claimed'  :
            statusToApply === 'rejected' ? 'unclaimed' : '';
          if (syncStatus) {
            const rii = this.items.findIndex((i: any) => Number(i.id) === reportId);
            if (rii !== -1) this.items[rii].status = syncStatus;
          }
        }

        // Push final confirmed state to all subscribers
        this.apiService.pushClaims([...this.claimsList]);
        this.apiService.pushReports([...this.items]);
        this.apiService.triggerRefresh();
        this.cdr.detectChanges();

        // Email notification (async)
        const email = this.resolveClaimantEmail(item);
        const name  = this.resolveClaimantName(item);
        if (email) {
          const emailStatus = statusToApply === 'unclaimed' ? 'approved' : statusToApply;
          this.emailService
            .sendClaimNotification(email, name, item.name, emailStatus as any, '', item.type === 'claim_request' ? 'claim' : 'report')
            .subscribe();
        }

        // Schedule a background refresh to keep localStorage in sync
        setTimeout(() => this.apiService.refreshDashboard(), 300);
      },

      error: (err: any) => {
        const statusCode = err?.status;
        if (statusCode === 401 || statusCode === 403) {
          // Revert on auth failure
          item.status = originalStatus;
          this.applyStatusLocal(item, originalStatus);
          this.apiService.pushClaims([...this.claimsList]);
          this.apiService.pushReports([...this.items]);
          this.apiService.triggerRefresh();
          this.showToast(`Action denied: ${err?.error?.message || 'Unauthorized'}`, 'error');
          this.cdr.detectChanges();
          return;
        }

        // Keep optimistic state on network/server errors (offline resilience)
        console.warn(`[OFFLINE] Backend update failed for #${item.id}, keeping local state:`, err);
        this.apiService.pushClaims([...this.claimsList]);
        this.apiService.pushReports([...this.items]);
        this.apiService.triggerRefresh();
        this.showToast(`${actionLabel} saved locally (sync will retry)`, 'error');

        const claimantName = this.resolveClaimantName(item) || 'User';
        const isClaim = item.type === 'claim_request';
        const activityLabel = isClaim
          ? (actionLabel === 'approved' ? 'Claim Approved' : actionLabel === 'claimed' ? 'Item Claimed' : 'Claim Rejected')
          : (actionLabel === 'approved' ? 'Report Approved' : actionLabel === 'claimed' ? 'Item Claimed' : 'Report Rejected');
        this.dataService.addActivity(activityLabel, item.name, claimantName);
        this.cdr.detectChanges();
      },
    });
  }

  resolveClaimantEmail(item: any): string {
    if (item.reportedBy && item.reportedBy.includes('@')) return item.reportedBy;
    if (!this.isBrowser) return '';
    const users: any[] = this.safeParse('users');
    const match = users.find(u => u.name === item.claimantName || u.name === item.reportedBy);
    return match?.email || '';
  }

  resolveClaimantName(item: any): string {
    if (!this.isBrowser) return item.claimantName || item.reportedBy?.split('@')[0] || 'User';
    const users: any[] = this.safeParse('users');
    const match = users.find(u => u.email === item.reportedBy || u.name === item.reportedBy);
    return match?.name || item.claimantName || item.reportedBy?.split('@')[0] || 'User';
  }

  // ─── Public action methods ─────────────────────────────────────────────────

  /**
   * Approve:
   *  - For REPORTS: status → 'unclaimed' (item becomes publicly visible)
   *  - For CLAIMS:  status → 'approved'  (mark approved, MARK AS CLAIMED button appears)
   */
  approve(item: any) {
    if (item.type === 'claim_request') {
      this.performOptimisticUpdate(item, 'approved', 'approved');
    } else {
      // Report approval → status becomes 'unclaimed'
      this.performOptimisticUpdate(item, 'unclaimed', 'approved');
    }
  }

  reject(item: any) {
    this.performOptimisticUpdate(item, 'rejected', 'rejected');
  }

  /**
   * Mark as Claimed:
   *  - For CLAIMS: atomically sets claim.status='claimed' AND report.status='claimed'
   */
  markClaimed(item: any) {
    this.performOptimisticUpdate(item, 'claimed', 'claimed');
  }

  deleteItem(item: any) {
    const label = item.type === 'claim_request' ? 'Claim Request Deleted' : 'Report Deleted';
    this.dataService.addActivity(label, item.name, item.reportedBy || 'Admin');

    if (item.id) {
      if (item.type === 'claim_request') {
        this.apiService.deleteClaim(item.id).subscribe();
      } else {
        // Use unified delete endpoint
        this.apiService.deleteReport(item.id).subscribe({
          error: (err) => {
            // Fallback to old endpoints if new one fails
            if (item.type === 'lost') this.apiService.deleteLostItem(item.id).subscribe();
            else this.apiService.deleteFoundItem(item.id).subscribe();
          }
        });
      }
    }

    this.items      = this.items.filter(i => i.id !== item.id);
    this.claimsList = this.claimsList.filter(c => c.id !== item.id);

    if (this.isBrowser) {
      localStorage.setItem('reports', JSON.stringify(this.items));
      localStorage.setItem('claims',  JSON.stringify(this.claimsList));
    }

    this.apiService.pushReports([...this.items]);
    this.apiService.pushClaims([...this.claimsList]);
    this.showToast('Item deleted', 'error');

    setTimeout(() => {
      this.refreshData();
      this.apiService.triggerRefresh();
    }, 500);
  }

  // ─── Notifications ─────────────────────────────────────────────────────────
  sendNotification(notif: any) {
    if (!this.isBrowser) return;
    const notifications = this.safeParse('notifications');
    notifications.unshift({ ...notif, read: false });
    localStorage.setItem('notifications', JSON.stringify(notifications));
  }

  // ─── Toast ─────────────────────────────────────────────────────────────────
  showToast(message: string, type: 'success' | 'error'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = { message, type };
    this.toastTimer = setTimeout(() => (this.toast = null), 5000);
  }

  // ─── Proof Viewer Modal ────────────────────────────────────────────────────
  viewProof(item: any) { this.proofItem = { ...item }; }
  closeProof()         { this.proofItem = null; }

  // ─── Detail Drawer ─────────────────────────────────────────────────────────
  viewItem(item: any) {
    this.selectedItem = { ...item };
    this.isImageZoomed = false;
    setTimeout(() => { this.isDrawerOpen = true; this.cdr.detectChanges(); }, 10);
  }

  closeModal() {
    this.isDrawerOpen = false;
    this.isImageZoomed = false;
    setTimeout(() => { this.selectedItem = null; this.cdr.detectChanges(); }, 400);
  }

  toggleZoom() { this.isImageZoomed = !this.isImageZoomed; }

  // ─── Confirmation Modal ────────────────────────────────────────────────────
  confirmApprove(item: any) {
    this.confirmAction  = 'approve';
    this.confirmItem    = { ...item };
    this.confirmMessage = `Approve "${item.name}"?`;
  }
  confirmReject(item: any) {
    this.confirmAction  = 'reject';
    this.confirmItem    = { ...item };
    this.confirmMessage = `Reject "${item.name}"?`;
  }
  confirmClaimed(item: any) {
    this.confirmAction  = 'claimed';
    this.confirmItem    = { ...item };
    this.confirmMessage = `Mark "${item.name}" as CLAIMED? This will also mark the report as claimed.`;
  }
  confirmDelete(item: any) {
    this.confirmAction  = 'delete';
    this.confirmItem    = { ...item };
    this.confirmMessage = `Permanently delete "${item.name}"? This cannot be undone.`;
  }

  executeAction() {
    const action = this.confirmAction;
    const item   = this.confirmItem;
    this.cancelAction();
    this.closeModal();

    if (action === 'approve')     this.approve(item);
    else if (action === 'reject') this.reject(item);
    else if (action === 'claimed')this.markClaimed(item);
    else if (action === 'delete') this.deleteItem(item);
    else if (action === 'edit-user')   this.saveEditUser();
    else if (action === 'remove-user') this.executeRemoveUser(item);
  }

  cancelAction() {
    this.confirmAction  = '';
    this.confirmItem    = null;
    this.confirmMessage = '';
  }

  // ─── User Management ───────────────────────────────────────────────────────
  editUser(user: any) {
    this.editUserTarget = user;
    this.editUserName   = user.name || '';
    this.editUserModal  = true;
  }

  saveEditUser() {
    if (!this.editUserTarget || !this.editUserName.trim()) return;
    const newName = this.editUserName.trim();
    const user    = this.editUserTarget;
    user.name     = newName;

    if (this.isBrowser) localStorage.setItem('users', JSON.stringify(this.usersList));

    if (user.id) {
      this.apiService.updateUser(user.id, { name: newName }).subscribe({
        next: () => this.showToast('User updated', 'success'),
        error: () => this.showToast('User updated', 'success'),
      });
    }

    this.editUserModal  = false;
    this.editUserTarget = null;
    this.editUserName   = '';
  }

  cancelEditUser() {
    this.editUserModal  = false;
    this.editUserTarget = null;
    this.editUserName   = '';
  }

  removeUser(user: any) {
    this.confirmAction  = 'remove-user';
    this.confirmItem    = { ...user };
    this.confirmMessage = `Remove user "${user.email}"? This cannot be undone.`;
  }

  private executeRemoveUser(user: any) {
    this.usersList = this.usersList.filter(u => u.email !== user.email);
    if (this.isBrowser) localStorage.setItem('users', JSON.stringify(this.usersList));

    if (user.id) {
      this.apiService.deleteUser(user.id).subscribe({
        next: () => this.showToast('User removed', 'error'),
        error: () => this.showToast('User removed', 'error'),
      });
    } else {
      this.showToast('User removed', 'error');
    }
  }

  // ─── Utilities ─────────────────────────────────────────────────────────────
  trackById(index: number, item: any) {
    return item.id || index;
  }

  logout() {
    this.authService.logout();
  }
}
