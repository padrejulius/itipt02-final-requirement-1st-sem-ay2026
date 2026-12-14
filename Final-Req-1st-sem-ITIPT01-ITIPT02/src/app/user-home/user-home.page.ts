import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import {
  IonHeader,
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonContent,
  IonSearchbar,
  IonSegment,
  IonSegmentButton,
  IonLabel,
  IonList,
  IonItem,
  IonBadge,
  IonFooter,
  AlertController,
  ToastController
} from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  addCircleOutline,
  medkitOutline,
  nutritionOutline,
  shieldCheckmarkOutline,
  timeOutline,
  personOutline,
  personCircleOutline,
  chatboxEllipsesOutline,
  settingsOutline,
  checkmarkCircle,
  calendarOutline,
  trashOutline
} from 'ionicons/icons';

interface LoggedInUser {
  id: number;
  username?: string;
  full_name?: string;
  first_name?: string;
  last_name?: string;
  firstName?: string;
  lastName?: string;
  role?: string;
}

interface ChildRecord {
  id: number;
  user_id: number;
  name: string;
  purok: string;
  ageLabel: string;
  feedingStatus: string;
  completedVaccines: number;
  totalVaccines: number;
}

interface WeightHistoryItem {
  id?: number;
  childId: number;
  weight: number;
  recorded_at: string;
  nutritional_status?: string;
}

interface VaccineRecordItem {
  id?: number;
  childId: number;
  vaccineName: string;
  completed: boolean;
  dateGiven?: string;
}

interface FeedingRecordItem {
  id?: number;
  childId: number;
  title: string;
  detail: string;
  date: string;
  status: string;
}

interface SubmittedUserRequest {
  id?: number;
  request_type: string;
  message: string;
  status: string;
  created_at?: string;
}

interface WeightGraphNode {
  x: number;
  y: number;
  weight: number;
  dateLabel: string;
}

type FilterMode = 'history' | 'vaccine' | 'feeding';

@Component({
  selector: 'app-user-home',
  templateUrl: './user-home.page.html',
  styleUrls: ['./user-home.page.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    HttpClientModule,
    IonHeader,
    IonToolbar,
    IonTitle,
    IonButtons,
    IonButton,
    IonIcon,
    IonContent,
    IonSearchbar,
    IonSegment,
    IonSegmentButton,
    IonLabel,
    IonList,
    IonItem,
    IonBadge,
    IonFooter
  ]
})
export class UserHomePage implements OnInit {
  private readonly apiBase = 'http://localhost:8000/api/user';

  currentUser: LoggedInUser | null = null;
  currentUserId = 0;

  isLoading = false;
  searchQuery = '';
  selectedFilter: FilterMode = 'history';
  selectedChildId: number | null = null;

  children: ChildRecord[] = [];
  weightHistory: WeightHistoryItem[] = [];
  vaccineRecords: VaccineRecordItem[] = [];
  feedingRecords: FeedingRecordItem[] = [];
  myRequests: SubmittedUserRequest[] = [];

  constructor(
    private http: HttpClient,
    private router: Router,
    private cdr: ChangeDetectorRef,
    private alertController: AlertController,
    private toastController: ToastController
  ) {
    addIcons({
      addCircleOutline,
      medkitOutline,
      nutritionOutline,
      shieldCheckmarkOutline,
      timeOutline,
      personOutline,
      personCircleOutline,
      chatboxEllipsesOutline,
      settingsOutline,
      checkmarkCircle,
      calendarOutline,
      trashOutline
    });
  }

  ngOnInit(): void {
    this.loadSessionAndData();
  }

  ionViewWillEnter(): void {
    this.loadSessionAndData();
  }

  ionViewDidEnter(): void {
    if (!this.children.length && !this.isLoading) {
      this.loadSessionAndData();
    }
  }

  get displayUserName(): string {
    const combined = `${this.currentUser?.first_name || this.currentUser?.firstName || ''} ${
      this.currentUser?.last_name || this.currentUser?.lastName || ''
    }`.trim();
    return this.currentUser?.full_name || combined || this.currentUser?.username || 'Regular User';
  }

  get selectedChild(): ChildRecord | undefined {
    const list = Array.isArray(this.children) ? this.children : [];
    return list.find((c) => c.id === this.selectedChildId) ?? list[0];
  }

  get childWeightHistory(): WeightHistoryItem[] {
    const list = Array.isArray(this.weightHistory) ? this.weightHistory : [];
    const q = String(this.searchQuery || '').trim().toLowerCase();
    return list.filter((item) => {
      const matchesChild = this.selectedChild ? item.childId === this.selectedChild.id : true;
      const matchesQuery =
        !q ||
        String(item.weight || '').toLowerCase().includes(q) ||
        String(item.recorded_at || '').toLowerCase().includes(q) ||
        String(item.nutritional_status || '').toLowerCase().includes(q);
      return matchesChild && matchesQuery;
    });
  }

