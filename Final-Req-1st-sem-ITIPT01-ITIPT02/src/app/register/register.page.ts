import { Component, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { IonContent, IonInput, IonButton, IonIcon, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { personAddOutline, checkmarkCircleOutline } from 'ionicons/icons';

@Component({
  selector: 'app-register',
  templateUrl: './register.page.html',
  styleUrls: ['./register.page.scss'],
  standalone: true,
  imports: [CommonModule, FormsModule, HttpClientModule, IonContent, IonInput, IonButton, IonIcon]
})
export class RegisterPage implements OnInit {
  registrationData = signal({
    lastName: '',
    firstName: '',
    username: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  isSubmitting = signal<boolean>(false);

  constructor(
    private router: Router,
    private http: HttpClient,
    private toastController: ToastController
  ) {
    addIcons({
      'person-add-outline': personAddOutline,
      'checkmark-circle-outline': checkmarkCircleOutline
    });
  }

  ngOnInit(): void {
    const savedDarkMode = localStorage.getItem('nutribantay_dark_mode') === 'true';
    if (savedDarkMode) {
      document.body.classList.add('dark');
    }
  }

  updateField(
    field: 'lastName' | 'firstName' | 'username' | 'email' | 'password' | 'confirmPassword',
    value: string
  ): void {
    this.registrationData.update(current => ({
      ...current,
      [field]: value
    }));
  }

  async onRegister(): Promise<void> {
    if (this.isSubmitting()) return;

    const currentData = this.registrationData();
    const lastName = currentData.lastName.trim();
    const firstName = currentData.firstName.trim();
    const username = currentData.username.trim();
    const email = currentData.email.trim();
    const password = currentData.password;
    const confirmPassword = currentData.confirmPassword;

    if (!lastName || !firstName || !username || !email || !password || !confirmPassword) {
      const toast = await this.toastController.create({
        message: 'Please fill in all required fields.',
        duration: 2500,
        color: 'danger',
        position: 'bottom'
      });
      await toast.present();
      return;
    }

    if (password !== confirmPassword) {
      const toast = await this.toastController.create({
        message: 'Passwords do not match. Please check and try again.',
        duration: 2500,
        color: 'danger',
        position: 'bottom'
      });
      await toast.present();
      return;
    }

    const payload = {
      lastName,
      firstName,
      fullName: `${firstName} ${lastName}`,
      username,
      email,
      password
    };

    this.isSubmitting.set(true);

    this.http.post<any>('http://localhost:8000/api/auth/register', payload).subscribe({
      next: async (response) => {
        this.isSubmitting.set(false);

        if (response && response.success === false) {
          const toast = await this.toastController.create({
            message: response.message || 'Registration failed.',
            duration: 2500,
            color: 'danger',
            position: 'bottom'
          });
          await toast.present();
          return;
        }

        const toast = await this.toastController.create({
          message: response?.message || 'Account created successfully!',
          duration: 2000,
          color: 'success',
          position: 'bottom'
        });
        await toast.present();

        this.router.navigate(['/login']);
      },
      error: async (err) => {
        this.isSubmitting.set(false);
        const errorMsg = err?.error?.detail || err?.error?.message || 'Unable to connect to server. Please try again.';
        const toast = await this.toastController.create({
          message: errorMsg,
          duration: 2500,
          color: 'danger',
          position: 'bottom'
        });
        await toast.present();
      }
    });
  }

  onCancel(): void {
    this.router.navigate(['/login']);
  }
}