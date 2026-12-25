import { accordionCard, accordionPage } from './liquid-glass-accordion.shared';

export default accordionPage(
  accordionCard([
    {
      value: 'item-1',
      label: 'Account history',
      text: 'All your payments and support requests are listed in the dashboard.',
    },
    {
      value: 'item-2',
      label: 'Premium features',
      text: 'Upgrade your plan to use these.',
      disabled: true,
    },
    {
      value: 'item-3',
      label: 'Email address',
      text: 'Change it in your account settings, then confirm with the email we send.',
    },
  ])
);
