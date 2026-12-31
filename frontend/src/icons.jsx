// Tab icons: simple outline shapes that inherit the link colour. Decorative, so hidden from screen readers.
const paths = {
  home: <path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z" />,
  pockets: <><rect x="4" y="7" width="16" height="12" rx="2.5" /><path d="M4 11h16M15 15h2" /><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7" /></>,
  transactions: <path d="M5 8h13m-3.5-3.5L18 8l-3.5 3.5M19 16H6m3.5-3.5L6 16l3.5 3.5" />,
  approvals: <><circle cx="12" cy="12" r="8" /><path d="m8.5 12.3 2.4 2.4 4.6-5" /></>,
  budgets: <><path d="M12 4a8 8 0 1 0 8 8h-8z" /><path d="M15 3.3A8 8 0 0 1 20.7 9H15z" /></>,
  goals: <><path d="M6 20V4" /><path d="M6 5h11l-2.5 3.5L17 12H6" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  logout: <><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10" /><path d="M14 8l4 4-4 4M18 12H9.5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" /></>,
  bell: <><path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z" /><path d="M10 21a2 2 0 0 0 4 0" /></>,
  members: <><circle cx="9" cy="9" r="3" /><path d="M3.5 19a5.5 5.5 0 0 1 11 0" /><circle cx="17" cy="10" r="2.3" /><path d="M16.5 14.2a4.6 4.6 0 0 1 4 4.8" /></>,
};

export default function Icon({ name }) {
  return (
    <svg className="tab-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {paths[name]}
    </svg>
  );
}
