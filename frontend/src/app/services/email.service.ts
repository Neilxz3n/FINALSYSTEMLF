import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, of } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';

export type ClaimStatus = 'approved' | 'rejected' | 'claimed';

export interface EmailResult {
  success: boolean;
  message: string;
  detail?: string;
}

@Injectable({ providedIn: 'root' })
export class EmailService {
  private apiUrl = environment.apiUrl;

  constructor(private http: HttpClient) {}

  /**
   * Sends a claim status email to the claimant via the backend mailer.
   * Returns an Observable<EmailResult> so callers can show success/error UI.
   */
  sendClaimNotification(
    to: string,
    name: string,
    itemName: string,
    status: ClaimStatus,
    note: string = '',
    itemType: 'claim' | 'report' = 'claim',
  ): Observable<EmailResult> {
    // Guard — no valid email address
    if (!to || !to.includes('@')) {
      console.warn(`⚠️ Email skipped — invalid address: "${to}"`);
      return of({
        success: false,
        message: `No valid email address found for this recipient (got: "${to || 'empty'}")`,
      });
    }

    return this.http
      .post<EmailResult>(`${this.apiUrl}/email/claim-status`, {
        to,
        name,
        itemName,
        status,
        note,
        itemType,
      })
      .pipe(
        tap((res) => console.log(`📧 Email [${status}/${itemType}] sent to ${to}:`, res.message)),
        catchError((err) => {
          const msg =
            err?.error?.message || err?.error?.detail || err.message || 'Backend unreachable';
          console.error(`❌ Email failed to ${to}:`, msg);
          return of({ success: false, message: msg });
        }),
      );
  }
}