  get childVaccines(): VaccineRecordItem[] {
    const list = Array.isArray(this.vaccineRecords) ? this.vaccineRecords : [];
    const q = String(this.searchQuery || '').trim().toLowerCase();
    return list.filter((item) => {
      const matchesChild = this.selectedChild ? item.childId === this.selectedChild.id : true;
      const matchesQuery =
        !q ||
        String(item.vaccineName || '').toLowerCase().includes(q) ||
        String(item.dateGiven || '').toLowerCase().includes(q);
      return matchesChild && matchesQuery;
    });
  }

  get childFeedings(): FeedingRecordItem[] {
    const list = Array.isArray(this.feedingRecords) ? this.feedingRecords : [];
    const q = String(this.searchQuery || '').trim().toLowerCase();
    return list.filter((item) => {
      const matchesChild = this.selectedChild ? item.childId === this.selectedChild.id : true;
      const matchesQuery =
        !q ||
        String(item.title || '').toLowerCase().includes(q) ||
        String(item.detail || '').toLowerCase().includes(q) ||
        String(item.date || '').toLowerCase().includes(q);
      return matchesChild && matchesQuery;
    });
  }

  get activeTabCount(): number {
    if (this.selectedFilter === 'history') return (this.childWeightHistory || []).length;
    if (this.selectedFilter === 'vaccine') return (this.childVaccines || []).length;
    return (this.childFeedings || []).length;
  }

  weightGraphNodes(): WeightGraphNode[] {
    const history = this.childWeightHistory;
    if (!history.length) return [];

    const weights = history.map((h) => Number(h.weight) || 0);
    const minW = Math.min(...weights);
    const maxW = Math.max(...weights);
    const spanW = maxW - minW || 1;

    const minX = 24;
    const maxX = 344;
    const minY = 28;
    const maxY = 145;

    return history.map((item, index) => {
      const x =
        history.length === 1
          ? (minX + maxX) / 2
          : minX + (index / (history.length - 1)) * (maxX - minX);
      const ratio = (Number(item.weight) - minW) / spanW;
      const y = maxY - ratio * (maxY - minY);
      const dateLabel = String(item.recorded_at || '').slice(0, 10);

      return {
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        weight: Number(item.weight),
        dateLabel
      };
    });
  }

  weightGraphPoints(): string {
    return this.weightGraphNodes()
      .map((n) => `${n.x},${n.y}`)
      .join(' ');
  }

  weightGraphAreaPoints(): string {
    const nodes = this.weightGraphNodes();
    if (!nodes.length) return '';
    const line = nodes.map((n) => `${n.x},${n.y}`).join(' ');
    const lastX = nodes[nodes.length - 1].x;
    const firstX = nodes[0].x;
    return `${line} ${lastX},151 ${firstX},151`;
  }

