import { Component, OnInit, OnDestroy, Inject, PLATFORM_ID, HostListener, ChangeDetectorRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { DataService } from '../../services/data';
import { ApiService } from '../../services/api.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-claim-request',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './claim-request.html',
  styleUrls: ['./claim-request.css'],
})
export class ClaimRequestComponent implements OnInit, OnDestroy {
  private isBrowser: boolean;
  private refreshSub?: Subscription;

  constructor(
    private router: Router,
    private dataService: DataService,
    private apiService: ApiService,
    private cdr: ChangeDetectorRef,
    @Inject(PLATFORM_ID) platformId: object,
  ) {
    this.isBrowser = isPlatformBrowser(platformId);
  }

  welcomeName: string = '';
  email: string = '';
  profileImage: string = '';
  hideSidebar: boolean = false;
  loading: boolean = false;
  showSuccessModal: boolean = false;

  claim: any = this.resetClaim();
  myClaims: any[] = [];

  ngOnInit(): void {
    if (!this.isBrowser) return;
    const sessionStr = localStorage.getItem('sessionUser');
    if (!sessionStr) {
      this.router.navigate(['/login']);
      return;
    }
    const sessionUser = JSON.parse(sessionStr);
    this.email = sessionUser.email;
    this.profileImage = localStorage.getItem(`profileImage_${this.email}`) || '';
    this.welcomeName =
      localStorage.getItem('welcomeName') || sessionUser.name || this.email.split('@')[0];
    
    // ── READ PASSED ITEM DATA ──
    const navigation = this.router.getCurrentNavigation();
    const passedItem = navigation?.extras?.state?.['item'];
    
    if (passedItem) {
      this.claim = {
        ...this.resetClaim(),
        itemId: passedItem.id,
        itemName: passedItem.name,
        category: passedItem.category,
        itemImage: passedItem.photo,
        reportedLocation: passedItem.location,
        lostLocation: passedItem.location || '',
        reportDate: passedItem.date,
        dateLost: passedItem.date ? new Date(passedItem.date).toISOString().substring(0, 10) : '',
        reporterEmail: passedItem.reportedBy,
        ownerName: sessionUser.name || this.welcomeName,
        itemType: passedItem.type || 'found',
        description: passedItem.description || ''
      };
    } else {
      // Default owner info if no item passed
      this.claim.ownerName = sessionUser.name || this.welcomeName;
    }

    this.loadMyClaims();
    this.refreshSub = this.apiService.refresh$.subscribe(() => {
      this.loadMyClaims();
    });
  }

  ngOnDestroy() {
    if (this.refreshSub) {
      this.refreshSub.unsubscribe();
    }
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent) {
    if (!this.isBrowser) return;
    if (event.key === 'claims') {
      this.loadMyClaims();
    }
  }

  loadMyClaims() {
    if (!this.isBrowser) return;
    this.apiService.getClaims().subscribe({
      next: (res: any) => {
        if (res?.success && res?.data) {
          const claimItems = res.data.map((c: any) => ({
            id: c.id,
            name: c.item_name || 'Unnamed',
            item_name: c.item_name || 'Unnamed',
            status: c.status || 'pending',
            date: c.created_at,
            reportedBy: c.claimant_email || c.reporter_email || '',
            type: 'claim_request',
            // JOIN-resolved: prefer claim's location, fall back to linked report
            location: c.location || c.report_location || '',
            reportedLocation: c.location || c.report_location || '',
            // JOIN-resolved: prefer claim description, fall back to report's
            description: c.description || c.report_description || '',
            claimDescription: c.description || c.report_description || '',
            // Proof image; fall back to linked report's photo
            proof_image: c.proof_image || '',
            photo: c.proof_image || c.report_photo || '',
            report_photo: c.report_photo || '',
            contact_number: c.contact_number || '',
            contactNumber: c.contact_number || '',
            claimant_name: c.claimant_name || '',
            claimantName: c.claimant_name || '',
            claimant_email: c.claimant_email || '',
            claimantEmail: c.claimant_email || '',
            additional_notes: c.additional_notes || '',
            additionalNotes: c.additional_notes || '',
            lost_date: c.lost_date || '',
            lostDate: c.lost_date || '',
            claim_date: c.claim_date || c.created_at,
            reportId: c.found_item_id || c.lost_item_id || c.report_id || null,
            found_item_id: c.found_item_id || null,
            lost_item_id: c.lost_item_id || null,
            report_status: c.report_status || null,
          }));
          // ── RESILIENT MERGE LOGIC FOR INSTANT UI UPDATES ──
          const localClaims = JSON.parse(localStorage.getItem('claims') || '[]');
          const pendingLocalOnly = localClaims.filter((lc: any) => 
            lc.status === 'pending' && !claimItems.some((bc: any) => bc.id === lc.id)
          );
          const mergedClaims = [...pendingLocalOnly, ...claimItems];

          this.myClaims = mergedClaims.filter((c: any) => c.reportedBy === this.email);
          localStorage.setItem('claims', JSON.stringify(mergedClaims));
        } else {
          this.loadMyClaimsFromLocalStorage();
        }
        this.processStatusClasses();
      },
      error: () => {
        this.loadMyClaimsFromLocalStorage();
        this.processStatusClasses();
      }
    });
  }

