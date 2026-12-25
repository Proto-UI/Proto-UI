import {
  accordionCard,
  accordionPage,
} from './demo_components/accordion/liquid-glass-accordion.shared';

export default accordionPage(
  accordionCard(
    [
      {
        value: 'shipping',
        label: 'Shipping',
        text: 'Standard delivery takes 5 to 7 days, express 2 to 3 days. International orders ship free.',
      },
      {
        value: 'returns',
        label: 'Returns',
        text: 'Send items back within 30 days, unused and in their packaging. Refunds take about a week.',
      },
      {
        value: 'sla',
        label: 'Enterprise terms',
        text: 'Dedicated terms come with an enterprise plan.',
        disabled: true,
      },
      {
        value: 'support',
        label: 'How can I reach support about international billing and custom invoices?',
        text: 'By email, chat, or phone. We answer within 24 hours on business days.',
      },
    ],
    { defaultOpenItems: ['shipping'] }
  ),
  accordionCard(
    [
      {
        value: 'a',
        label: 'كيف يمكنني إعادة تعيين كلمة المرور؟',
        text: 'انقر على «نسيت كلمة المرور» في صفحة تسجيل الدخول وسنرسل لك رابطًا لإعادة التعيين.',
      },
      {
        value: 'b',
        label: 'هل يمكنني تغيير خطة الاشتراك؟',
        text: 'نعم، يمكنك ترقية خطتك أو تخفيضها في أي وقت من إعدادات الحساب.',
      },
    ],
    { direction: 'rtl', defaultOpenItems: ['a'] }
  )
);