  private readStoredUser(): LoggedInUser | null {
    const candidates = [
      localStorage.getItem('nutribantay_user'),
      sessionStorage.getItem('nutribantay_user'),
      localStorage.getItem('currentUser'),
      sessionStorage.getItem('currentUser'),
      localStorage.getItem('user'),
      sessionStorage.getItem('user')
    ];

    for (const raw of candidates) {
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          return parsed as LoggedInUser;
        }
      } catch {
        // ignore invalid JSON
      }
    }
    return null;
  }

  private readStoredUserId(userObj: LoggedInUser | null): number {
    const idCandidates = [
      localStorage.getItem('nutribantay_user_id'),
      sessionStorage.getItem('nutribantay_user_id'),
      localStorage.getItem('user_id'),
      sessionStorage.getItem('user_id'),
      userObj?.id
    ];

    for (const val of idCandidates) {
      const num = Number(val);
      if (Number.isFinite(num) && num > 0) {
        return num;
      }
    }
    return 0;
  }

  private persistSession(userObj: LoggedInUser | null, userId: number): void {
    if (userId > 0) {
      localStorage.setItem('nutribantay_user_id', String(userId));
      sessionStorage.setItem('nutribantay_user_id', String(userId));
    }
    if (userObj) {
      const serialized = JSON.stringify(userObj);
      localStorage.setItem('nutribantay_user', serialized);
      sessionStorage.setItem('nutribantay_user', serialized);
    }
  }

  loadSessionAndData(): void {
    this.currentUser = this.readStoredUser();
    this.currentUserId = this.readStoredUserId(this.currentUser);

    if (!this.currentUserId) {
      this.isLoading = false;
      this.resetData();
      this.cdr.detectChanges();
      return;
    }

    this.persistSession(this.currentUser, this.currentUserId);
    this.fetchUserHomeData();
  }

  fetchUserHomeData(): void {
    this.isLoading = true;
    this.cdr.detectChanges();

    this.http.get<any>(`${this.apiBase}/home?user_id=${this.currentUserId}`).subscribe({
      next: (res) => {
        this.isLoading = false;

        if (res?.user) {
          this.currentUser = {
            ...this.currentUser,
            ...res.user
          };
          this.persistSession(this.currentUser, this.currentUserId);
        }

        const rawChildren = Array.isArray(res?.children) ? res.children : [];
        this.children = rawChildren.map((c: any) => ({
          id: Number(c.id),
          user_id: Number(c.user_id ?? this.currentUserId),
          name: String(c.name || ''),
          purok: String(c.purok || ''),
          ageLabel: String(c.ageLabel ?? c.age_label ?? ''),
          feedingStatus: String(c.feedingStatus ?? c.feeding_status ?? 'Not Enrolled'),
          completedVaccines: Number(c.completedVaccines ?? c.completed_vaccines ?? 0),
          totalVaccines: Number(c.totalVaccines ?? c.total_vaccines ?? 0)
        }));

        this.selectedChildId = this.children[0]?.id ?? null;
        const allowedChildIds = new Set(this.children.map((c) => c.id));

        const rawHistory = Array.isArray(res?.weight_history)
          ? res.weight_history
          : Array.isArray(res?.weightHistory)
            ? res.weightHistory
            : [];
        this.weightHistory = rawHistory
          .map((h: any) => ({
            id: h.id ? Number(h.id) : undefined,
            childId: Number(h.childId ?? h.child_id),
            weight: Number(h.weight ?? h.weight_kg ?? 0),
            recorded_at: String(h.recorded_at ?? h.date ?? ''),
            nutritional_status: String(h.nutritional_status ?? h.nutritionalStatus ?? 'Recorded')
          }))
          .filter((h: WeightHistoryItem) => allowedChildIds.has(h.childId));

        const rawVaccines = Array.isArray(res?.vaccines)
          ? res.vaccines
          : Array.isArray(res?.vaccineRecords)
            ? res.vaccineRecords
            : [];
        this.vaccineRecords = rawVaccines
          .map((v: any) => ({
            id: v.id ? Number(v.id) : undefined,
            childId: Number(v.childId ?? v.child_id),
            vaccineName: String(v.vaccineName ?? v.vaccine_name ?? v.title ?? ''),
            completed: Boolean(
              v.completed ??
                (String(v.status || '').toLowerCase() === 'given' ||
                  String(v.status || '').toLowerCase() === 'completed')
            ),
            dateGiven: String(v.dateGiven ?? v.date_given ?? v.date ?? '')
          }))
          .filter((v: VaccineRecordItem) => allowedChildIds.has(v.childId));

        const rawFeedings = Array.isArray(res?.feedings)
          ? res.feedings
          : Array.isArray(res?.feedingRecords)
            ? res.feedingRecords
            : [];
        this.feedingRecords = rawFeedings
          .map((f: any) => ({
            id: f.id ? Number(f.id) : undefined,
            childId: Number(f.childId ?? f.child_id),
            title: String(f.title ?? 'Feeding Session'),
            detail: String(f.detail ?? f.notes ?? ''),
            date: String(f.date ?? f.schedule_date ?? ''),
            status: String(f.status || 'Scheduled')
          }))
          .filter((f: FeedingRecordItem) => allowedChildIds.has(f.childId));

        this.myRequests = Array.isArray(res?.requests) ? res.requests : [];
        this.cdr.detectChanges();
      },
      error: async () => {
        this.isLoading = false;
        this.resetData();
        this.cdr.detectChanges();
        await this.showToast('Unable to load user records from the server.', 'danger');
      }
    });
  }

  selectChild(childId: number): void {
    if (this.children.some((c) => c.id === childId)) {
      this.selectedChildId = childId;
      this.cdr.detectChanges();
    }
  }

  setFilter(mode: FilterMode): void {
    this.selectedFilter = mode;
    this.cdr.detectChanges();
  }

  onFilterChange(event: CustomEvent): void {
    const val = event.detail.value as FilterMode | undefined;
    if (val === 'history' || val === 'vaccine' || val === 'feeding') {
      this.selectedFilter = val;
      this.cdr.detectChanges();
    }
  }

  getStatusBadgeColor(status?: string): string {
    const s = String(status || '').toLowerCase();
    if (s.includes('normal') || s.includes('healthy') || s.includes('completed')) return 'success';
    if (s.includes('underweight') || s.includes('stunted') || s.includes('severely')) return 'danger';
    return 'warning';
  }

 async openRequestModal(prefillRemarks?: string): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur();

  const childLabel = this.selectedChild?.name ? ` for ${this.selectedChild.name}` : '';
  const todayStr = new Date().toISOString().split('T')[0];

  const alert = await this.alertController.create({
    header: 'Schedule Request to BHS',
    subHeader: `Notify admin${childLabel}`,
    inputs: [
      {
        name: 'preferredDate',
        type: 'date',
        min: todayStr,
        value: todayStr
      },
      {
        name: 'remarks',
        type: 'text',
        value: prefillRemarks || '',
        placeholder: 'Remarks (e.g. Vaccine / Checkup)'
      },
      {
        name: 'reason',
        type: 'textarea',
        placeholder: 'Reason for schedule request...'
      }
    ],
    buttons: [
      {
        text: 'Cancel',
        role: 'cancel'
      },
      {
        text: 'Send Request',
        handler: (data) => {
          const preferredDate = String(data?.preferredDate || '').trim();
          const remarks = String(data?.remarks || '').trim();
          const reason = String(data?.reason || '').trim();

          if (!preferredDate || !remarks || !reason) {
            this.presentToast('Please fill in Date, Remarks, and Reason.', 'warning');
            return false;
          }

          const currentUserId =
            Number((this as any).currentUser?.id) ||
            Number((this as any).userId) ||
            Number(localStorage.getItem('user_id')) ||
            Number(JSON.parse(localStorage.getItem('user') || '{}')?.id) ||
            0;

          if (!currentUserId) {
            this.presentToast('User session not found. Please log in again.', 'danger');
            return false;
          }

          const formattedMessage = `Date: ${preferredDate} | Remarks: ${remarks} | Reason: ${reason}`;

          const payload = {
            user_id: currentUserId,
            child_id: this.selectedChild?.id ?? null,
            schedule_id: null,
            request_type: 'schedule_request',
            message: formattedMessage
          };

          this.http.post<any>('http://localhost:8000/api/user/requests', payload).subscribe({
            next: (res) => {
              const savedItem = {
                id: res?.id || Date.now(),
                request_type: 'schedule_request',
                message: formattedMessage,
                status: 'Pending',
                created_at: new Date().toISOString()
              };

              this.myRequests = [savedItem, ...(this.myRequests || [])];
              this.cdr.detectChanges();
              this.presentToast('Schedule request sent! Admin notified.', 'success');
            },
            error: (err) => {
              console.error('Error sending request:', err);
              this.presentToast('Failed to send request. Check connection.', 'danger');
            }
          });

          return true;
        }
      }
    ]
  });

  await alert.present();
}

