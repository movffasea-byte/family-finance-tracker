// New Year touches show from 31 December to 7 January by the phone's date, then disappear by themselves.
export function newYearSeason(now = new Date()) {
  const m = now.getMonth(); // 0 = January
  const d = now.getDate();
  if (m === 11 && d >= 31) return { active: true, year: now.getFullYear() + 1 };
  if (m === 0 && d <= 7) return { active: true, year: now.getFullYear() };
  return { active: false, year: now.getFullYear() };
}

// True the first time it is called on this device for a given year, so the confetti plays once.
export function claimConfetti(year) {
  try {
    const key = `ny-confetti-${year}`;
    if (localStorage.getItem(key)) return false;
    localStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}
