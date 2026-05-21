import { Component, OnInit, OnDestroy, Inject, PLATFORM_ID, HostListener, ChangeDetectorRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule, Router } from '@angular/router';
import { DataService } from '../../services/data';
import { ApiService } from '../../services/api.service';
import { Subscription } from 'rxjs';

@Component({
  selector: 'app-report-items',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './report-items.html',
  styleUrls: ['./report-items.css'],
})
export class ReportItemsComponent implements OnInit, OnDestroy {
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
  viewMode: string = 'grid';

  successMsg: string = '';
  errorMsg: string = '';
  showSuccessModal: boolean = false;

  item: any = this.resetItem();
  myReports: any[] = [];
  previewImage: string | ArrayBuffer | null = null;

  ngOnInit() {
    if (!this.isBrowser) return;
    const sessionStr = localStorage.getItem('sessionUser');
    if (!sessionStr) {
      this.router.navigate(['/login']);
    } else {
      const sessionUser = JSON.parse(sessionStr);
      this.email = sessionUser.email;
      this.welcomeName =
        localStorage.getItem('welcomeName') || sessionUser.name || this.email.split('@')[0];
      this.profileImage = localStorage.getItem(`profileImage_${this.email}`) || '';

      this.loadMyReports();
      this.refreshSub = this.apiService.refresh$.subscribe(() => {
        this.loadMyReports();
      });
    }
  }

  ngOnDestroy() {
    if (this.refreshSub) {
      this.refreshSub.unsubscribe();
    }
  }

  @HostListener('window:storage', ['$event'])
  onStorageChange(event: StorageEvent) {
    if (!this.isBrowser) return;
    if (event.key === 'reports') {
      this.loadMyReports();
    }
  }

  loadMyReports() {
    if (!this.isBrowser) return;
    const allReports = JSON.parse(localStorage.getItem('reports') || '[]');
    this.myReports = allReports.filter((r: any) => r.reportedBy === this.email);

    // Process status classes - normalize 'available' and 'approved' to 'unclaimed'
    this.myReports = this.myReports.map(r => {
      const status = (r.status || 'unclaimed').toLowerCase();
      const statusClass = status === 'available' || status === 'approved' ? 'unclaimed' : status;
      return {
        ...r,
        statusClass
      };
    });
  }

  toggleView(mode: string) {
    this.viewMode = mode;
  }

  trackById(index: number, item: any) {
    return item.id || index;
  }

  toggleSidebar() {
    this.hideSidebar = !this.hideSidebar;
  }

  resetItem() {
    return {
      photo: '',
      name: '',
      category: '',
      location: '',
      status: 'unclaimed',
      date: '',
      type: 'found',
      description: '',
      reportedBy: '',
    };
  }

  onFileSelected(event: any) {
    const file = event.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.errorMsg = 'Please select an image file only!';
      this.cdr.detectChanges();
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      this.errorMsg = 'Image file must be smaller than 5MB.';
      this.cdr.detectChanges();
      return;
    }

    const reader = new FileReader();
    reader.onload = (e: any) => {
      this.previewImage = e.target.result;  // base64 string
      this.item.photo = e.target.result;
      this.errorMsg = '';
      // FileReader fires outside Angular's zone — force an immediate re-render
      this.cdr.detectChanges();
    };
    reader.onerror = () => {
      this.errorMsg = 'Failed to process image.';
      this.cdr.detectChanges();
    };
    reader.readAsDataURL(file);
  }

  clearImage() {
    this.previewImage = null;
    this.item.photo = '';
  }

  addItem() {
    this.successMsg = '';
    this.errorMsg = '';

    if (!this.item.name || !this.item.category || !this.item.location || !this.item.date) {
      this.errorMsg = 'Please complete all required fields: Name, Category, Location, and Date.';
      return;
    }

    if (!this.email) {
      this.errorMsg = 'You must be logged in to submit a report.';
      return;
    }

    const itemType = this.item.type === 'lost' ? 'lost' : 'found';
    const reportItem = {
      id: Date.now(),
      ...this.item,
      photo: this.item.photo || '',
      reportedBy: this.email,
      status: 'pending',
      date: this.item.date,
      type: itemType,
    };

    const payload = {
      name: this.item.name.trim(),
      category: this.item.category,
      location: this.item.location.trim(),
      date: this.item.date,
      description: (this.item.description || '').trim(),
      photo: this.item.photo || '',
    };

    // ── OPTIMISTIC: save locally and show success IMMEDIATELY ──────────────
    // The UI responds instantly — no loading spinner, no waiting for the network.
    this.syncToLocalStorage(reportItem);
    this.dataService.addActivity('Report Submitted', reportItem.name, this.email);
    this.item = this.resetItem();
    this.previewImage = null;
    this.showSuccessModal = true;          // show modal right away

    // ── BACKGROUND: sync to backend silently (fire-and-forget) ─────────────
    const apiCall =
      itemType === 'lost'
        ? this.apiService.createLostItem(payload)
        : this.apiService.createFoundItem(payload);

    apiCall.subscribe({
      next: (res: any) => {
        // Update the local record with the real DB id so links work correctly
        if (res?.id) {
          const reports = JSON.parse(localStorage.getItem('reports') || '[]');
          const idx = reports.findIndex((r: any) => r.id === reportItem.id);
          if (idx !== -1) {
            reports[idx].id = res.id;
            localStorage.setItem('reports', JSON.stringify(reports));
          }
        }
        this.apiService.triggerRefresh();
      },
      error: (err: any) => {
        // Already saved locally — just log the error, don't bother the user
        console.warn('Background sync failed (item saved locally):', err?.message || err);
        this.apiService.triggerRefresh();
      },
    });
  }

  confirmSuccess() {
    this.showSuccessModal = false;
  }

  private syncToLocalStorage(item: any): void {
    if (!this.isBrowser) return;
    const reports = JSON.parse(localStorage.getItem('reports') || '[]');
    reports.unshift(item);
    localStorage.setItem('reports', JSON.stringify(reports));
  }

  logout() {
    if (!this.isBrowser) return;
    localStorage.removeItem('sessionUser');
    localStorage.removeItem('role');
    this.router.navigate(['/login']);
  }
}