  private loadMyClaimsFromLocalStorage() {
    const allClaims = JSON.parse(localStorage.getItem('claims') || '[]');
    this.myClaims = allClaims.filter((c: any) => c.reportedBy === this.email);
  }

  private processStatusClasses() {
    this.myClaims = this.myClaims.map(c => ({
      ...c,
      statusClass: c.status?.toLowerCase() || 'pending'
    }));
  }

  getStatusIcon(status: string): string {
    switch (status) {
      case 'approved': return 'fas fa-check-circle';
      case 'rejected': return 'fas fa-times-circle';
      default: return 'fas fa-clock';
    }
  }

  trackById(index: number, item: any) {
    return item.id || index;
  }

  toggleSidebar() {
    this.hideSidebar = !this.hideSidebar;
  }

  resetClaim() {
    return {
      itemId: null,
      itemName: '',
      itemType: 'found',
      category: '',
      itemImage: '',
      reportedLocation: '',
      reportDate: '',
      reporterEmail: '',
      ownerName: '',
      contactNumber: '',
      dateLost: '',
      lostLocation: '',
      description: '',
      additionalNotes: '',
      proofImage: null,
    };
  }

  onFileSelected(event: any) {
    const file = event.target.files[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        this.claim.proofImage = e.target.result;
        this.cdr.detectChanges(); // Force UI update since FileReader runs outside NgZone
      };
      reader.readAsDataURL(file);
    }
  }

  submitClaim() {
    if (!this.claim.itemName) {
      alert('Please provide the Item Name.');
      return;
    }
    if (!this.claim.description) {
      alert('Please provide a description or proof of ownership.');
      return;
    }
    if (!this.claim.contactNumber) {
      alert('Please provide your Contact Number.');
      return;
    }
    if (!this.claim.proofImage) {
      alert('Please upload a Proof Image.');
      return;
    }

    const payload = {
      item_name: this.claim.itemName,
      item_type: this.claim.itemType || 'found',
      category: this.claim.category,
      found_item_id: this.claim.itemType !== 'lost' && this.claim.itemId ? this.claim.itemId : null,
      lost_item_id: this.claim.itemType === 'lost' && this.claim.itemId ? this.claim.itemId : null,
      claimant_name: this.claim.ownerName,
      contact_number: this.claim.contactNumber,
      location: this.claim.lostLocation || this.claim.reportedLocation,
      claim_date: this.claim.dateLost || this.claim.reportDate,
      lost_date: this.claim.dateLost || this.claim.reportDate,
      description: this.claim.description,
      additional_notes: this.claim.additionalNotes,
      proof_image: this.claim.proofImage || '',
    };

    // Build the local record now so we can reference claim fields before reset
    const localRecord = {
      id: Date.now(),
      reportId: this.claim.itemId,
      name: this.claim.itemName,
      item_name: this.claim.itemName,
      status: 'pending',
      date: new Date().toISOString(),
      reportedBy: this.email,
      type: 'claim_request',
      location: this.claim.lostLocation || this.claim.reportedLocation,
      reportedLocation: this.claim.lostLocation || this.claim.reportedLocation,
      description: this.claim.description,
      claimDescription: this.claim.description,
      proof_image: this.claim.proofImage || '',
      photo: this.claim.proofImage || '',
      contact_number: this.claim.contactNumber,
      contactNumber: this.claim.contactNumber,
      claimant_name: this.claim.ownerName,
      claimantName: this.claim.ownerName,
      claimant_email: this.email,
      claimantEmail: this.email,
      additional_notes: this.claim.additionalNotes,
      additionalNotes: this.claim.additionalNotes,
      lost_date: this.claim.dateLost || this.claim.reportDate,
      lostDate: this.claim.dateLost || this.claim.reportDate,
      claim_date: new Date().toISOString(),
    };

    // ── OPTIMISTIC: save locally and show success IMMEDIATELY ──────────────
    this.syncClaimToLocalStorage(localRecord);
    this.dataService.addActivity('Claim Submitted', this.claim.itemName, this.email);
    this.showSuccessModal = true;   // instant feedback — no loading spinner

    // ── BACKGROUND: sync to backend silently (fire-and-forget) ─────────────
    this.apiService.createClaim(payload).subscribe({
      next: (res: any) => {
        // Update the local record with the real DB id
        if (res?.id) {
          const claims = JSON.parse(localStorage.getItem('claims') || '[]');
          const idx = claims.findIndex((c: any) => c.id === localRecord.id);
          if (idx !== -1) { claims[idx].id = res.id; localStorage.setItem('claims', JSON.stringify(claims)); }
        }
        this.apiService.triggerRefresh();
      },
      error: (err: any) => {
        // Already saved locally — just log, don't bother the user
        console.warn('Background claim sync failed (saved locally):', err?.message || err);
        this.apiService.triggerRefresh();
      }
    });
  }

  confirmSuccess() {
    this.showSuccessModal = false;
    this.router.navigate(['/dashboard']);
  }

  private syncClaimToLocalStorage(record: any): void {
    if (!this.isBrowser) return;
    const claims = JSON.parse(localStorage.getItem('claims') || '[]');
    claims.unshift(record);
    localStorage.setItem('claims', JSON.stringify(claims));
  }

  logout() {
    if (!this.isBrowser) return;
    localStorage.removeItem('sessionUser');
    localStorage.removeItem('role');
    this.router.navigate(['/login']);
  }
}
