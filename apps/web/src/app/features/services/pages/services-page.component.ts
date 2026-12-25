import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'sportos-services-page',
  standalone: true,
  imports: [RouterLink],
  template: `
    <section class="services-page" aria-labelledby="services-title">
      <header class="services-heading">
        <h1 id="services-title">Services</h1>
      </header>

      <div class="service-grid">
        <a class="card service-card" routerLink="/providers">
          <h2>Providers</h2>
          <p>Connect and sync activity sources.</p>
          <span class="service-link" aria-hidden="true">→</span>
        </a>
        <a class="card service-card" routerLink="/mcp-connect">
          <h2>ChatGPT</h2>
          <p>Manage ChatGPT’s read-only access.</p>
          <span class="service-link" aria-hidden="true">→</span>
        </a>
        <a class="card service-card" routerLink="/imports">
          <h2>Imports</h2>
          <p>Upload files and review imports.</p>
          <span class="service-link" aria-hidden="true">→</span>
        </a>
        <a class="card service-card" routerLink="/rules">
          <h2>Rules</h2>
          <p>Current and past scoring rules.</p>
          <span class="service-link" aria-hidden="true">→</span>
        </a>
        <a class="card service-card" routerLink="/export">
          <h2>Export</h2>
          <p>Download your training data.</p>
          <span class="service-link" aria-hidden="true">→</span>
        </a>
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    .services-page { max-width: 1100px; margin: 0 auto; }
    .services-heading { margin: 6px 0 24px; }
    .page-kicker { color: var(--link); font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    h1 { margin: 5px 0; font-size: clamp(28px, 3vw, 40px); letter-spacing: -.035em; }
    .services-heading p { margin: 0; color: var(--text-muted); }
    .service-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .service-card { display: grid; align-content: start; gap: 10px; min-height: 100px; color: var(--text); text-decoration: none; transition: transform .15s ease, box-shadow .15s ease; }
    .service-card:hover { transform: translateY(-2px); box-shadow: 0 16px 36px rgba(20, 33, 61, .14); }
    .service-card:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; }
    .service-kind { color: var(--link); font-size: 10px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; }
    h2 { margin: 0; font-size: 20px; }
    .service-card p { margin: 0; color: var(--text-muted); line-height: 1.5; }
    .service-link { justify-self: end; color: var(--link); font-size: 13px; font-weight: 750; }
    @media (max-width: 680px) { .service-grid { grid-template-columns: 1fr; } .service-card { min-height: 0; } }
    @media (prefers-reduced-motion: reduce) { .service-card { transition: none; } .service-card:hover { transform: none; } }
  `],
})
export class ServicesPageComponent {}
