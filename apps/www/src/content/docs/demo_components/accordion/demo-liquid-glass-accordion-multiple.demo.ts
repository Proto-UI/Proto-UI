import { accordionCard, accordionPage } from './liquid-glass-accordion.shared';

export default accordionPage(
  accordionCard(
    [
      {
        value: 'notifications',
        label: 'Notifications',
        text: 'Choose how you hear from us: by email, with a banner, or not at all.',
      },
      {
        value: 'privacy',
        label: 'Privacy & Security',
        text: 'Set up two-factor authentication and see the devices that are signed in.',
      },
      {
        value: 'billing',
        label: 'Billing',
        text: 'See your plan, past payments, and the next bill.',
      },
    ],
    { mode: 'multiple', defaultOpenItems: ['notifications', 'privacy'] }
  )
);
