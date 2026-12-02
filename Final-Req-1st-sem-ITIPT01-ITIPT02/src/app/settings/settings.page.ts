import { Component, OnInit, computed, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonContent,
  IonButtons,
  IonButton,
  IonIcon,
  IonItem,
  IonLabel,
  IonToggle,
  IonModal,
  IonList,
  IonSearchbar,
  AlertController,
  ToastController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  arrowBackOutline,
  personCircleOutline,
  archiveOutline,
  locationOutline,
  moonOutline,
  notificationsOutline,
  shieldCheckmarkOutline,
  logOutOutline,
  personAddOutline
} from 'ionicons/icons';

@Component({
  selector: 'app-settings',
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    HttpClientModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    RouterLink,
    IonContent,
    IonButtons,
    IonButton,
    IonIcon,
    IonItem,
    IonLabel,
    IonToggle,
    IonModal,
    IonList,
    IonSearchbar
  ]
})
export class SettingsPage implements OnInit {
  healthWorkerName = signal<string>('Administrator');
  assignedStation = signal<string>('Barangay Health Station');
  userRole = signal<string>(localStorage.getItem('nutribantay_role') || 'Admin');
  currentUserId = signal<number>(Number(localStorage.getItem('nutribantay_user_id') || 0));
  originalAdminId = signal<number | null>(null);

  isAdmin = computed(() => this.userRole().toLowerCase() === 'admin');
  isOriginalAdmin = computed(() => {
    const isAdminUser = this.isAdmin();
    const origId = this.originalAdminId();
    return isAdminUser && origId !== null && this.currentUserId() === origId;
  });

  darkMode = signal<boolean>(false);
  notifications = signal<boolean>(true);

  isPromoteModalOpen = signal<boolean>(false);
  searchQuery = signal<string>('');
  usersList = signal<any[]>([]);

  regularUsers = computed(() =>
    this.usersList().filter(u => String(u.role || '').toLowerCase() !== 'admin')
  );

  otherAdmins = computed(() =>
    this.usersList().filter(
      u => String(u.role || '').toLowerCase() === 'admin' && Number(u.id) !== this.currentUserId()
    )
  );

  private matchesNameSearch(user: any, query: string): boolean {
    if (!query) return true;
    const firstName = String(user.first_name || '').trim().toLowerCase();
    const lastName = String(user.last_name || '').trim().toLowerCase();
    const fullNameFirstLast = `${firstName} ${lastName}`.trim();
    const fullNameLastFirst = `${lastName}, ${firstName}`.trim();

    return (
      lastName.includes(query) ||
      firstName.includes(query) ||
      fullNameFirstLast.includes(query) ||
      fullNameLastFirst.includes(query)
    );
  }

