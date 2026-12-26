import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { appConfig } from './app.config';

describe('appConfig', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers],
    });
  });

  it('registers the Angular Service Worker provider and disables it in dev/test mode', () => {
    const swUpdate = TestBed.inject(SwUpdate);
    expect(swUpdate).toBeTruthy();
    expect(swUpdate.isEnabled).toBe(false);
  });
});
