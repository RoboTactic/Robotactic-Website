/* Site-wide content shared by the Navbar, mobile menu and Footer.
   The main navigation: Home, About Us, the visitor journeys (competitions, the RoboTactic Arcade
   as Games, workshops, projects) and Team. Games covers /arcade and every page under it.
   Stars of the Month (/recognition) is a team page reached from Team, not a top-level link:
   `covers` lists such pages, so the Team link stays lit while one of them is open. */

export const navLinks = [
  { label: 'الرئيسية', path: '/', labelEn: 'Home' },
  { label: 'من نحن', path: '/about', labelEn: 'About Us' },
  { label: 'المسابقات', path: '/competitions', labelEn: 'Competitions' },
  { label: 'الألعاب', path: '/arcade', labelEn: 'Games' },
  { label: 'الورش', path: '/workshops', labelEn: 'Workshops' },
  { label: 'معرض المشاريع', path: '/projects', labelEn: 'Project Showcase' },
  { label: 'الفريق', path: '/team', labelEn: 'Team', covers: ['/recognition'] },
];

/* Pages that are not top-level links: Timeline is opened from the About page, and Sponsors &
   Partners from its section on Home (shown only while the page is switched on from the dashboard).
   They stay real destinations, e.g. for the 404 page's suggestions. */
export const secondaryPages = [
  { label: 'الرعاة وشركاء النجاح', path: '/sponsors', labelEn: 'Sponsors & Partners' },
  { label: 'الجدول الزمني', path: '/timeline', labelEn: 'Timeline' },
];

// True while `pathname` is one of the pages a navigation link covers (the page itself or below it).
export const linkCovers = (link, pathname) => {
  const current = String(pathname || '').toLowerCase().replace(/\/+$/, '');
  return Boolean(link?.covers?.some((path) => current === path || current.startsWith(`${path}/`)));
};

export const eventVenue = ['مركز الملك فيصل للمؤتمرات', 'King Faisal Convention Center'];

export const brand = {
  name: 'RoboTactic',
  wordmark: 'ROBOTACTIC',
  slogan: ['التحدي يقوده التفكير', 'A challenge Driven by Thinking'],
  copyright: '© 2027 RoboTactic',
  logoMark: '/logo/robotactic-mark-white.png', // official white mark, Brand Guideline §0.4
};

/* Contact Us — official public channels (RoboTactic Web Content Collection).
   Used by the Contact page, the About page's contact section and the footer icons.
   `icon` names come from components/Icon/icons.js. */
export const contact = {
  title: ['تواصل معنا', 'Contact Us'],
  channelsTitle: ['قنواتنا الرسمية', 'Our Official Channels'],
  tagline: ['تواصل يصنع فرصًا، وأفكار تستحق أن تصل.', 'Connections Create Opportunities, and Ideas Deserve to Be Heard.'],
  intro: [
    [
      'نرحب بتواصلكم واستفساراتكم حول RoboTactic، ونسعد باستقبال أفكاركم ومقترحاتكم التي تسهم في إثراء تجربة الحدث وتعزيز فرص التعاون والمشاركة.',
      'We welcome your inquiries about RoboTactic and look forward to receiving your ideas and suggestions that help enrich the event experience and strengthen opportunities for collaboration and participation.',
    ],
    [
      'يسعدنا تواصلكم عبر قنواتنا الرسمية، كما ندعوكم لمتابعتها للاطلاع على آخر المستجدات والإعلانات المتعلقة بالحدث.',
      'We invite you to get in touch through our official channels and follow them for the latest event news and announcements.',
    ],
  ],
  channels: [
    { key: 'email', icon: 'mail', label: ['البريد الإلكتروني', 'Email'], value: 'robotactic.ksa@gmail.com', href: 'mailto:robotactic.ksa@gmail.com' },
    { key: 'linkedin', icon: 'linkedin', label: ['LinkedIn', 'LinkedIn'], href: 'https://www.linkedin.com/company/robotactic-sa/' },
    { key: 'x', icon: 'x', label: ['X', 'X'], href: 'https://x.com/RoboTactic_SA' },
    { key: 'whatsapp', icon: 'whatsapp', label: ['قناة واتساب', 'WhatsApp Channel'], href: 'https://whatsapp.com/channel/0029Vb8eYZ947XeGs7abwJ3B' },
    { key: 'telegram', icon: 'telegram', label: ['قناة أخبار RoboTactic على تيليجرام', 'RoboTactic News on Telegram'], href: 'https://t.me/Robotactic' },
    { key: 'tiktok', icon: 'tiktok', label: ['TikTok', 'TikTok'], href: 'https://www.tiktok.com/@robotactic_sa' },
  ],
};

/* "سجّل الآن" never opens a form directly — each competition has its own
   Google Form, so registration starts on the Competitions page. */
export const registerCta = { label: 'سجّل الآن', labelEn: 'Register Now', path: '/competitions' };

/* The switch names the language you can change to, written in that language. */
export const languageSwitch = {
  en: { label: 'English', lang: 'en', ariaLabel: 'Switch to English' },
  ar: { label: 'العربية', lang: 'ar', ariaLabel: 'التبديل إلى العربية' },
};
