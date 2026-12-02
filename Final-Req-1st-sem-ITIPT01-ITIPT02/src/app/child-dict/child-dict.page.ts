import { Component, OnInit, ChangeDetectorRef, signal, computed } from '@angular/core';
import { Router } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonButton, IonIcon, IonSearchbar, IonItem, IonSelect, IonSelectOption, IonList, IonBadge, IonLabel, IonPopover, IonModal, ToastController, AlertController } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { arrowBackOutline, personAddOutline, personOutline, trashOutline, ellipsisVertical, timeOutline } from 'ionicons/icons';

@Component({
  selector: 'app-child-dict',
  templateUrl: './child-dict.page.html',
  styleUrls: ['./child-dict.page.scss'],
  standalone: true,
  imports: [ CommonModule, FormsModule, HttpClientModule, IonHeader, IonToolbar, IonTitle, IonContent, IonButtons, IonButton, IonIcon, IonSearchbar, IonItem, IonSelect, IonSelectOption, IonList, IonBadge, IonLabel, IonPopover, IonModal ]
})

export class ChildDictPage implements OnInit {
  searchTerm = signal<string>('');
  selectedPurok = signal<string>('');

  isHistoryModalOpen = signal<boolean>(false);
  historyChild = signal<any>(null);
  weightHistory = signal<any[]>([]);

  childrenList = signal<any[]>([]);

  isMenuOpen = signal<boolean>(false);
  menuEvent = signal<any>(null);
  selectedChild = signal<any>(null);

  filteredChildren = computed(() => {
    const searchVal = this.searchTerm().trim().toLowerCase();
    const purokVal = this.selectedPurok();

    return this.childrenList().filter(child => {
      const matchName = searchVal
        ? (child.fullName && child.fullName.toLowerCase().includes(searchVal))
        : true;

      const matchPurok = purokVal
        ? (child.purok === purokVal)
        : true;

      return matchName && matchPurok;
    });
  });

  private formatShortDate(rawDate: any): string {
    if (!rawDate) return '';
    const str = String(rawDate).trim();
    const datePart = str.split(' ')[0].split('T')[0];
    const parts = datePart.split('-');
    if (parts.length === 3) {
      return `${parts[1]}/${parts[2]}`;
    }
    return datePart.slice(0, 10);
  }

  weightGraphNodes = computed(() => {
    const records = this.weightHistory();
    if (!records.length) return [];

    const weights = records.map(r => Number(r.weight || 0));
    const minW = Math.min(...weights);
    const maxW = Math.max(...weights);
    const span = maxW - minW || 1;

    const leftPad = 28;
    const rightPad = 28;
    const topPad = 26;
    const bottomPad = 34;
    const plotWidth = 360 - leftPad - rightPad;
    const plotHeight = 185 - topPad - bottomPad;

    return records.map((rec, idx) => {
      const x = records.length === 1
        ? leftPad + plotWidth / 2
        : leftPad + (idx / (records.length - 1)) * plotWidth;
      const normalized = (Number(rec.weight || 0) - minW) / span;
      const y = topPad + (1 - normalized) * plotHeight;
      return {
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        weight: Number(rec.weight || 0),
        dateLabel: this.formatShortDate(rec.recorded_at)
      };
    });
  });

  weightGraphPoints = computed(() =>
    this.weightGraphNodes().map(n => `${n.x},${n.y}`).join(' ')
  );

  weightGraphAreaPoints = computed(() => {
    const nodes = this.weightGraphNodes();
    if (!nodes.length) return '';
    const baselineY = 151;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    const linePart = nodes.map(n => `${n.x},${n.y}`).join(' ');
    return `${linePart} ${last.x},${baselineY} ${first.x},${baselineY}`;
  });

  constructor(
    private router: Router,
    private http: HttpClient,
    private toastController: ToastController,
    private alertController: AlertController,
    private cdr: ChangeDetectorRef
  ) {
    addIcons({
      'arrow-back-outline': arrowBackOutline,
      'person-add-outline': personAddOutline,
      'person-outline': personOutline,
      'trash-outline': trashOutline,
      'ellipsis-vertical': ellipsisVertical,
      'time-outline': timeOutline
    });
  }

  ngOnInit(): void {
    this.fetchChildren();
  }

  ionViewWillEnter(): void {
    this.fetchChildren();
  }

  fetchChildren(): void {
    this.http.get<any>('http://localhost:8000/api/children').subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data)) {
          const mapped = res.data.map((item: any) => ({
            id: item.id,
            fullName: item.name,
            ageMonths: item.age,
            purok: item.purok,
            weightKg: item.weight,
            heightCm: item.height,
            nutritionalStatus: item.nutritional_status
          }));
          this.childrenList.set(mapped);
        } else {
          this.childrenList.set([]);
        }

        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('API Error:', err);
      }
    });
  }

  getStatusBadgeColor(status: string): string {
    switch (status) {
      case 'Normal': return 'success';
      case 'Underweight': return 'warning';
      case 'Severely Underweight': return 'danger';
      default: return 'medium';
    }
  }

  addChild(): void {
    this.router.navigate(['/add-child']);
  }

  editChild(child: any): void {
    this.router.navigate(['/add-child'], {
      queryParams: { id: child.id, editMode: true }
    });
  }

  onItemClick(child: any): void {
    this.editChild(child);
  }

  openRowMenu(event: Event, child: any): void {
    event.stopPropagation();
    this.selectedChild.set(child);
    this.menuEvent.set(event);
    this.isMenuOpen.set(true);
  }

  closeRowMenu(): void {
    this.isMenuOpen.set(false);
  }

  closeHistoryModal(): void {
    this.isHistoryModalOpen.set(false);
  }

  viewChildHistory(child: any): void {
    this.closeRowMenu();
    if (!child) return;
    this.historyChild.set(child);
    this.weightHistory.set([]);
    this.isHistoryModalOpen.set(true);

    this.http.get<any>(`http://localhost:8000/api/children/${child.id}/weight-history`).subscribe({
      next: (res) => {
        if (res && res.success && Array.isArray(res.data)) {
          this.weightHistory.set(res.data);
        } else {
          this.weightHistory.set([]);
        }
      },
      error: (err) => {
        console.error('Error loading weight history:', err);
        this.weightHistory.set([]);
      }
    });
  }

  deleteFromMenu(child: any): void {
    this.closeRowMenu();
    if (!child) return;
    this.confirmDelete(child);
  }

  async confirmDelete(child: any): Promise<void> {
    const alert = await this.alertController.create({
      header: 'Confirm Delete',
      message: `Are you sure you want to archive ${child.fullName}?`,
      buttons: [
        {
          text: 'Cancel',
          role: 'cancel',
          cssClass: 'secondary'
        },
        {
          text: 'Yes, Archive',
          handler: () => {
            this.executeDelete(child.id);
          }
        }
      ]
    });

    await alert.present();
  }

  executeDelete(childId: number): void {
    this.http.put<any>(`http://localhost:8000/api/children/${childId}/archive`, {}).subscribe({
      next: async (response) => {
        const toast = await this.toastController.create({
          message: 'Successfully deleted to archive.',
          duration: 4000,
          position: 'bottom',
          color: 'success',
          mode: 'ios',
          buttons: [
            {
              text: 'View',
              role: 'info',
              handler: () => {
                this.router.navigate(['/archive-records']);
              }
            }
          ]
        });
        await toast.present();

        this.fetchChildren();
      },
      error: (err) => {
        console.error('Error archiving child:', err);
      }
    });
  }

  goBack(): void {
    this.router.navigate(['/admin-home']);
  }
}