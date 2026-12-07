// Local reminders. Everything is computed on-device; nothing is scheduled on a server.
// Browser limitation: web pages cannot reliably fire notifications while fully closed,
// so reminders are checked while the app (or its installed window) is open.
import { db, getSetting, setSetting } from './database.js';
import { dayKey, fmtDate } from './utils.js';

export async function collectNotifications() {
  const now = Date.now();
  const out = [];
  try {
    const active = await db.examAttempts.where('status').equals('in-progress').toArray();
    for (const a of active) out.push({ icon: 'play-circle', title: `Resume: ${a.title}`, meta: 'Unfinished test — your answers are saved', href: `#/exam/${a.id}`, urgent: true });
    const due = await db.revisionSchedule.where('dueAt').belowOrEqual(now).filter(r => r.status === 'pending').count();
    if (due) out.push({ icon: 'repeat', title: `${due} revision item${due > 1 ? 's' : ''} due`, meta: 'Spaced-repetition schedule', href: '#/revision', urgent: true });
    const today = dayKey();
    const tasks = await db.studyPlanner.where('date').equals(today).toArray();
    const open = tasks.filter(t => t.status !== 'done').length;
    if (open) out.push({ icon: 'calendar-check', title: `${open} planned task${open > 1 ? 's' : ''} left today`, meta: 'Daily study planner', href: '#/planner', urgent: false });
    const profile = await getSetting('profile');
    if (profile?.examDate) {
      const days = Math.ceil((new Date(profile.examDate).getTime() - now) / 86400000);
      if (days >= 0 && days <= 30) out.push({ icon: 'alarm-clock', title: `${days} day${days === 1 ? '' : 's'} to your exam`, meta: fmtDate(new Date(profile.examDate).getTime()), href: '#/readiness', urgent: days <= 7 });
    }
  } catch (e) { console.warn(e); }
  return out;
}

export async function notificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.permission;
}
export async function requestNotificationPermission() {
  if (!('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}

async function show(title, body) {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: 'assets/icons/icon-192.png', tag: 'pv-reminder' });
    else new Notification(title, { body });
  } catch (e) { console.warn('notification failed', e); }
}

let timer = null;
export function startReminderLoop() {
  clearInterval(timer);
  const tick = async () => {
    const settings = await getSetting('reminders', { enabled: false, time: '19:00' });
    if (!settings.enabled || (await notificationPermission()) !== 'granted') return;
    const now = new Date();
    const [h, m] = (settings.time || '19:00').split(':').map(Number);
    const today = dayKey();
    const last = await getSetting('reminderLastShown');
    if (last === today) return;
    if (now.getHours() > h || (now.getHours() === h && now.getMinutes() >= m)) {
      const items = await collectNotifications();
      const body = items.length ? items.map(i => i.title).join(' · ') : 'Keep your streak going — open today\'s plan.';
      await show('Study reminder', body);
      await setSetting('reminderLastShown', today);
    }
  };
  tick();
  timer = setInterval(tick, 60_000);
}
