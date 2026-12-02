import { Component, OnInit, ChangeDetectorRef, signal } from '@angular/core';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule, NgForm } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonButton, IonIcon, IonItem, IonSelect, IonSelectOption, IonInput, IonBackButton, ToastController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { saveOutline } from 'ionicons/icons';

@Component({
  selector: 'app-add-child',
  templateUrl: './add-child.page.html',
  styleUrls: ['./add-child.page.scss'],
  standalone: true,
  imports: [ CommonModule, FormsModule, HttpClientModule, RouterLink, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonButton, IonIcon, IonItem, IonSelect, IonSelectOption, IonInput, IonBackButton ]
})

export class AddChildPage implements OnInit {
  private readonly emptyChild = {
    last_name: '',
    first_name: '',
    name: '',
    dob: '',
    gender: '',
    age: null,
    guardian: '',
    contact: '',
    purok: '',
    weight: null,
    height: null
  };

  child = signal<any>({ ...this.emptyChild });

  isEditMode = signal<boolean>(false);
  childId = signal<number | null>(null);
  isViewMode = signal<boolean>(false);
  pageTitle = signal<string>('Add new child record');

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private http: HttpClient,
    private cdr: ChangeDetectorRef,
    private toastController: ToastController
  ) {
    addIcons({
      'save-outline': saveOutline
    });
  }

  ngOnInit(): void {
    this.route.queryParams.subscribe(params => {
      // Para sa View Mode galing sa Archive
      if (params['viewMode']) {
        this.isViewMode.set(true);
        this.pageTitle.set('All child Record');

        const idParam = params['id'];
        if (idParam) {
          this.loadChildFromServer(+idParam);
        }
      }
      // Para sa Edit Mode galing sa Child Directory
      else if (params['editMode'] && params['id']) {
        this.isEditMode.set(true);
        this.childId.set(+params['id']);
        this.pageTitle.set('Edit Child Record');
        this.loadChildFromServer(this.childId()!);
      }
    });
  }

  private computeAgeFromDob(dobVal: any): number | null {
    if (!dobVal) return null;
    const birthDate = new Date(`${dobVal}T00:00:00`);
    if (Number.isNaN(birthDate.getTime())) return null;

    const today = new Date();
    let years = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    const dayDiff = today.getDate() - birthDate.getDate();

    if (monthDiff < 0 || (monthDiff === 0 && dayDiff < 0)) {
      years--;
    }

    return Math.max(0, years);
  }

  private splitFullName(fullNameVal: any): { last_name: string; first_name: string } {
    const clean = String(fullNameVal || '').trim();
    if (!clean) {
      return { last_name: '', first_name: '' };
    }

    if (clean.includes(',')) {
      const [lastPart, ...firstParts] = clean.split(',');
      return {
        last_name: (lastPart || '').trim(),
        first_name: firstParts.join(',').trim()
      };
    }

    const parts = clean.split(/\s+/);
    if (parts.length === 1) {
      return { last_name: '', first_name: parts[0] };
    }

    const lastName = parts.pop() || '';
    return {
      last_name: lastName,
      first_name: parts.join(' ')
    };
  }

  private buildCombinedName(firstNameVal: any, lastNameVal: any): string {
    const first = String(firstNameVal || '').trim().replace(/\s+/g, ' ');
    const last = String(lastNameVal || '').trim().replace(/\s+/g, ' ');
    return `${first} ${last}`.trim();
  }

  updateChildField(field: string, value: any): void {
    this.child.update(current => {
      const updated = {
        ...current,
        [field]: value
      };

      if (field === 'dob') {
        const computedAge = this.computeAgeFromDob(value);
        if (computedAge !== null) {
          updated.age = computedAge;
        }
      }

      if (field === 'first_name' || field === 'last_name') {
        updated.name = this.buildCombinedName(updated.first_name, updated.last_name);
      }

      return updated;
    });
  }

  clearFields(form?: NgForm): void {
    const resetValues = { ...this.emptyChild };
    this.child.set(resetValues);
    if (form) {
      form.resetForm(resetValues);
    }
    this.cdr.detectChanges();
  }

  loadChildFromServer(id: number): void {
    this.http.get<any>(`http://localhost:8000/api/children/${id}`).subscribe({
      next: (res) => {
        if (res && res.success && res.data) {
          const data = res.data;

          let rawDob = data.dob || data.date_of_birth || data.dateOfBirth || '';
          let formattedDob = '';
          if (rawDob) {
            formattedDob = rawDob.split('T')[0];
          }

          const combinedName = data.name || data.fullName || data.child_name || '';
          const split = this.splitFullName(combinedName);
          const resolvedLastName = data.last_name ?? data.lastName ?? split.last_name;
          const resolvedFirstName = data.first_name ?? data.firstName ?? split.first_name;
          const resolvedAge = data.age !== undefined
            ? data.age
            : (data.ageMonths || data.age_months || (formattedDob ? this.computeAgeFromDob(formattedDob) : 0));

          this.child.set({
            last_name: resolvedLastName,
            first_name: resolvedFirstName,
            name: combinedName || this.buildCombinedName(resolvedFirstName, resolvedLastName),
            dob: formattedDob,
            gender: data.gender || '',
            age: resolvedAge,
            guardian: data.guardian || data.parent || data.guardian_name || '',
            contact: data.contact || data.contact_number || data.contactNumber || '',
            purok: data.purok || data.assigned_purok || '',
            weight: data.weight !== undefined ? data.weight : (data.weightKg || data.weight_kg || 0),
            height: data.height !== undefined ? data.height : (data.heightCm || data.height_cm || 0)
          });

          this.cdr.detectChanges();
        }
      },
      error: (err) => {
        console.error('Error loading child details:', err);
      }
    });
  }

  async presentToast(message: string, color: string = 'success') {
    const toast = await this.toastController.create({
      message: message,
      duration: 2500,
      position: 'bottom',
      color: color,
      mode: 'ios',
      cssClass: 'custom-toast'
    });
    await toast.present();
  }

  private saveWeightHistoryRecord(targetChildId: number | null, payload: any): void {
    const numericWeight = Number(payload?.weight);
    if (!targetChildId || !numericWeight || numericWeight <= 0) {
      return;
    }

    const historyPayload = {
      weight: numericWeight,
      height: payload?.height !== null && payload?.height !== undefined ? Number(payload.height) : null,
      age: payload?.age !== null && payload?.age !== undefined ? Number(payload.age) : null
    };

    this.http.post(`http://localhost:8000/api/children/${targetChildId}/weight-history`, historyPayload).subscribe({
      next: () => {},
      error: (err) => {
        console.error('Error saving weight history:', err);
      }
    });
  }

  private extractBackendErrorMessage(err: any, fallback: string): string {
    if (err?.error) {
      if (typeof err.error === 'string') return err.error;
      if (err.error.detail) return err.error.detail;
      if (err.error.message) return err.error.message;
    }
    return fallback;
  }

  saveChild(form: NgForm): void {
    if (form.invalid) {
      this.presentToast('Please fill out all required fields.', 'danger');
      return;
    }

    const currentData = this.child();
    const cleanLastName = String(currentData.last_name || '').trim().replace(/\s+/g, ' ');
    const cleanFirstName = String(currentData.first_name || '').trim().replace(/\s+/g, ' ');
    const payload = {
      ...currentData,
      last_name: cleanLastName,
      first_name: cleanFirstName,
      name: this.buildCombinedName(cleanFirstName, cleanLastName) || currentData.name
    };
    const currentId = this.childId();

    if (this.isEditMode() && currentId) {
      this.http.put(`http://localhost:8000/api/children/${currentId}`, payload).subscribe({
        next: async (res: any) => {
          if (res && res.success === false) {
            await this.presentToast(res.message || 'Duplicate child name is not allowed.', 'danger');
            return;
          }
          if (res && res.success) {
            this.saveWeightHistoryRecord(currentId, payload);
            this.clearFields(form);
            await this.presentToast('Child record successfully updated!');
            await this.router.navigate(['/child-dict']);
          }
        },
        error: async (err) => {
          console.error('Error updating child:', err);
          const msg = this.extractBackendErrorMessage(err, 'Failed to update child record.');
          await this.presentToast(msg, 'danger');
        }
      });
    } else {
      this.http.post('http://localhost:8000/api/children', payload).subscribe({
        next: async (res: any) => {
          if (res && res.success === false) {
            await this.presentToast(res.message || 'Duplicate child name is not allowed.', 'danger');
            return;
          }
          if (res && res.success) {
            const createdId = res?.data?.id ?? res?.id ?? res?.child_id ?? null;
            this.saveWeightHistoryRecord(createdId, payload);
            this.clearFields(form);
            await this.presentToast('Child record successfully added!');
            await this.router.navigate(['/child-dict']);
          }
        },
        error: async (err) => {
          console.error('Error adding child:', err);
          const msg = this.extractBackendErrorMessage(err, 'Failed to add child record.');
          await this.presentToast(msg, 'danger');
        }
      });
    }
  }
}