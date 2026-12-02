import { Component, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { IonContent, IonInput, IonButton, IonIcon, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  heartCircleOutline,
  logInOutline,
  eyeOutline,
  eyeOffOutline
} from 'ionicons/icons';

@Component({
  selector: 'app-login',
  templateUrl: './login.page.html',
  styleUrls: ['./login.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    HttpClientModule,
    IonContent,
    IonInput,
    IonButton,
    IonIcon
  ]
})
export class LoginPage {
  credentials = signal({ username: '', password: '' });
  isSubmitting = signal<boolean>(false);
  showPassword = signal<boolean>(false);

  constructor(
    private router: Router,
    private http: HttpClient,
    private toastController: ToastController
  ) {
    addIcons({
      'heart-circle-outline': heartCircleOutline,
      'log-in-outline': logInOutline,
      'eye-outline': eyeOutline,
      'eye-off-outline': eyeOffOutline
    });
  }

  updateField(field: 'username' | 'password', value: string): void {
    this.credentials.update((current) => ({
      ...current,
      [field]: value
    }));
  }

  togglePasswordVisibility(): void {
    this.showPassword.update((prev) => !prev);
  }

  async onLogin(): Promise<void> {
    if (this.isSubmitting()) return;

    const currentCreds = this.credentials();
    const username = currentCreds.username.trim();
    const password = currentCreds.password;

    if (!username || !password) {
      await this.presentToast('Please fill in both username and password.', 'danger');
      return;
    }

    this.isSubmitting.set(true);

    this.http.post<any>('http://localhost:8000/api/auth/login', { username, password }).subscribe({
      next: async (response) => {
        this.isSubmitting.set(false);

        if (!response || response.success !== true || !response.user) {
          await this.presentToast(response?.message || 'Invalid username or password!', 'danger');
          return;
        }

        const user = response.user;
        localStorage.setItem('nutribantay_user', JSON.stringify(user));
        localStorage.setItem('nutribantay_user_id', String(user.id));
        localStorage.setItem('nutribantay_role', String(user.role || 'User'));

        this.credentials.set({ username: '', password: '' });
        this.showPassword.set(false);
        await this.presentToast(response.message || 'Login successful!');

        if (String(user.role || '').toLowerCase() === 'admin') {
          this.router.navigate(['/admin-home']);
        } else {
          this.router.navigate(['/home']);
        }
      },
      error: async (err) => {
        this.isSubmitting.set(false);
        const errorMsg = err?.error?.detail || err?.error?.message || 'Unable to connect to server.';
        await this.presentToast(errorMsg, 'danger');
      }
    });
  }

  async presentToast(message: string, color: string = 'success') {
    const toast = await this.toastController.create({
      message: message,
      duration: 2000,
      position: 'bottom',
      color: color,
      mode: 'ios',
      cssClass: 'custom-toast'
    });
    await toast.present();
  }

  onCancel(): void {
    this.credentials.set({ username: '', password: '' });
    this.showPassword.set(false);
    this.router.navigate(['/home']);
  }

  goToRegister(): void {
    this.router.navigate(['/register']);
  }
}