private async presentToast(message: string, color: 'success' | 'warning' | 'danger'): Promise<void> {
  const toast = await this.toastController.create({
    message,
    duration: 2500,
    position: 'bottom',
    color
  });
  await toast.present();
}

async deleteUserRequest(req: any): Promise<void> {
    if (!req?.id) return;

    const confirmAlert = await this.alertController.create({
      header: 'Delete Request',
      message: 'Remove this request from your list?',
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Delete',
          role: 'destructive',
          handler: () => {
            this.http.delete<any>(`http://localhost:8000/api/user/requests/${req.id}`).subscribe({
              next: () => {
                this.myRequests = (this.myRequests || []).filter((r: any) => r.id !== req.id);
                this.cdr.detectChanges();
                this.presentToast('Request deleted.', 'success');
              },
              error: (err) => {
                console.error('Error deleting user request:', err);
                this.presentToast('Failed to delete request.', 'danger');
              }
            });
          }
        }
      ]
    });

    await confirmAlert.present();
  }

async openScheduleModal(): Promise<void> {
    const childSchedules = this.childFeedings || [];
    const message = childSchedules.length
      ? childSchedules
          .map((item, index) => {
            const title = item.title || 'Scheduled Item';
            const date = item.date || 'TBA';
            const detail = item.detail || item.status || 'No additional detail';
            return [
              ` Vaccine: ${title}`,
              ` Date: ${date}\n`,
              `\n Remarks: ${detail}`
            ].join('\n');
          })
          .join('\n\n')
      : `No schedule or appointment found for ${
          this.selectedChild?.name || this.displayUserName
        }.`;

    const alert = await this.alertController.create({
      header: 'Schedule',
      subHeader: this.selectedChild
        ? `${this.selectedChild.name} • ${this.selectedChild.purok}`
        : this.displayUserName,
      message,
      cssClass: 'schedule-alert-modal',
      buttons: ['Close']
    });

    await alert.present();
  }

  private resetData(): void {
    this.children = [];
    this.weightHistory = [];
    this.vaccineRecords = [];
    this.feedingRecords = [];
    this.myRequests = [];
  }

  private async showToast(message: string, color: string): Promise<void> {
    const toast = await this.toastController.create({
      message,
      duration: 2000,
      position: 'bottom',
      color,
      mode: 'ios'
    });
    await toast.present();
  }
}