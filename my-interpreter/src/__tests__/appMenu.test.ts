import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AppMenu, type AppMenuProps } from '../components/AppMenu';
import { en } from '../i18n/en';
import { my } from '../i18n/my';

function makeProps(overrides: Partial<AppMenuProps> = {}): AppMenuProps {
  return {
    userEmail: 'user@example.com',
    isOwner: false,
    balanceLabel: '30 min left',
    balanceTitle: 'Tap to view purchases & balance',
    feedbackHref: 'mailto:support@example.com',
    sessionActive: false,
    onBookTime: () => {},
    onPurchases: () => {},
    onSavedMeetings: () => {},
    onPrepareMeeting: () => {},
    onHelp: () => {},
    onDeviceCheck: () => {},
    onChangePassword: () => {},
    onOwnerDashboard: () => {},
    onSignOut: () => {},
    ...overrides,
  };
}

describe('AppMenu', () => {
  it('renders hamburger button and tidy desktop bar when closed', () => {
    const html = renderToStaticMarkup(createElement(AppMenu, makeProps()));
    expect(html).toContain('aria-label="Menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('Saved meetings');
    expect(html).toContain('Help');
    expect(html).toContain('More');
    // Panel is not mounted when closed
    expect(html).not.toContain('role="dialog"');
  });

  it('hides Owner Dashboard for normal users and shows owner badge for owners', () => {
    const normalHtml = renderToStaticMarkup(createElement(AppMenu, makeProps({ isOwner: false })));
    expect(normalHtml).not.toContain('Owner Dashboard');
    expect(normalHtml).toContain('Book time');

    const ownerHtml = renderToStaticMarkup(createElement(AppMenu, makeProps({ isOwner: true })));
    expect(ownerHtml).toContain('Owner — unlimited');
    expect(ownerHtml).not.toContain('Book time');
  });

  it('has matching EN and MY i18n keys for task 09', () => {
    const enKeys = Object.keys(en).sort();
    const myKeys = Object.keys(my).sort();
    expect(myKeys).toEqual(enKeys);
  });
});