  filteredRegularUsers = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    return this.regularUsers().filter(u => this.matchesNameSearch(u, q));
  });

  filteredOtherAdmins = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    return this.otherAdmins().filter(adm => this.matchesNameSearch(adm, q));
  });

  promotingUserId = signal<number | null>(null);

  constructor(
    private router: Router,
    private http: HttpClient,
    private alertController: AlertController,
    private toastController: ToastController
  ) {
    addIcons({
      'arrow-back-outline': arrowBackOutline,
      'person-circle-outline': personCircleOutline,
      'location-outline': locationOutline,
      'moon-outline': moonOutline,
      'notifications-outline': notificationsOutline,
      'shield-checkmark-outline': shieldCheckmarkOutline,
      'log-out-outline': logOutOutline,
      'archive-outline': archiveOutline,
      'person-add-outline': personAddOutline
    });
  }

  ngOnInit(): void {
    const savedDarkMode = localStorage.getItem('nutribantay_dark_mode') === 'true';
    this.darkMode.set(savedDarkMode);
    document.body.classList.toggle('dark', savedDarkMode);

    const savedRole = localStorage.getItem('nutribantay_role');
    if (savedRole) {
      this.userRole.set(savedRole);
    }

    const savedId = Number(localStorage.getItem('nutribantay_user_id') || 0);
    if (savedId) {
      this.currentUserId.set(savedId);
    }

    const rawUser = localStorage.getItem('nutribantay_user');
    if (rawUser) {
      try {
        const parsed = JSON.parse(rawUser);
        const fullName = `${parsed.first_name || parsed.firstName || ''} ${parsed.last_name || parsed.lastName || ''}`.trim();
        if (fullName) {
          this.healthWorkerName.set(fullName);
        }
      } catch {
        // Keep default name if storage entry is not JSON
      }
    }

    if (this.isAdmin()) {
      this.fetchUsers();
    }
  }

  toggleDarkMode(event: any): void {
    const checked = event.detail.checked;
    this.darkMode.set(checked);
    document.body.classList.toggle('dark', checked);
    localStorage.setItem('nutribantay_dark_mode', checked.toString());
  }

  openPromoteModal(): void {
    if (!this.isOriginalAdmin()) {
      this.presentToast('Only the original admin can manage user roles.', 'danger');
      return;
    }
    this.searchQuery.set('');
    this.isPromoteModalOpen.set(true);
    this.fetchUsers();
  }

  closePromoteModal(): void {
    this.isPromoteModalOpen.set(false);
  }

  onSearchChange(event: any): void {
    this.searchQuery.set(String(event?.detail?.value || ''));
  }

  clearSearch(): void {
    this.searchQuery.set('');
  }

  fetchUsers(): void {
    const adminId = localStorage.getItem('nutribantay_user_id') || '';
    this.http
      .get<any>('http://localhost:8000/api/users', {
        headers: { 'X-User-Id': adminId }
      })
      .subscribe({
        next: (res) => {
          if (res && res.success) {
            const list = res.data || [];
            this.usersList.set(list);

            const admins = list
              .filter((u: any) => String(u.role || '').toLowerCase() === 'admin' && u.is_active == 1)
              .sort((a: any, b: any) => Number(a.id) - Number(b.id));

            if (admins.length > 0) {
              this.originalAdminId.set(Number(admins[0].id));
            }
          }
        },
        error: async (err) => {
          if (err?.status === 403) {
            this.originalAdminId.set(null);
            return;
          }
          const msg = err?.error?.detail || 'Failed to load users list.';
          await this.presentToast(msg, 'danger');
        }
      });
  }

  async confirmRoleChange(targetUser: any, newRole: 'Admin' | 'User'): Promise<void> {
    if (this.promotingUserId() !== null) return;

    const isPromoting = newRole === 'Admin';
    const alert = await this.alertController.create({
      header: isPromoting ? 'Confirm Admin Promotion' : 'Confirm Revoke Admin',
      message: isPromoting
        ? `Are you willing to promote @${targetUser.username} to Admin? Enter your admin password to confirm.`
        : `Are you sure you want to revoke Admin access from @${targetUser.username} and set role back to User? Enter your admin password to confirm.`,
      inputs: [
        {
          name: 'adminPassword',
          type: 'password',
          placeholder: 'Enter your admin password'
        }
      ],
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel'
        },
        {
          text: isPromoting ? 'Confirm Promote' : 'Revoke Access',
          handler: (data) => {
            const enteredPassword = String(data?.adminPassword || '');
            if (!enteredPassword) {
              this.presentToast('Please enter your admin password.', 'danger');
              return false;
            }
            this.executeRoleUpdate(targetUser, newRole, enteredPassword);
            return true;
          }
        }
      ]
    });

    await alert.present();
  }

  private executeRoleUpdate(targetUser: any, newRole: 'Admin' | 'User', adminPassword: string): void {
    const adminId = localStorage.getItem('nutribantay_user_id') || '';
    if (!adminId) {
      this.presentToast('Admin session not found. Please log in again.', 'danger');
      return;
    }

    this.promotingUserId.set(targetUser.id);

    this.http
      .put<any>(
        `http://localhost:8000/api/users/${targetUser.id}/role`,
        { role: newRole, adminPassword },
        { headers: { 'X-User-Id': adminId } }
      )
      .subscribe({
        next: async (res) => {
          this.promotingUserId.set(null);
          if (res && res.success) {
            const msg =
              newRole === 'Admin'
                ? `@${targetUser.username} has been promoted to Admin!`
                : `Admin privilege revoked from @${targetUser.username}.`;
            await this.presentToast(msg, 'success');
            this.fetchUsers();
          } else {
            await this.presentToast(res?.message || 'Unable to update user role.', 'danger');
          }
        },
        error: async (err) => {
          this.promotingUserId.set(null);
          const msg = err?.error?.detail || err?.error?.message || 'Failed to update user role.';
          await this.presentToast(msg, 'danger');
        }
      });
  }

  async presentToast(message: string, color: string = 'success'): Promise<void> {
    const toast = await this.toastController.create({
      message,
      duration: 2000,
      position: 'bottom',
      color,
      mode: 'ios'
    });
    await toast.present();
  }

  async confirmLogout(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Confirm Logout',
      message: 'Are you sure you want to log out from the NutriBantay system?',
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel',
          cssClass: 'secondary'
        },
        {
          text: 'Log Out',
          role: 'destructive',
          handler: () => {
            localStorage.removeItem('nutribantay_user');
            localStorage.removeItem('nutribantay_user_id');
            localStorage.removeItem('nutribantay_role');
            this.router.navigate(['/login']);
          }
        }
      ]
    });

    await alert.present();
  }

  goBack(): void {
    this.router.navigate(['/admin-home']);
  }

  goToArchive(): void {
    this.router.navigate(['/archive']);
  }

  toggleNotifications(event: any): void {
    this.notifications.set(event.detail.checked);
    console.log('Notifications toggled:', event.detail.checked);
  }
}