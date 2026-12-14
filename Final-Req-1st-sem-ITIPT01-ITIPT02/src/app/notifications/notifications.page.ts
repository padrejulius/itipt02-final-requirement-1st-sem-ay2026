import { Component, OnInit, ChangeDetectorRef, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonBackButton,
  IonIcon,
  AlertController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  arrowBack,
  calendarOutline,
  notificationsOffOutline,
  notificationsOutline,
  trashOutline
} from 'ionicons/icons';

export interface NotificationItem {
  id?: number | string;
  title?: string;
  message: string;
  senderName?: string;
  childName?: string;
  purok?: string;
  date?: string;
  status?: string;
}

@Component({
  selector: 'app-notifications',
  templateUrl: './notifications.page.html',
  styleUrls: ['./notifications.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    HttpClientModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonContent,
    IonButtons,
    IonBackButton,
    IonIcon
  ]
})
export class NotificationsPage implements OnInit {
  private readonly apiBase = 'http://localhost:8000/api';

  notifications = signal<NotificationItem[]>([]);
  isLoading = signal<boolean>(false);

  constructor(
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private alertController: AlertController
  ) {
    addIcons({
      'arrow-back': arrowBack,
      'calendar-outline': calendarOutline,
      'notifications-off-outline': notificationsOffOutline,
      'notifications-outline': notificationsOutline,
      'trash-outline': trashOutline
    });
  }

  ngOnInit(): void {
    this.loadNotifications();
  }

  ionViewWillEnter(): void {
    this.loadNotifications();
  }

  loadNotifications(): void {
    this.isLoading.set(true);

    this.http.get<any>(`${this.apiBase}/admin/requests`).subscribe({
      next: (response) => {
        const rawList = Array.isArray(response)
          ? response
          : Array.isArray(response?.data)
            ? response.data
            : Array.isArray(response?.requests)
              ? response.requests
              : [];

        const mapped: NotificationItem[] = rawList.map((item: any) => ({
          id: item.id,
          title: item.title || item.request_type || 'Schedule Request',
          message: item.message || item.details || '',
          senderName: item.senderName || item.sender_name || item.user_name || 'User',
          childName: item.childName || item.child_name || '',
          purok: item.purok || '',
          date: item.date || item.created_at || item.sched_date || '',
          status: item.status || 'Pending'
        }));

        this.notifications.set(mapped);
        this.isLoading.set(false);
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error loading notifications:', err);
        this.notifications.set([]);
        this.isLoading.set(false);
        this.cdr.detectChanges();
      }
    });
  }

  async openRequestDetail(item: NotificationItem): Promise<void> {
    (document.activeElement as HTMLElement | null)?.blur();

    const sender = String(item.senderName || 'User').trim();
    const child = String(item.childName || '').trim();
    const purok = String(item.purok || '').trim();

    let senderLine = `From: ${sender}`;
    if (child && child.toLowerCase() !== sender.toLowerCase()) {
      senderLine += ` • Child: ${child}`;
    }
    if (purok) {
      senderLine += ` (${purok})`;
    }

    const formattedLines = String(item.message || '')
      .split('|')
      .map(p => p.trim())
      .filter(Boolean)
      .join('\n');

    const currentStatus = String(item.status || 'Pending').trim();
    const normalizedStatus = currentStatus.toLowerCase();
    const isAlreadyAccepted = normalizedStatus === 'accepted';
    const isAlreadyDeclined = normalizedStatus === 'declined';

    if (item.id && normalizedStatus === 'pending') {
      this.http.put<any>(`${this.apiBase}/admin/requests/${item.id}/read`, {}).subscribe({
        next: () => {
          this.notifications.update(list =>
            list.map(n => (n.id === item.id ? { ...n, status: 'Read' } : n))
          );
          this.cdr.detectChanges();
        },
        error: (err) => {
          console.error('Error marking request as read:', err);
        }
      });
    }

    const buttons: any[] = [];

    if (!isAlreadyAccepted && !isAlreadyDeclined && item.id) {
      buttons.push({
        text: 'Accept',
        handler: () => {
          this.acceptRequest(item);
        }
      });

      buttons.push({
        text: 'Decline',
        role: 'destructive',
        handler: () => {
          this.declineRequest(item);
        }
      });
    }

    buttons.push({
      text: 'Close',
      role: 'cancel'
    });

    const displayStatus = isAlreadyAccepted
      ? 'Accepted'
      : isAlreadyDeclined
        ? 'Declined'
        : 'Read';

    const alert = await this.alertController.create({
      header: item.title || 'Schedule Request',
      subHeader: senderLine,
      message: `${formattedLines || item.message}\n\nStatus: ${displayStatus}`,
      cssClass: 'schedule-detail-alert',
      buttons
    });

    await alert.present();
  }

  private acceptRequest(item: NotificationItem): void {
    if (!item.id) return;

    this.http.put<any>(`${this.apiBase}/admin/requests/${item.id}/accept`, {}).subscribe({
      next: () => {
        this.notifications.update(list =>
          list.map(n => (n.id === item.id ? { ...n, status: 'Accepted' } : n))
        );
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error accepting request:', err);
      }
    });
  }

  private declineRequest(item: NotificationItem): void {
    if (!item.id) return;

    this.http.put<any>(`${this.apiBase}/admin/requests/${item.id}/decline`, {}).subscribe({
      next: () => {
        this.notifications.update(list =>
          list.map(n => (n.id === item.id ? { ...n, status: 'Declined' } : n))
        );
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error declining request:', err);
      }
    });
  } 


 async deleteAdminNotification(item: NotificationItem, event: Event): Promise<void> {
    event.stopPropagation();
    if (!item.id) return;

    const confirmAlert = await this.alertController.create({
      header: 'Delete Notification',
      message: 'Remove this request from your notifications list?',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            this.http.delete<any>(`${this.apiBase}/admin/requests/${item.id}`).subscribe({
              next: () => {
                this.notifications.update(list => list.filter(n => n.id !== item.id));
                this.cdr.detectChanges();
              },
              error: (err) => {
                console.error('Error deleting admin request:', err);
              }
            });
          }
        }
      ]
    });

    await confirmAlert.present();
  }
}