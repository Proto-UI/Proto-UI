import { accordionCard, accordionPage } from './liquid-glass-accordion.shared';

export default accordionPage(
  accordionCard(
    [
      {
        value: 'item-1',
        label: 'How do I reset my password?',
        text: 'Choose Forgot Password on the sign-in page and enter your email address. The link we send works for 24 hours.',
      },
      {
        value: 'item-2',
        label: 'Can I change my plan?',
        text: 'Yes, at any time in your account settings. The change starts with your next bill.',
      },
      {
        value: 'item-3',
        label: 'How can I pay?',
        text: 'With any major credit card, PayPal, or a bank transfer.',
      },
    ],
    { defaultOpenItems: ['item-1'] }
  )
);
