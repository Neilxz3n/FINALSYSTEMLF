import { Injectable, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

@Injectable({
  providedIn: 'root'
})
export class DataService {
  private isBrowser: boolean;

  constructor(@Inject(PLATFORM_ID) platformId: object) {
    this.isBrowser = isPlatformBrowser(platformId);
    if (!this.isBrowser) return; // Skip localStorage during SSR
    // All data comes from the backend API — no hardcoded examples
  }

  getItems() {
    return JSON.parse(localStorage.getItem('reports') || '[]');
  }

  addItem(item: any) {
    const items = this.getItems();
    items.unshift(item);
    localStorage.setItem('reports', JSON.stringify(items));
  }

  updateItem(updatedItem: any) {
    const items = this.getItems();
    const index = items.findIndex((i: any) =>
      i.name === updatedItem.name && i.reportedBy === updatedItem.reportedBy
    );
    if (index !== -1) {
      items[index] = updatedItem;
      localStorage.setItem('reports', JSON.stringify(items));
    }
  }

  deleteItem(itemToDelete: any) {
    const items = this.getItems();
    const filtered = items.filter((i: any) =>
      !(i.name === itemToDelete.name && i.reportedBy === itemToDelete.reportedBy && i.description === itemToDelete.description)
    );
    localStorage.setItem('reports', JSON.stringify(filtered));
  }

  getNotifications() {
    return JSON.parse(localStorage.getItem('notifications') || '[]');
  }

  addNotification(notification: any) {
    const notifs = this.getNotifications();
    notifs.unshift({ ...notification, read: false });
    localStorage.setItem('notifications', JSON.stringify(notifs));
  }

  getActivities(): any[] {
    if (!this.isBrowser) return [];
    return JSON.parse(localStorage.getItem('activities') || '[]');
  }

  addActivity(action: string, itemName: string, user: string) {
    if (!this.isBrowser) return;
    const activities = this.getActivities();
    activities.unshift({
      action,
      itemName,
      user,
      date: new Date()
    });
    localStorage.setItem('activities', JSON.stringify(activities.slice(0, 100)));
  }

  // Format an action-failure toast message when we keep optimistic changes
  formatRollbackToast(actionLabel: string, err: any): string {
    const verb = actionLabel === 'approved'
      ? 'approve'
      : actionLabel === 'rejected'
      ? 'reject'
      : actionLabel === 'claimed'
      ? 'mark as claimed'
      : actionLabel;
    const errorMessage = err?.error?.message || err?.message || 'Server error';
    return `Failed to ${verb} item: ${errorMessage}. Backend sync failed; action remains local until the server is reachable.`;
  }
}