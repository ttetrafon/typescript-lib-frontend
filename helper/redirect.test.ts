import { beforeEach, describe, expect, it } from 'vitest';
import { getReturnTo, withReturnTo } from './redirect';

const visit = (address: string) => window.history.replaceState({}, '', address);
const visitWith = (returnTo: string) => visit(`/sign-in?${new URLSearchParams({ returnTo })}`);

describe('redirect', () => {
  beforeEach(() => visit('/'));

  it('carries the current address by default', () => {
    visit('/admin/users?page=2#top');
    expect(withReturnTo('/sign-in')).toBe('/sign-in?returnTo=%2Fadmin%2Fusers%3Fpage%3D2%23top');
  });

  it('gives back what was carried', () => {
    visit(withReturnTo('/sign-in', '/admin/users?page=2&sort=id#top'));
    expect(getReturnTo('/home')).toBe('/admin/users?page=2&sort=id#top');
  });

  it('gives the fallback when nothing is carried', () => {
    expect(getReturnTo('/home')).toBe('/home');
    visit('/sign-in?returnTo=');
    expect(getReturnTo('/home')).toBe('/home');
  });

  it('gives the fallback for places outside the site', () => {
    const outside = [
      'https://evil.example/x',
      '//evil.example',
      '/\\evil.example',
      `${window.location.origin}//evil.example`,
      'javascript:alert(1)',
      'http://[',
    ];
    for (const value of outside) {
      visitWith(value);
      expect(getReturnTo('/home'), value).toBe('/home');
    }
  });
});
