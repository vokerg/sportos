import { Component, inject, output } from '@angular/core';
import { SyncEverythingStore } from '../state/sync-everything.store';

@Component({
  selector: 'sportos-sync-everything-control',
  standalone: true,
  providers: [SyncEverythingStore],
  template: `
    <section aria-label="Update training data" [attr.aria-busy]="store.busy()">
      <button type="button" [disabled]="store.busy()" (click)="start()">{{ store.view().status === 'idle' || store.view().status === 'done' ? 'Sync training data' : store.label() }}</button>
      <p aria-live="polite" [attr.role]="store.view().status === 'error' ? 'alert' : 'status'">{{ store.view().status === 'idle' ? '' : store.view().message }}</p>
      @if (store.view().status === 'running') {
        <small>Keep this page open until the update finishes.</small>
      }
    </section>
  `,
  styles: [`
    :host { display: block; width: 100%; min-width: 0; }
    section { display: grid; padding: 12px; border-radius: 18px; background: var(--accent-surface); }
    button { width: 100%; min-height: 44px; padding: 10px 16px; border: 0; border-radius: 14px;
      background: var(--primary); color: var(--on-primary); font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
    button:disabled { opacity: .65; cursor: wait; }
    button:focus-visible { outline: 3px solid var(--link); outline-offset: 3px; }
    p { margin: 0; overflow-wrap: anywhere; } p:not(:empty), small { margin-top: 8px; } small { color: var(--text-muted); }
  `],
})
export class SyncEverythingControlComponent {
  readonly updated = output<void>();
  readonly store = inject(SyncEverythingStore);
  async start(): Promise<void> { if (await this.store.start()) this.updated.emit(); }
}
