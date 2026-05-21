import { Component, Inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  constructor(@Inject(PLATFORM_ID) private platformId: object) {
    if (isPlatformBrowser(this.platformId)) {
      if (window.location.hostname === '127.0.0.1') {
        window.location.href = window.location.href.replace('127.0.0.1', 'localhost');
        return;
      }
      const savedTheme = localStorage.getItem('theme') || 'dark';
      document.body.classList.remove('light-theme', 'dark-theme');
      document.body.classList.add(`${savedTheme}-theme`);
    }
  }
}