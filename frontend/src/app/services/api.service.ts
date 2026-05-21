import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, Subject, BehaviorSubject, forkJoin } from 'rxjs';
import { environment } from '../../environments/environment';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private api = environment.apiUrl;

  // ─── Real-time sync subjects ────────────────────────────────────────────────
  private refreshSubject  = new Subject<void>();
  refresh$ = this.refreshSubject.asObservable();

  private reportsSubject  = new BehaviorSubject<any[]>([]);
  reports$ = this.reportsSubject.asObservable();

  private claimsSubject   = new BehaviorSubject<any[]>([]);
  claims$  = this.claimsSubject.asObservable();

  constructor(private http: HttpClient) {}

  // ─── Push helpers (optimistic updates) ─────────────────────────────────────
  pushReports(items: any[]) {
    this.reportsSubject.next(items);
    if (typeof window !== 'undefined' && window.localStorage)
      localStorage.setItem('reports', JSON.stringify(items));
  }

  pushClaims(items: any[]) {
    this.claimsSubject.next(items);
    if (typeof window !== 'undefined' && window.localStorage)
      localStorage.setItem('claims', JSON.stringify(items));
  }

  triggerRefresh() {
    this.refreshSubject.next();
  }

  // ─── Refresh all reports from backend ───────────────────────────────────────
  refreshReports() {
    forkJoin({
      found: this.getFoundItems(),
      lost:  this.getLostItems(),
    }).subscribe({
      next: ({ found, lost }: any) => {
        const mapItem = (item: any, type: string) => ({
          id:               item.id,
          name:             item.name             || 'Unnamed',
          category:         item.category         || 'General',
          location:         item.location         || 'N/A',
          status:           (item.status          || 'pending').toLowerCase(),
          date:             item.date,
          description:      item.description      || '',
          photo:            item.photo            || '',
          reportedBy:       item.reporter_email   || '',
          reporterName:     item.reporter_name    || '',
          reporter_email:   item.reporter_email   || '',
          reporter_name:    item.reporter_name    || '',
          claimCount:       item.claim_count      || 0,
          latestClaimStatus:item.latest_claim_status || null,
          type,
        });

        const foundItems = found?.success && found?.data
          ? found.data.map((i: any) => mapItem(i, 'found')) : [];
        const lostItems  = lost?.success  && lost?.data
          ? lost.data.map((i: any) => mapItem(i, 'lost'))  : [];

        const combined = [...foundItems, ...lostItems].sort(
          (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime(),
        );

        this.reportsSubject.next(combined);
        if (typeof window !== 'undefined' && window.localStorage)
          localStorage.setItem('reports', JSON.stringify(combined));

        console.log(`[REPORTS REFRESH] ${combined.length} items loaded`);
        this.triggerRefresh();
      },
      error: (err) => {
        console.error('refreshReports error:', err);
        this.triggerRefresh();
      },
    });
  }

  // ─── Refresh all claims from backend ────────────────────────────────────────
  refreshClaims() {
    this.getClaims().subscribe({
      next: (res: any) => {
        if (res.success && res.data) {
          const mapped = res.data.map((c: any) => ({
            id:                c.id,
            name:              c.item_name           || 'Unnamed',
            item_name:         c.item_name           || 'Unnamed',
            item_type:         c.item_type           || 'found',
            category:          c.category            || '',
            reportedBy:        c.claimant_email      || c.reporter_email || '',
            claimantName:      c.claimant_name       || '',
            claimant_name:     c.claimant_name       || '',
            claimant_email:    c.claimant_email      || '',
            claimantEmail:     c.claimant_email      || '',
            description:       c.description         || '',
            claimDescription:  c.description         || '',
            notes:             c.additional_notes    || '',
            additional_notes:  c.additional_notes    || '',
            location:          c.location            || 'N/A',
            date:              c.claim_date          || c.created_at || '',
            created_at:        c.created_at,
            status:            (c.status             || 'pending').toLowerCase(),
            type:              'claim_request',
            proof_image:       c.proof_image         || '',
            photo:             c.proof_image         || c.report_photo || '',
            report_photo:      c.report_photo        || '',
            // report_id is the canonical FK — always prefer it
            report_id:         c.report_id           || c.found_item_id || c.lost_item_id || null,
            reportId:          c.report_id           || c.found_item_id || c.lost_item_id || null,
            found_item_id:     c.found_item_id       || null,
            lost_item_id:      c.lost_item_id        || null,
            contact_number:    c.contact_number      || '',
            reporter_email:    c.reporter_email      || '',
            reporter_name:     c.reporter_name       || '',
            report_status:     (c.report_status      || 'unclaimed').toLowerCase(),
            report_item_name:  c.report_item_name    || '',
            report_reported_by:c.report_reported_by  || null,
          }));

          this.claimsSubject.next(mapped);
          if (typeof window !== 'undefined' && window.localStorage)
            localStorage.setItem('claims', JSON.stringify(mapped));

          console.log(`[CLAIMS REFRESH] ${mapped.length} claims loaded`);
          this.triggerRefresh();
        }
      },
      error: (err) => {
        console.error('refreshClaims error:', err);
        this.triggerRefresh();
      },
    });
  }

  // ─── Debounced full dashboard refresh ───────────────────────────────────────
  private refreshTimer: any = null;
  refreshDashboard() {
    if (this.refreshTimer) clearTimeout(this.refreshTimer);
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = null;
      this.refreshReports();
      this.refreshClaims();
    }, 50);
  }

  // ═══ Found Items ═══════════════════════════════════════════════════════════
  getFoundItems(params?: any): Observable<any> {
    return this.http.get(`${this.api}/found-items`, { params });
  }
  createFoundItem(item: any): Observable<any> {
    return this.http.post(`${this.api}/found-items`, item);
  }
  updateFoundItem(id: number, item: any): Observable<any> {
    return this.http.put(`${this.api}/found-items/${id}`, item);
  }
  deleteFoundItem(id: number): Observable<any> {
    return this.http.delete(`${this.api}/found-items/${id}`);
  }
  updateFoundItemStatus(id: number, status: string): Observable<any> {
    return this.http.patch(`${this.api}/found-items/${id}/status`, { status });
  }

  // ═══ Lost Items ════════════════════════════════════════════════════════════
  getLostItems(params?: any): Observable<any> {
    return this.http.get(`${this.api}/lost-items`, { params });
  }
  createLostItem(item: any): Observable<any> {
    return this.http.post(`${this.api}/lost-items`, item);
  }
  updateLostItemStatus(id: number, status: string): Observable<any> {
    return this.http.patch(`${this.api}/lost-items/${id}/status`, { status });
  }

  private getHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    });
  }

  private getHeadersNoContentType(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      Authorization: `Bearer ${token}`,
    });
  }

  deleteLostItem(id: number): Observable<any> {
    return this.http.delete(`${this.api}/lost-items/${id}`);
  }

  // ═══ Reports (unified) ════════════════════════════════════════════════════
  /** Approve a report → status becomes 'unclaimed' (publicly visible) */
  approveReport(id: number): Observable<any> {
    return this.http.put(`${this.api}/reports/${id}/approve`, {});
  }
  /** Reject a report → status becomes 'rejected' */
  rejectReport(id: number): Observable<any> {
    return this.http.put(`${this.api}/reports/${id}/reject`, {});
  }
  /** Mark report as claimed → atomically syncs linked claims too */
  markReportAsClaimed(id: number): Observable<any> {
    return this.http.put(`${this.api}/reports/${id}/claimed`, {});
  }
  /** Delete a report (admin) */
  deleteReport(id: number): Observable<any> {
    return this.http.delete(`${this.api}/reports/${id}`);
  }

  // ═══ Claims ════════════════════════════════════════════════════════════════
  getClaims(params?: any): Observable<any> {
    return this.http.get(`${this.api}/claims`, { params });
  }
  /**
   * Submit a new claim.
   * Required fields: report_id, item_name, proof_description, contact_number
   * Optional: proof_image
   */
  createClaim(claimData: any): Observable<any> {
    // If it's FormData, it needs boundary headers automatically set by browser
    const isFormData = claimData instanceof FormData;
    const headers = isFormData ? this.getHeadersNoContentType() : this.getHeaders();
    return this.http.post(`${this.api}/claims`, claimData, { headers });
  }
  updateClaimStatus(id: number, status: string, note?: string): Observable<any> {
    return this.http.patch(`${this.api}/claims/${id}/status`, { status, note });
  }
  deleteClaim(id: number): Observable<any> {
    return this.http.delete(`${this.api}/claims/${id}`);
  }
  getLinkedClaims(foundItemId: number): Observable<any> {
    return this.http.get(`${this.api}/found-items/${foundItemId}/claims`);
  }

  // ═══ Notifications ════════════════════════════════════════════════════════
  getNotifications(email?: string): Observable<any> {
    const params: any = {};
    if (email) params['email'] = email;
    return this.http.get(`${this.api}/notifications`, { params });
  }
  markNotificationRead(id: number): Observable<any> {
    return this.http.patch(`${this.api}/notifications/${id}/read`, {});
  }
  markAllNotificationsRead(): Observable<any> {
    return this.http.patch(`${this.api}/notifications/read-all`, {});
  }

  // ═══ Profile / Auth ═══════════════════════════════════════════════════════
  updateProfile(data: { name: string; profile_image?: string }): Observable<any> {
    return this.http.put(`${this.api}/auth/profile`, data);
  }
  changePassword(currentPassword: string, newPassword: string): Observable<any> {
    return this.http.put(`${this.api}/auth/change-password`, { currentPassword, newPassword });
  }
  getProfile(): Observable<any> {
    return this.http.get(`${this.api}/auth/profile`);
  }

  // ═══ Admin: Users ══════════════════════════════════════════════════════════
  getUsers(): Observable<any> {
    return this.http.get(`${this.api}/auth/users`);
  }
  deleteUser(id: number): Observable<any> {
    return this.http.delete(`${this.api}/auth/users/${id}`);
  }
  updateUser(id: number, data: { name: string; role?: string }): Observable<any> {
    return this.http.put(`${this.api}/auth/users/${id}`, data);
  }
}
