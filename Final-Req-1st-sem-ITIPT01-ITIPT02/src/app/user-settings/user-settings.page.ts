import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonContent,
  IonToggle,
  AlertController,
  ToastController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  arrowBackOutline,
  personCircleOutline,
  moonOutline,
  helpCircleOutline,
  chevronForwardOutline,
  shieldCheckmarkOutline,
  logOutOutline
} from 'ionicons/icons';

interface StoredUser {
  id?: number;
  username?: string;
  email?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  role?: string;
}

@Component({
  selector: 'app-user-settings',
  templateUrl: './user-settings.page.html',
  styleUrls: ['./user-settings.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    RouterModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonToggle
  ]
})
export class UserSettingsPage implements OnInit {
  private readonly darkModeKey = 'nutribantay_dark_mode';

  user: StoredUser | null = null;
  darkMode = false;

  constructor(
    private router: Router,
    private alertController: AlertController,
    private toastController: ToastController
  ) {
    addIcons({
      arrowBackOutline,
      personCircleOutline,
      moonOutline,
      helpCircleOutline,
      chevronForwardOutline,
      shieldCheckmarkOutline,
      logOutOutline
    });
  }

  ngOnInit(): void {
    const rawUser = localStorage.getItem('nutribantay_user');
    try {
      this.user = rawUser ? (JSON.parse(rawUser) as StoredUser) : null;
    } catch {
      this.user = null;
    }

    this.darkMode = localStorage.getItem(this.darkModeKey) === 'true';
    document.body.classList.toggle('dark', this.darkMode);
  }

  get displayName(): string {
    const combined = `${this.user?.first_name || ''} ${this.user?.last_name || ''}`.trim();
    return this.user?.full_name || combined || this.user?.username || 'Regular User';
  }

  get email(): string {
    return this.user?.email || 'No email available';
  }

  get username(): string {
    return this.user?.username || 'user';
  }

  get roleLabel(): string {
    const rawRole = String(this.user?.role || localStorage.getItem('nutribantay_role') || 'User');
    return rawRole.toLowerCase() === 'admin' ? 'User' : rawRole;
  }

  onToggleDarkMode(event: CustomEvent): void {
    this.darkMode = Boolean(event.detail.checked);
    localStorage.setItem(this.darkModeKey, String(this.darkMode));
    document.body.classList.toggle('dark', this.darkMode);
  }

  async openSupportInfo(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'User Access Info',
      message:
        'Your account can view records linked to your user profile and send requests to the Barangay Health Station.',
      buttons: ['OK']
    });
    await alert.present();
  }

  async confirmLogout(): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Confirm Logout',
      message: 'Are you sure you want to log out of your account?',
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel'
        },
        {
          text: 'Logout',
          role: 'destructive',
          handler: () => {
            this.performLogout();
          }
        }
      ]
    });

    await alert.present();
  }

  private async performLogout(): Promise<void> {
    localStorage.removeItem('nutribantay_user');
    localStorage.removeItem('nutribantay_user_id');
    localStorage.removeItem('nutribantay_role');

    const toast = await this.toastController.create({
      message: 'You have been logged out.',
      duration: 1500,
      position: 'bottom',
      color: 'success',
      mode: 'ios'
    });
    await toast.present();

    await this.router.navigate(['/login']);
  }
}