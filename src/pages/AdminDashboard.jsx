import { useState, useEffect, useCallback, useRef } from 'react';
import { useTheme } from '../context/ThemeContext';
import { useNavigate } from 'react-router-dom';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import { useAuth } from '../hooks/useAuth';
import {
  getAllTeachers, adminCreateUser, adminSetDisabled, adminSetAccess,
  adminChangePassword, adminDeleteUser,
  subscribeAdminNotifications, markAllNotificationsRead,
  adminSetFreeMode, subscribeFreeModeStatus,
} from '../services/db';
import { planInfo, planStatusText, formatPlanDate , manilaToday } from '../services/plans';
import { collection, getDocs, query, orderBy, limit, doc, where, Timestamp, onSnapshot, writeBatch } from 'firebase/firestore';
import { groupReports } from '../services/errorReports';
import AdminMessagesSection from '../features/messages/AdminMessagesSection';
import FeedbackArchive from '../features/feedback/FeedbackArchive';
import FeatureRequestAdmin from '../features/feedback/FeatureRequestAdmin';
import AnnouncementAdmin from '../features/feedback/AnnouncementAdmin';
import InactiveUsersSection from '../features/inactivity/InactiveUsersSection';
import { userStats, recordBreakdown } from '../features/admin/userStats';
import TotalUsersBreakdown from '../features/admin/TotalUsersBreakdown';
import EmailCodeAdminCard from '../features/emailCode/EmailCodeAdminCard';
import UniversalAiKeyCard from '../features/universalAi/UniversalAiKeyCard';
import DeskAiAdmin from '../features/deskAi/DeskAiAdmin';
import { db } from '../firebase';
import {
  BarChart, Bar, LineChart, Line,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell,
} from 'recharts';
import ktLogo from '../assets/KT-Favicon.webp';
import {
  Users, Plus, BadgeCheck, ShieldOff, ShieldCheck, LogOut,
  X, Loader2, AlertCircle, RefreshCw, LayoutDashboard,
  Key, Eye, EyeOff, CheckCircle2, FlaskConical, Lock,
  Bell, UserPlus, Clock, Moon, Sun, Trash2,
  ToggleLeft, ToggleRight, Bug, Gift, BarChart2, Download,
  FileSpreadsheet, UserCheck, MessageSquare, Lightbulb, UserX, Search,
  Cpu, Sparkles, ExternalLink, Megaphone, Bot,
} from 'lucide-react';
import { isSignupNotice } from '../features/admin/notices';
import {
  saveGeminiKey, getGeminiKeyStatus, testGeminiKey,
  saveDeskGeminiKey, getDeskGeminiKeyStatus,
  getVertexBackupStatus, setVertexBackupEnabled, setVertexBackupDailyLimit, testVertexBackup,
  listAvailableGeminiModels, saveGeminiModelPin, getGeminiModelPin
} from '../services/geminiConfig';
import {
  saveNvidiaConfig, getNvidiaKeyStatus, testNvidiaKey,
  POPULAR_TEXT_MODELS, POPULAR_IMAGE_MODELS, listAvailableNvidiaModels,
} from '../services/nvidiaConfig';
import { saveAs } from 'file-saver';

// Mirrors MAX_ACCOUNTS in functions/index.js's registerUser — keep in sync.
// Bulk-approving pending accounts must never push active users past this cap.
const MAX_ACCOUNTS = 1000;

// ── style tokens ──────────────────────────────────────────────────────────────
const card = {
  background: 'var(--kt-card)', borderRadius: 14,
  border: '1px solid var(--kt-border)', padding: '20px 22px',
};
const inputStyle = {
  width: '100%', boxSizing: 'border-box',
  padding: '10px 12px', border: '1.5px solid rgba(45,106,79,0.2)',
  borderRadius: 8, fontSize: 14, background: 'var(--kt-input-bg)',
  color: 'var(--kt-text-primary)', outline: 'none', fontFamily: 'inherit',
};
const labelStyle = {
  display: 'block', fontSize: 11, fontWeight: 700,
  color: 'var(--kt-text-secondary)', textTransform: 'uppercase',
  letterSpacing: '0.07em', marginBottom: 6,
};
const btnPrimary = {
  background: '#2d6a4f', color: '#fff', border: 'none',
  borderRadius: 8, padding: '10px 20px', fontSize: 13,
  fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  display: 'flex', alignItems: 'center', gap: 6,
};
const btnSecondary = {
  background: 'var(--kt-surface)', color: '#1a3d2b', border: '1px solid rgba(45,106,79,0.2)',
  borderRadius: 8, padding: '8px 14px', fontSize: 12,
  fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
  display: 'flex', alignItems: 'center', gap: 5,
};

// Activity color-coding (usage recency, distinct from account-enablement Status column)
const ACTIVITY_COLORS = {
  green:  '#2d6a4f', // Active — used kaTuro in the last 7 days
  orange: '#d97706', // Mid-active — used it 8–30 days ago
  red:    '#c0392b', // Inactive — no activity in 30+ days, or never logged in
};

// ── Modal backdrop ────────────────────────────────────────────────────────────
function Modal({ onClose, title, children }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 100,
      background: 'rgba(13,34,24,0.55)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 20,
    }} onClick={onClose}>
      <div style={{
        background: 'var(--kt-card)', borderRadius: 16, padding: '28px 28px 24px',
        width: '100%', maxWidth: 440, boxShadow: '0 20px 60px rgba(13,34,24,0.18)',
      }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{title}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 4 }}>
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ── Add User modal ────────────────────────────────────────────────────────────
function AddUserModal({ onClose, onSuccess }) {
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [plan,     setPlan]     = useState('free');
  const [until,    setUntil]    = useState(defaultSubscriptionEnd());
  const [saving,   setSaving]   = useState(false);
  const [err,      setErr]      = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    if (!email.trim() || !password.trim()) { setErr('Email and password are required.'); return; }
    if (password.length < 6) { setErr('Password must be at least 6 characters.'); return; }
    setSaving(true); setErr('');
    try {
      await adminCreateUser(email.trim().toLowerCase(), password, { plan, subscriptionUntil: plan === 'subscription' ? until || null : null });
      onSuccess();
      onClose();
    } catch (ex) {
      setErr(ex.message || 'Failed to create account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title="Add New User">
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <label style={labelStyle}>Email</label>
          <input style={inputStyle} type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="teacher@school.edu.ph" required />
        </div>
        <div>
          <label style={labelStyle}>Password</label>
          <input style={inputStyle} type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Min 6 characters" required />
        </div>
        <div>
          <label style={labelStyle}>Plan</label>
          <PlanPicker plan={plan} setPlan={setPlan} until={until} setUntil={setUntil} />
        </div>
        {err && (
          <div style={{ display: 'flex', gap: 7, alignItems: 'flex-start', background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '10px 12px' }}>
            <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
            <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{err}</p>
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" onClick={onClose} style={btnSecondary}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
            {saving ? <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Creating…</> : <><Plus size={14} /> Create Account</>}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Plans (Free / Subscription) ───────────────────────────────────────────────
// Default subscription end: the coming June 30 (end of a DepEd school year).
function defaultSubscriptionEnd(now = new Date()) {
  const y = now.getMonth() >= 6 ? now.getFullYear() + 1 : now.getFullYear();
  return `${y}-06-30`;
}

function PlanPicker({ plan, setPlan, until, setUntil }) {
  const noEnd = plan === 'subscription' && !until;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {[
          { id: 'free', title: 'Free', desc: 'Lower daily AI limits' },
          { id: 'subscription', title: 'Subscription', desc: 'Full daily AI limits' },
        ].map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => setPlan(o.id)}
            aria-pressed={plan === o.id}
            style={{
              flex: 1, textAlign: 'left', cursor: 'pointer', borderRadius: 8, padding: '8px 10px', fontFamily: 'inherit',
              border: plan === o.id ? '2px solid #2d6a4f' : '1px solid var(--kt-border)',
              background: plan === o.id ? '#d8f3dc' : 'var(--kt-surface)',
            }}
          >
            <span style={{ display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{o.title}</span>
            <span style={{ display: 'block', fontSize: 11, color: 'var(--kt-text-secondary)' }}>{o.desc}</span>
          </button>
        ))}
      </div>
      {plan === 'subscription' && (
        <div>
          <label style={labelStyle}>Subscription ends on</label>
          <input style={{ ...inputStyle, opacity: noEnd ? 0.5 : 1 }} type="date" value={until || ''} disabled={noEnd} onChange={(e) => setUntil(e.target.value)} />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 6, fontSize: 12, color: 'var(--kt-text-secondary)' }}>
            <input type="checkbox" checked={noEnd} onChange={(e) => setUntil(e.target.checked ? '' : defaultSubscriptionEnd())} /> No end date
          </label>
          <p style={{ margin: '5px 0 0', fontSize: 11, color: 'var(--kt-text-secondary)' }}>When it ends, the teacher goes back to Free automatically. They see a renewal reminder 7 days before.</p>
        </div>
      )}
    </div>
  );
}

function PlanBadge({ teacher }) {
  const info = planInfo(teacher);
  const sub = info.mode === 'subscription';
  const ended = sub && info.expired;
  return (
    <span title={planStatusText(info)} style={{
      fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '3px 9px', whiteSpace: 'nowrap',
      background: ended ? 'rgba(224,92,92,0.1)' : sub ? '#1F3A2E' : 'var(--kt-surface)',
      color: ended ? '#c0392b' : sub ? '#E4D5AC' : 'var(--kt-text-secondary)',
      border: sub && !ended ? 'none' : '1px solid var(--kt-border)',
    }}>
      {ended ? `Ended ${formatPlanDate(info.until)}` : sub ? (info.until ? `Subscription · until ${formatPlanDate(info.until)}` : 'Subscription') : 'Free'}
    </span>
  );
}

function SetPlanModal({ target, onClose, onSuccess }) {
  const current = planInfo(target);
  const [plan,   setPlan]   = useState(current.mode);
  const [until,  setUntil]  = useState(current.until ? current.until.toLocaleDateString('en-CA') : defaultSubscriptionEnd());
  const [note,   setNote]   = useState('');
  const [saving, setSaving] = useState(false);
  const [err,    setErr]    = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    if (plan === 'subscription' && until && until < new Date().toLocaleDateString('en-CA')) {
      setErr('The end date is in the past. Pick a future date, or tick "No end date".');
      return;
    }
    setSaving(true); setErr('');
    try {
      await adminSetAccess(target.id, plan, plan === 'subscription' ? until || null : null, note.trim());
      onSuccess();
      onClose();
    } catch (ex) {
      setErr(ex.message || 'Failed to update the plan.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title={`Plan — ${target.displayName || target.email}`}>
      <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ background: 'var(--kt-surface)', borderRadius: 8, padding: '10px 14px' }}>
          <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)' }}>Current plan</p>
          <p style={{ margin: '2px 0 0', fontSize: 15, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{planStatusText(current)}</p>
        </div>
        <PlanPicker plan={plan} setPlan={setPlan} until={until} setUntil={setUntil} />
        <div>
          <label style={labelStyle}>Note (optional)</label>
          <input style={inputStyle} type="text" value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Paid via GCash, ref 1234 — SY 2026-2027" />
        </div>
        {err && (
          <div style={{ display: 'flex', gap: 7, alignItems: 'flex-start', background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '10px 12px' }}>
            <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
            <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{err}</p>
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 4 }}>
          <button type="button" onClick={onClose} style={btnSecondary}>Cancel</button>
          <button type="submit" disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
            {saving ? <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</> : <><BadgeCheck size={14} /> Save plan</>}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// ── Change Password modal ─────────────────────────────────────────────────────
function ChangePasswordModal({ target, onClose, onSuccess }) {
  const [newPassword, setNewPassword] = useState('');
  const [showNew,     setShowNew]     = useState(false);
  const [saving,      setSaving]      = useState(false);
  const [err,         setErr]         = useState('');
  const [done,        setDone]        = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (newPassword.length < 6) { setErr('Password must be at least 6 characters.'); return; }
    setSaving(true); setErr('');
    try {
      await adminChangePassword(target.id, newPassword);
      onSuccess(target.id);
      setDone(true);
    } catch (ex) {
      setErr(ex.message || 'Failed to change password.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal onClose={onClose} title={`Password — ${target.email}`}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

        <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)' }}>
          Passwords are never stored or shown. Set a new one below; it works immediately, and the teacher signs in with it.
        </p>

        {done ? (
          <>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: '#d8f3dc', border: '1px solid rgba(45,106,79,0.2)', borderRadius: 8, padding: '12px 14px' }}>
              <CheckCircle2 size={15} color="#2d6a4f" style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <p style={{ margin: '0 0 2px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Password changed.</p>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)' }}>The teacher can sign in with the new password now.</p>
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={onClose} style={btnPrimary}><CheckCircle2 size={14} /> Done</button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={labelStyle}>New Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showNew ? 'text' : 'password'}
                  value={newPassword}
                  onChange={e => { setNewPassword(e.target.value); setErr(''); }}
                  placeholder="Min 6 characters"
                  style={{ ...inputStyle, paddingRight: 42, fontFamily: '"DM Mono", monospace', fontSize: 13 }}
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => setShowNew(v => !v)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 0 }}
                >
                  {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            {err && (
              <div style={{ display: 'flex', gap: 7, alignItems: 'flex-start', background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '10px 12px' }}>
                <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
                <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{err}</p>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button type="button" onClick={onClose} style={btnSecondary}>Cancel</button>
              <button type="submit" disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
                {saving
                  ? <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
                  : <><Lock size={14} /> Set New Password</>
                }
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

// ── User Details modal ───────────────────────────────────────────────────────
// Declared at module scope on purpose: nested inside UserDetailsModal this was
// a new component type on every render, so React remounted all seven rows each
// time instead of updating them.
// `now` is passed in rather than read from the clock inside, so rendering stays
// pure — calling Date.now() during render makes output depend on when React
// happens to render, which is exactly what it may do more than once.
function timeAgo(ts, now) {
  if (!ts) return '';
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  const diff = Math.floor((now - date.getTime()) / 1000);
  if (diff < 60)   return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' });
}

function Row({ label, value }) {
  return (
    <div style={{ display: 'flex', gap: 12, padding: '8px 0', borderBottom: '1px solid rgba(45,106,79,0.08)' }}>
      <span style={{ ...labelStyle, marginBottom: 0, width: 120, flexShrink: 0, lineHeight: '1.4' }}>{label}</span>
      <span style={{ fontSize: 13, color: 'var(--kt-text-primary)', fontWeight: 500, flex: 1, wordBreak: 'break-word' }}>{value || '—'}</span>
    </div>
  );
}

function UserDetailsModal({ teacher: t, onClose }) {
  const statusLabel = t.pendingApproval ? 'Pending Approval' : t.disabled ? 'Disabled' : 'Active';
  const statusColor = t.pendingApproval ? '#d97706' : t.disabled ? '#c0392b' : '#1a3d2b';
  const statusBg    = t.pendingApproval ? '#fef9e7' : t.disabled ? 'rgba(224,92,92,0.1)' : '#d8f3dc';

  const createdAt = t.createdAt
    ? (t.createdAt.toDate ? t.createdAt.toDate() : new Date(t.createdAt))
        .toLocaleString('en-PH', { dateStyle: 'long', timeStyle: 'short' })
    : '—';

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 100,
      background: 'rgba(13,34,24,0.6)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 20, overflowY: 'auto',
    }} onClick={onClose}>
      <div style={{
        background: 'var(--kt-card)', borderRadius: 18, padding: 0,
        width: '100%', maxWidth: 520, boxShadow: '0 20px 60px rgba(13,34,24,0.22)',
        overflow: 'hidden',
      }} onClick={e => e.stopPropagation()}>

        {/* Header */}
        <div style={{
          background: 'linear-gradient(135deg, #2d6a4f 0%, #52b788 100%)',
          padding: '20px 24px', display: 'flex', alignItems: 'center', gap: 14,
        }}>
          <div style={{
            width: 46, height: 46, borderRadius: '50%', flexShrink: 0,
            background: 'rgba(255,255,255,0.25)', display: 'grid', placeItems: 'center',
            fontSize: 18, fontWeight: 700, color: '#fff',
          }}>
            {(t.givenName?.[0] || t.email?.[0] || 'T').toUpperCase()}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#fff' }}>
              {t.givenName && t.surname ? `${t.givenName} ${t.mi ? t.mi + '. ' : ''}${t.surname}` : t.displayName || t.email}
            </p>
            <p style={{ margin: '2px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>{t.email}</p>
          </div>
          <span style={{ fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '4px 10px', background: statusBg, color: statusColor }}>
            {statusLabel}
          </span>
          <button onClick={onClose} style={{ background: 'rgba(255,255,255,0.2)', border: 'none', cursor: 'pointer', color: '#fff', borderRadius: 8, padding: 6 }}>
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div style={{ padding: '20px 24px' }}>

          {/* Fields */}
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <Row label="First Name"   value={t.givenName} />
            <Row label="Middle Init." value={t.mi} />
            <Row label="Last Name"    value={t.surname} />
            <Row label="School"       value={t.school} />
            <Row label="Email"        value={t.email} />
            <Row label="Plan" value={planStatusText(planInfo(t))} />
            <Row label="Signed Up"    value={createdAt} />
          </div>
        </div>

        {/* Footer */}
        <div style={{ padding: '14px 24px', borderTop: '1px solid rgba(45,106,79,0.1)', display: 'flex', justifyContent: 'flex-end' }}>
          <button onClick={onClose} style={btnPrimary}><X size={14} /> Close</button>
        </div>
      </div>
    </div>
  );
}

// ── Analytics Section ─────────────────────────────────────────────────────────
const FEATURE_LABELS = {
  ilaw_generated:        'ILAW Lesson',
  dll_generated:         'Daily Lesson Log',
  cot_generated:         'COT Plan',
  quiz_generated:        'Quiz',
  bubble_sheet_generated:'Bubble Sheet',
  lesson_exported_docx:  'DOCX Export',
  lesson_shared:         'Share Link',
  login:                 'Site Visit',
  shares_post_created:   'Shares Post',
  shares_comment_added:  'Shares Comment',
  shares_reaction_added: 'Shares Reaction',
  shares_follow_added:   'Shares Follow',
  test_builder_tos_generated:   'Test Builder TOS',
  test_builder_items_generated: 'Test Builder Items',
  action_research_phase1_generated: 'Action Research P1',
  action_research_phase2_generated: 'Action Research P2',
  action_research_phase3_generated: 'Action Research P3',
  action_research_phase4_generated: 'Action Research P4',
  action_research_phase5_generated: 'Action Research P5',
  action_research_phase6_generated: 'Action Research P6',
  action_research_completed:        'Action Research Completed',
  protect_chat_used:   'kaTuro Protect Chat',
  protect_case_filed:  'kaTuro Protect Case Filed',
};

// Diagnostic event types — power specific charts (reliability, funnels) but
// don't represent a teacher "using a feature," so they're excluded from
// feature-popularity and adoption-depth aggregates.
const NON_FEATURE_EVENTS = new Set([
  'login', 'ai_generation',
  'lessongen_step_viewed', 'dllgen_step_viewed', 'cotgen_step_viewed', 'test_builder_step_viewed',
  'protect_step_viewed',
]);

const FEATURE_COLORS = [
  '#2d6a4f','#40916c','#52b788','#74c69d',
  '#e8a320','#6d28d9','#0284c7','#e05c5c','#16a34a',
];

function buildDailyData(events, days = 30) {
  const buckets = {};
  const now = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now - i * 86400000);
    const key = manilaToday(d);
    buckets[key] = { count: 0, uids: new Set() };
  }
  events.forEach(e => {
    const d = e.ts?.toDate ? e.ts.toDate() : new Date(e.ts);
    const key = manilaToday(d);
    if (key in buckets) {
      buckets[key].count++;
      buckets[key].uids.add(e.uid);
    }
  });
  return Object.entries(buckets).map(([date, { count, uids }]) => ({
    date: date.slice(5), // MM-DD
    count,
    users: uids.size,
  }));
}

function buildTopVisitors(events, teachers, top = 5) {
  const counts = {};
  events.forEach(e => {
    if (e.feature !== 'login') return;
    counts[e.uid] = (counts[e.uid] || 0) + 1;
  });
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([uid, visits]) => {
      const t = teachers.find(t => t.id === uid);
      const label = t
        ? (t.givenName && t.surname ? `${t.givenName} ${t.surname}` : t.email || uid)
        : uid;
      return { uid, label, visits };
    });
}

function buildHourData(events) {
  const counts = Array.from({ length: 24 }, (_, h) => ({ hour: `${h}:00`, count: 0 }));
  events.forEach(e => {
    const d = e.ts?.toDate ? e.ts.toDate() : new Date(e.ts);
    counts[d.getHours()].count++;
  });
  return counts;
}

function buildFeatureData(events) {
  const counts = {};
  events.forEach(e => {
    const label = FEATURE_LABELS[e.feature] || e.feature;
    counts[label] = (counts[label] || 0) + 1;
  });
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => ({ name, count }));
}

const TOOL_LABELS = {
  ilaw: 'ILAW Lesson',
  dll:  'Daily Lesson Log',
  cot:  'COT Plan',
  quiz: 'Quiz',
  test_builder_items: 'Test Builder Items',
  ar_phase1: 'Action Research P1',
  ar_phase2: 'Action Research P2',
  ar_phase3: 'Action Research P3',
  ar_phase4: 'Action Research P4',
  ar_phase5_data: 'Action Research P5 (Data)',
  ar_phase5_instrument: 'Action Research P5 (Instrument)',
  ar_phase6: 'Action Research P6',
  protect_chat: 'kaTuro Protect Chat',
};

function formatDuration(ms) {
  if (ms == null) return '—';
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

// A failed dynamic import means the *page* went stale mid-session — a tab
// left open across a deploy, still naming a chunk hash a newer build has
// since replaced — not an AI/backend reliability problem. main.jsx already
// self-heals this with one guarded reload ('vite:preloadError' handler), so
// counting it against the AI success rate would just be noise that doesn't
// reflect anything actionable about the AI tools themselves. Matched against
// the handful of phrasings different browsers use for the same failure.
const STALE_DEPLOY_ERROR_PATTERNS = [
  /failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /importing a module script failed/i,
];
function isStaleDeployError(message) {
  return STALE_DEPLOY_ERROR_PATTERNS.some(re => re.test(message || ''));
}

/**
 * Reliability of AI generation calls — separate from feature-popularity
 * counts, since a failed attempt still logs an 'ai_generation' event but
 * must never be confused with a successful '*_generated' feature use.
 */
function buildGenerationStats(events) {
  const genEvents = events.filter(e => e.feature === 'ai_generation' && !isStaleDeployError(e.error));
  const total     = genEvents.length;
  const successes = genEvents.filter(e => e.success).length;
  const successRate = total > 0 ? Math.round((successes / total) * 100) : null;

  const durations = genEvents
    .filter(e => e.success && typeof e.durationMs === 'number')
    .map(e => e.durationMs);
  const avgDurationMs = durations.length > 0
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;

  const recentErrors = genEvents
    .filter(e => !e.success)
    .sort((a, b) => (b.ts?.toMillis?.() || 0) - (a.ts?.toMillis?.() || 0))
    .slice(0, 5);

  // Shown separately, muted, below the real errors -- visible for awareness
  // but never mixed into the reliability stats above.
  const staleDeployErrors = events
    .filter(e => e.feature === 'ai_generation' && isStaleDeployError(e.error))
    .sort((a, b) => (b.ts?.toMillis?.() || 0) - (a.ts?.toMillis?.() || 0))
    .slice(0, 5);

  return { total, successes, failures: total - successes, successRate, avgDurationMs, recentErrors, staleDeployErrors };
}

function teacherCreatedMs(t) {
  return t?.createdAt?.toMillis ? t.createdAt.toMillis() : null;
}

/** New signups per day, from teachers.createdAt — no new instrumentation needed. */
function buildSignupData(teachers, days = 30) {
  const buckets = {};
  const now = Date.now();
  for (let i = days - 1; i >= 0; i--) {
    const key = manilaToday(new Date(now - i * 86400000));
    buckets[key] = 0;
  }
  teachers.forEach(t => {
    const ms = teacherCreatedMs(t);
    if (!ms) return;
    const key = manilaToday(new Date(ms));
    if (key in buckets) buckets[key]++;
  });
  return Object.entries(buckets).map(([date, count]) => ({ date: date.slice(5), count }));
}

/** Top schools by teacher count — reuses the school field already collected at signup. */
function buildTopSchools(teachers, top = 8) {
  const counts = {};
  teachers.forEach(t => {
    const school = (t.school || '').trim();
    if (school) counts[school] = (counts[school] || 0) + 1;
  });
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([school, count]) => ({ school, count }));
}

/** How many distinct features each active teacher touched — depth, not just volume. */
function buildAdoptionDepth(featureEvents) {
  const perUser = {};
  featureEvents.forEach(e => {
    (perUser[e.uid] ||= new Set()).add(e.feature);
  });
  const buckets = { '1 feature': 0, '2 features': 0, '3+ features': 0 };
  Object.values(perUser).forEach(set => {
    if (set.size === 1) buckets['1 feature']++;
    else if (set.size === 2) buckets['2 features']++;
    else if (set.size >= 3) buckets['3+ features']++;
  });
  return Object.entries(buckets).map(([name, count]) => ({ name, count }));
}

/** New vs. returning active users in the selected window, by signup date. */
function buildNewVsReturning(events, teachers, days) {
  const cutoff = Date.now() - days * 86400000;
  const activeUids = new Set(events.map(e => e.uid));
  let newCount = 0;
  let returningCount = 0;
  activeUids.forEach(uid => {
    const ms = teacherCreatedMs(teachers.find(t => t.id === uid));
    if (ms && ms >= cutoff) newCount++;
    else returningCount++;
  });
  return { newCount, returningCount };
}

/** Teachers who existed before the window but logged zero activity inside it. */
function buildInactiveCount(events, teachers, days) {
  const cutoff = Date.now() - days * 86400000;
  const activeUids = new Set(events.map(e => e.uid));
  return teachers.filter(t => {
    const ms = teacherCreatedMs(t);
    return ms && ms < cutoff && !activeUids.has(t.id);
  }).length;
}

/**
 * Weekly signup cohorts × Day-1/7/30 retention. A checkpoint only counts
 * toward the denominator once the cohort has actually reached that many
 * days since signup — a teacher who joined 3 days ago is excluded from the
 * Day-7 calculation entirely rather than counted as churned.
 */
function buildRetentionCohorts(events, teachers, days) {
  const now = Date.now();
  const weeksBack = Math.max(1, Math.min(8, Math.ceil(days / 7)));
  const eventsByUid = {};
  events.forEach(e => {
    const ms = e.ts?.toMillis ? e.ts.toMillis() : null;
    if (ms) (eventsByUid[e.uid] ||= []).push(ms);
  });

  const cohorts = [];
  for (let w = weeksBack - 1; w >= 0; w--) {
    const weekStart = now - (w + 1) * 7 * 86400000;
    const weekEnd   = now - w * 7 * 86400000;
    const cohortTeachers = teachers.filter(t => {
      const ms = teacherCreatedMs(t);
      return ms && ms >= weekStart && ms < weekEnd;
    });
    if (cohortTeachers.length === 0) continue;

    const checkpoint = (dayN) => {
      let retained = 0;
      let eligible = 0;
      cohortTeachers.forEach(t => {
        const signupMs = teacherCreatedMs(t);
        const checkMs = signupMs + dayN * 86400000;
        if (checkMs > now) return;
        eligible++;
        const hits = eventsByUid[t.id] || [];
        if (hits.some(ms => ms >= signupMs && ms <= checkMs)) retained++;
      });
      return eligible > 0 ? Math.round((retained / eligible) * 100) : null;
    };

    cohorts.push({
      label: new Date(weekStart).toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }),
      size: cohortTeachers.length,
      day1:  checkpoint(1),
      day7:  checkpoint(7),
      day30: checkpoint(30),
    });
  }
  return cohorts;
}

/** Sessions per active user (30-minute inactivity gap closes a session) and average length. */
function buildSessionStats(events) {
  const byUser = {};
  events.forEach(e => {
    const ms = e.ts?.toMillis ? e.ts.toMillis() : null;
    if (ms) (byUser[e.uid] ||= []).push(ms);
  });

  const GAP_MS = 30 * 60 * 1000;
  let totalSessions = 0;
  const durations = [];

  Object.values(byUser).forEach(timestamps => {
    timestamps.sort((a, b) => a - b);
    let sessionStart = timestamps[0];
    let lastTs = timestamps[0];
    totalSessions++;
    for (let i = 1; i < timestamps.length; i++) {
      if (timestamps[i] - lastTs > GAP_MS) {
        durations.push(lastTs - sessionStart);
        totalSessions++;
        sessionStart = timestamps[i];
      }
      lastTs = timestamps[i];
    }
    durations.push(lastTs - sessionStart);
  });

  const avgSessionMs = durations.length > 0
    ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length)
    : null;

  return { totalSessions, avgSessionMs };
}

/** Generation demand by subject and grade level — already logged in event metadata. */
function buildSubjectGradeData(featureEvents) {
  const subjectCounts = {};
  const gradeCounts   = {};
  featureEvents.forEach(e => {
    if (e.subject) subjectCounts[e.subject] = (subjectCounts[e.subject] || 0) + 1;
    if (e.grade)   gradeCounts[e.grade]     = (gradeCounts[e.grade]     || 0) + 1;
  });
  const toSorted = counts => Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  return { bySubject: toSorted(subjectCounts), byGrade: toSorted(gradeCounts) };
}

/**
 * kaTuro Protect gets its own dedicated analytics portion (not folded into
 * the generic feature list) since it's a sensitive, purpose-built tool whose
 * "is this worth keeping" question needs its own clear answer rather than
 * being buried in a shared chart with a dozen other features.
 */
function buildProtectSummary(events) {
  const viewerUids = new Set(events.filter(e => e.feature === 'protect_step_viewed').map(e => e.uid));
  const chatEvents = events.filter(e => e.feature === 'protect_chat_used');
  const caseEvents = events.filter(e => e.feature === 'protect_case_filed');
  return {
    uniqueUsers:  viewerUids.size,
    chatMessages: chatEvents.length,
    chatUsers:    new Set(chatEvents.map(e => e.uid)).size,
    casesFiled:   caseEvents.length,
    filers:       new Set(caseEvents.map(e => e.uid)).size,
  };
}

/** Unique teachers reaching each named step of a wizard, in declared order. */
function buildFunnel(events, eventName, stepOrder) {
  const stepUsers = {};
  stepOrder.forEach(s => { stepUsers[s] = new Set(); });
  events.forEach(e => {
    if (e.feature === eventName && stepUsers[e.step]) stepUsers[e.step].add(e.uid);
  });
  let prevCount = null;
  return stepOrder.map(step => {
    const count = stepUsers[step].size;
    const pctOfPrev = prevCount != null && prevCount > 0 ? Math.round((count / prevCount) * 100) : null;
    prevCount = count;
    return { step, count, pctOfPrev };
  });
}

const LESSONGEN_STEPS     = { step1: 'Session Setup', step2: 'Competency', step3: 'Generate' };
const DLLGEN_STEPS        = { step1: 'Setup', step2: 'Generate' };
const COTGEN_STEPS        = { step1: 'Lesson Info', step2: 'COT Indicators', step3: 'Generate' };
const TEST_BUILDER_STEPS  = { setup: 'Setup', blooms: "Bloom's Levels", tos: 'TOS', review: 'Review' };
const PROTECT_STEPS       = { chat: 'Chat', intake: 'Intake', filed: 'Filed Cases' };

function FunnelCard({ title, stepLabels, funnel }) {
  const maxCount = funnel[0]?.count || 0;
  if (maxCount === 0) return null;
  return (
    <div style={card}>
      <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{title}</p>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {funnel.map((f, i) => (
          <div key={f.step}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kt-text-primary)' }}>{stepLabels[f.step] || f.step}</span>
              <span style={{ fontSize: 12, fontFamily: '"DM Mono", monospace', color: 'var(--kt-text-secondary)' }}>
                {f.count}{i > 0 && f.pctOfPrev != null ? ` (${f.pctOfPrev}% of prev step)` : ''}
              </span>
            </div>
            <div style={{ height: 8, borderRadius: 4, background: 'var(--kt-surface)', overflow: 'hidden' }}>
              <div style={{
                height: '100%', borderRadius: 4,
                width: `${maxCount > 0 ? (f.count / maxCount) * 100 : 0}%`,
                background: FEATURE_COLORS[i % FEATURE_COLORS.length],
              }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatChip({ label, value, color }) {
  return (
    <div style={{
      background: 'var(--kt-surface)', borderRadius: 10,
      padding: '12px 18px', border: '1px solid var(--kt-border)',
      display: 'flex', flexDirection: 'column', gap: 2,
    }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{label}</span>
      <span style={{ fontSize: 24, fontWeight: 700, color: color || 'var(--kt-text-primary)', fontFamily: '"DM Mono", monospace' }}>{value}</span>
    </div>
  );
}

/** Rasterizes one chart DOM node to a small compressed JPEG (data URL) for PDF embedding. */
async function captureChartJPEG(el, html2canvas, maxWidth = 800, quality = 0.7) {
  if (!el) return null;
  const canvas = await html2canvas(el, { scale: 1.5, backgroundColor: '#ffffff', useCORS: true, logging: false });
  let out = canvas;
  if (canvas.width > maxWidth) {
    const scale = maxWidth / canvas.width;
    const resized = document.createElement('canvas');
    resized.width = maxWidth;
    resized.height = Math.round(canvas.height * scale);
    resized.getContext('2d').drawImage(canvas, 0, 0, resized.width, resized.height);
    out = resized;
  }
  return { dataUrl: out.toDataURL('image/jpeg', quality), width: out.width, height: out.height };
}

function csvRow(cells) {
  return cells.map(c => {
    const s = String(c ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(',');
}

function AnalyticsSection({ teachers = [] }) {
  const [events,     setEvents]     = useState([]);
  const [loading,    setLoading]    = useState(false);
  const [range,      setRange]      = useState(30);
  const [exporting,  setExporting]  = useState(false);
  const featureChartRef = useRef(null);
  const dailyChartRef   = useRef(null);
  const signupChartRef  = useRef(null);
  const subjectChartRef = useRef(null);
  const gradeChartRef   = useRef(null);

  async function handleExportPDF() {
    if (exporting) return;
    setExporting(true);
    try {
      const { jsPDF } = await import('jspdf');
      const autoTable = (await import('jspdf-autotable')).default;
      const html2canvas = (await import('html2canvas')).default;

      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageW = doc.internal.pageSize.getWidth();
      const pageH = doc.internal.pageSize.getHeight();
      const marginX = 14;
      const marginTop = 20;
      const marginBottom = 16;
      const contentW = pageW - marginX * 2;

      const now = new Date();
      const rangeStart = new Date(now.getTime() - (range - 1) * 86400000);
      const fmtDate = d => d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
      const exportedAt = now.toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });

      let y = marginTop;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(26, 61, 43);
      doc.text('kaTuro AI — Usage Analytics Report', marginX, y);
      y += 7;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(90, 90, 90);
      doc.text(`Date range: ${fmtDate(rangeStart)} – ${fmtDate(now)} (last ${range} days)`, marginX, y);
      y += 5;
      doc.text(`Exported ${exportedAt}`, marginX, y);
      y += 9;

      const sectionTitle = (text) => {
        if (y > pageH - marginBottom - 20) { doc.addPage(); y = marginTop; }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(26, 61, 43);
        doc.text(text, marginX, y);
        y += 6;
      };

      const table = (opts) => {
        autoTable(doc, {
          startY: y,
          margin: { left: marginX, right: marginX, bottom: marginBottom },
          styles: { font: 'helvetica', fontSize: 9, cellPadding: 3, textColor: [40, 40, 40], overflow: 'linebreak' },
          headStyles: { fillColor: [45, 106, 79], textColor: 255, fontStyle: 'bold' },
          alternateRowStyles: { fillColor: [244, 249, 246] },
          ...opts,
        });
        y = doc.lastAutoTable.finalY + 8;
      };

      const addChartImage = async (ref) => {
        const captured = await captureChartJPEG(ref.current, html2canvas);
        if (!captured) return;
        const imgW = contentW;
        const imgH = (captured.height / captured.width) * imgW;
        if (y + imgH > pageH - marginBottom) { doc.addPage(); y = marginTop; }
        doc.addImage(captured.dataUrl, 'JPEG', marginX, y, imgW, imgH);
        y += imgH + 9;
      };

      // KPI summary
      sectionTitle('KPI Summary');
      table({
        head: [['Metric', 'Value']],
        body: [
          ['Total Events', String(totalEvents)],
          ['Unique Users', String(uniqueUsers)],
          ['Site Visits', String(siteVisits)],
          ['Sessions', String(sessionStats.totalSessions)],
          ['Stickiness', stickiness == null ? '—' : `${stickiness}%`],
          ['Generation Success Rate', genStats.successRate == null ? '—' : `${genStats.successRate}%`],
          ['Avg Generation Time', formatDuration(genStats.avgDurationMs)],
          ['Avg Session Length', formatDuration(sessionStats.avgSessionMs)],
          ['New Users', String(newCount)],
          ['Returning Users', String(returningCount)],
          ['Inactive Users', String(inactiveCount)],
          ['Top Feature', topFeature],
          ['Peak Hour', peakHour],
        ],
        columnStyles: { 0: { cellWidth: 70 } },
      });

      // Most Used Features
      sectionTitle('Most Used Features');
      table({ head: [['Feature', 'Uses']], body: featureData.map(f => [f.name, String(f.count)]) });
      await addChartImage(featureChartRef);

      // Daily Usage
      sectionTitle(`Daily Usage — Last ${range} Days`);
      table({ head: [['Date', 'Events', 'Active Users']], body: dailyData.map(d => [d.date, String(d.count), String(d.users)]) });
      await addChartImage(dailyChartRef);

      // New Signups
      sectionTitle(`New Signups — Last ${range} Days`);
      table({ head: [['Date', 'Signups']], body: signupData.map(d => [d.date, String(d.count)]) });
      await addChartImage(signupChartRef);

      // Retention Cohorts
      if (retentionCohorts.length > 0) {
        sectionTitle('Weekly Retention Cohorts');
        table({
          head: [['Cohort (week of)', 'Size', 'Day 1', 'Day 7', 'Day 30']],
          body: retentionCohorts.map(c => [
            c.label, String(c.size),
            c.day1 == null ? '—' : `${c.day1}%`,
            c.day7 == null ? '—' : `${c.day7}%`,
            c.day30 == null ? '—' : `${c.day30}%`,
          ]),
        });
      }

      // Wizard Funnels
      const funnelSection = (title, stepLabels, funnel) => {
        if (!(funnel[0]?.count > 0)) return;
        sectionTitle(title);
        table({
          head: [['Step', 'Users', '% of Prev Step']],
          body: funnel.map(f => [stepLabels[f.step] || f.step, String(f.count), f.pctOfPrev == null ? '—' : `${f.pctOfPrev}%`]),
        });
      };
      funnelSection('Wizard Funnel — Lesson Gen (ILAW)', LESSONGEN_STEPS, lessonGenFunnel);
      funnelSection('Wizard Funnel — DLL Gen', DLLGEN_STEPS, dllGenFunnel);
      funnelSection('Wizard Funnel — COT Gen', COTGEN_STEPS, cotGenFunnel);
      funnelSection('Wizard Funnel — Test Builder', TEST_BUILDER_STEPS, testBuilderFunnel);

      // Generations by Subject / Grade
      if (bySubject.length > 0) {
        sectionTitle('Generations by Subject');
        table({ head: [['Subject', 'Generations']], body: bySubject.map(s => [s.name, String(s.count)]) });
        await addChartImage(subjectChartRef);
      }
      if (byGrade.length > 0) {
        sectionTitle('Generations by Grade Level');
        table({ head: [['Grade', 'Generations']], body: byGrade.map(g => [g.name, String(g.count)]) });
        await addChartImage(gradeChartRef);
      }

      // Top Schools
      if (topSchools.length > 0) {
        sectionTitle('Top Schools');
        table({ head: [['#', 'School', 'Teachers']], body: topSchools.map((s, i) => [String(i + 1), s.school, String(s.count)]) });
      }

      // Most Frequent Visitors
      if (topVisitors.length > 0) {
        sectionTitle('Most Frequent Visitors');
        table({ head: [['#', 'Teacher', 'Visits']], body: topVisitors.map((v, i) => [String(i + 1), v.label, String(v.visits)]) });
      }

      // Recent Generation Errors
      if (genStats.recentErrors.length > 0) {
        sectionTitle('Recent Generation Errors');
        table({
          head: [['Tool', 'When', 'Duration', 'Error']],
          body: genStats.recentErrors.map(e => [
            TOOL_LABELS[e.tool] || e.tool || '—',
            e.ts?.toDate ? e.ts.toDate().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—',
            typeof e.durationMs === 'number' ? formatDuration(e.durationMs) : '—',
            e.error || 'Unknown error',
          ]),
          columnStyles: { 3: { cellWidth: 70 } },
        });
      }

      // Footer on every page
      const pageCount = doc.internal.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        doc.setPage(i);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(150, 150, 150);
        doc.text(`kaTuro AI Analytics — Exported ${exportedAt}`, marginX, pageH - 8);
        doc.text(`Page ${i} of ${pageCount}`, pageW - marginX, pageH - 8, { align: 'right' });
      }

      doc.save(`katuro-analytics-${range}d-${manilaToday(new Date())}.pdf`);
    } catch (err) {
      console.error('Analytics PDF export failed:', err);
    } finally {
      setExporting(false);
    }
  }

  function handleExportCSV() {
    const lines = [];
    const section = (title, head, body) => {
      lines.push(csvRow([title]));
      if (head) lines.push(csvRow(head));
      body.forEach(r => lines.push(csvRow(r)));
      lines.push('');
    };

    section('KPI Summary', ['Metric', 'Value'], [
      ['Total Events', totalEvents],
      ['Unique Users', uniqueUsers],
      ['Site Visits', siteVisits],
      ['Sessions', sessionStats.totalSessions],
      ['Stickiness %', stickiness ?? ''],
      ['Generation Success Rate %', genStats.successRate ?? ''],
      ['Avg Generation Time', formatDuration(genStats.avgDurationMs)],
      ['Avg Session Length', formatDuration(sessionStats.avgSessionMs)],
      ['New Users', newCount],
      ['Returning Users', returningCount],
      ['Inactive Users', inactiveCount],
      ['Top Feature', topFeature],
      ['Peak Hour', peakHour],
    ]);

    section('Most Used Features', ['Feature', 'Uses'], featureData.map(f => [f.name, f.count]));
    section(`Daily Usage (Last ${range} Days)`, ['Date', 'Events', 'Active Users'], dailyData.map(d => [d.date, d.count, d.users]));
    section(`New Signups (Last ${range} Days)`, ['Date', 'Signups'], signupData.map(d => [d.date, d.count]));

    if (retentionCohorts.length > 0) {
      section('Retention Cohorts', ['Cohort (week of)', 'Size', 'Day 1 %', 'Day 7 %', 'Day 30 %'],
        retentionCohorts.map(c => [c.label, c.size, c.day1 ?? '', c.day7 ?? '', c.day30 ?? '']));
    }

    const funnelRows = (funnel, stepLabels) => funnel.map(f => [stepLabels[f.step] || f.step, f.count, f.pctOfPrev ?? '']);
    if (lessonGenFunnel[0]?.count > 0) section('Wizard Funnel - Lesson Gen (ILAW)', ['Step', 'Users', '% of Prev Step'], funnelRows(lessonGenFunnel, LESSONGEN_STEPS));
    if (dllGenFunnel[0]?.count > 0) section('Wizard Funnel - DLL Gen', ['Step', 'Users', '% of Prev Step'], funnelRows(dllGenFunnel, DLLGEN_STEPS));
    if (cotGenFunnel[0]?.count > 0) section('Wizard Funnel - COT Gen', ['Step', 'Users', '% of Prev Step'], funnelRows(cotGenFunnel, COTGEN_STEPS));
    if (testBuilderFunnel[0]?.count > 0) section('Wizard Funnel - Test Builder', ['Step', 'Users', '% of Prev Step'], funnelRows(testBuilderFunnel, TEST_BUILDER_STEPS));

    if (bySubject.length > 0) section('Generations by Subject', ['Subject', 'Generations'], bySubject.map(s => [s.name, s.count]));
    if (byGrade.length > 0) section('Generations by Grade Level', ['Grade', 'Generations'], byGrade.map(g => [g.name, g.count]));
    if (topSchools.length > 0) section('Top Schools', ['#', 'School', 'Teachers'], topSchools.map((s, i) => [i + 1, s.school, s.count]));
    if (topVisitors.length > 0) section('Most Frequent Visitors', ['#', 'Teacher', 'Visits'], topVisitors.map((v, i) => [i + 1, v.label, v.visits]));
    if (genStats.recentErrors.length > 0) {
      section('Recent Generation Errors', ['Tool', 'When', 'Duration', 'Error'], genStats.recentErrors.map(e => [
        TOOL_LABELS[e.tool] || e.tool || '',
        e.ts?.toDate ? e.ts.toDate().toISOString() : '',
        typeof e.durationMs === 'number' ? formatDuration(e.durationMs) : '',
        e.error || 'Unknown error',
      ]));
    }

    const blob = new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, `katuro-analytics-${range}d-${manilaToday(new Date())}.csv`);
  }

  // Guards against out-of-order responses: switching the range quickly (or
  // hammering Refresh) leaves several queries in flight, and a slower earlier
  // one could otherwise land last and overwrite the newer data — leaving the
  // chart showing 90 days while the button reads 7. Only the most recent
  // request is allowed to apply its result or clear the spinner; a superseded
  // one returns without touching state, because the request that replaced it
  // still owns the loading flag.
  const latestLoad = useRef(0);

  async function load(days) {
    const reqId = ++latestLoad.current;
    setLoading(true);
    try {
      const cutoff = Timestamp.fromMillis(Date.now() - days * 86400000);
      const snap = await getDocs(
        query(
          collection(db, 'usageEvents'),
          where('ts', '>=', cutoff),
          orderBy('ts', 'asc'),
        )
      );
      if (reqId !== latestLoad.current) return;
      setEvents(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch {
      // Non-fatal: the empty-state below already covers 'no data'.
    } finally {
      if (reqId === latestLoad.current) setLoading(false);
    }
  }

  // Deliberate suppression, not an oversight: this is the standard "fetch when
  // the input changes" effect, and the loading flag has to be raised before the
  // await or the spinner never appears. The rule is guarding against cascading
  // renders; the one extra pass here is the intended behaviour.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(range); }, [range]);

  // Admin accounts are excluded from analytics entirely — their logins,
  // visits, and feature usage shouldn't skew what's meant to measure
  // teacher behavior.
  const adminUids       = new Set(teachers.filter(t => t.isAdmin).map(t => t.id));
  const visibleTeachers = teachers.filter(t => !t.isAdmin);
  const visibleEvents   = events.filter(e => !adminUids.has(e.uid));

  const featureEvents = visibleEvents.filter(e => !NON_FEATURE_EVENTS.has(e.feature));
  const featureData = buildFeatureData(featureEvents);
  const dailyData   = buildDailyData(visibleEvents, range);
  const hourData    = buildHourData(visibleEvents);
  const topVisitors = buildTopVisitors(visibleEvents, visibleTeachers);
  const genStats    = buildGenerationStats(visibleEvents);
  const signupData  = buildSignupData(visibleTeachers, range);
  const topSchools  = buildTopSchools(visibleTeachers);
  const adoptionData = buildAdoptionDepth(featureEvents);
  const { newCount, returningCount } = buildNewVsReturning(visibleEvents, visibleTeachers, range);
  const inactiveCount = buildInactiveCount(visibleEvents, visibleTeachers, range);
  const { bySubject, byGrade } = buildSubjectGradeData(featureEvents);
  const retentionCohorts = buildRetentionCohorts(visibleEvents, visibleTeachers, range);
  const sessionStats = buildSessionStats(visibleEvents);
  const lessonGenFunnel    = buildFunnel(visibleEvents, 'lessongen_step_viewed', ['step1', 'step2', 'step3']);
  const dllGenFunnel       = buildFunnel(visibleEvents, 'dllgen_step_viewed', ['step1', 'step2']);
  const cotGenFunnel       = buildFunnel(visibleEvents, 'cotgen_step_viewed', ['step1', 'step2', 'step3']);
  const testBuilderFunnel  = buildFunnel(visibleEvents, 'test_builder_step_viewed', ['setup', 'blooms', 'tos', 'review']);
  const protectFunnel      = buildFunnel(visibleEvents, 'protect_step_viewed', ['chat', 'intake', 'filed']);
  const protectSummary     = buildProtectSummary(visibleEvents);
  const protectChatEvents  = visibleEvents.filter(e => e.feature === 'ai_generation' && e.tool === 'protect_chat');
  const protectChatStats   = buildGenerationStats(protectChatEvents);

  const totalEvents  = visibleEvents.length;
  const uniqueUsers  = new Set(visibleEvents.map(e => e.uid)).size;
  const dailyUsersAvg = dailyData.length > 0
    ? dailyData.reduce((sum, d) => sum + d.users, 0) / dailyData.length
    : 0;
  const stickiness = uniqueUsers > 0 ? Math.round((dailyUsersAvg / uniqueUsers) * 100) : null;
  const siteVisits   = visibleEvents.filter(e => e.feature === 'login').length;
  const topFeature   = featureData[0]?.name || '—';
  const peakHour     = hourData.reduce((best, h) => h.count > best.count ? h : best, { hour: '—', count: 0 }).hour;

  const successRateColor = genStats.successRate == null ? undefined
    : genStats.successRate >= 90 ? '#16a34a'
    : genStats.successRate >= 70 ? '#e8a320'
    : '#e05c5c';

  const chartHeight = 220;

  return (
    <div>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 18 }}>
        <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Usage Analytics</h2>
        <div style={{ display: 'flex', gap: 6 }}>
          {[7, 30, 90].map(d => (
            <button
              key={d}
              onClick={() => setRange(d)}
              style={{
                ...btnSecondary,
                fontSize: 11,
                padding: '5px 12px',
                background: range === d ? '#d8f3dc' : undefined,
                color: range === d ? '#1a3d2b' : undefined,
                fontWeight: range === d ? 700 : 500,
              }}
            >
              {d}d
            </button>
          ))}
          <button onClick={() => load(range)} style={{ ...btnSecondary, fontSize: 11, padding: '5px 10px' }} title="Refresh">
            <RefreshCw size={12} />
          </button>
          <button
            onClick={handleExportCSV}
            disabled={loading || visibleEvents.length === 0}
            style={{ ...btnSecondary, fontSize: 11, padding: '5px 12px', opacity: (loading || visibleEvents.length === 0) ? 0.6 : 1 }}
            title="Export raw metrics as CSV"
          >
            <FileSpreadsheet size={12} /> Export CSV
          </button>
          <button
            onClick={handleExportPDF}
            disabled={exporting || loading || visibleEvents.length === 0}
            style={{ ...btnPrimary, fontSize: 11, padding: '5px 12px', opacity: (exporting || loading || visibleEvents.length === 0) ? 0.6 : 1 }}
            title="Export analytics as PDF"
          >
            {exporting
              ? <><Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} /> Exporting…</>
              : <><Download size={12} /> Export PDF</>
            }
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ display: 'flex', justifyContent: 'center', padding: 48 }}>
          <Loader2 size={24} color="#2d6a4f" style={{ animation: 'spin 1s linear infinite' }} />
        </div>
      ) : visibleEvents.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '48px 20px', color: 'var(--kt-text-secondary)' }}>
          <BarChart2 size={36} style={{ opacity: 0.25, marginBottom: 12 }} />
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>No usage data yet</p>
          <p style={{ margin: '6px 0 0', fontSize: 12, opacity: 0.7 }}>Events will appear here once teachers start using the app.</p>
        </div>
      ) : (
        <div>
          {/* KPI chips */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 24 }}>
            <StatChip label="Total Events"   value={totalEvents}  color="#2d6a4f" />
            <StatChip label="Unique Users"   value={uniqueUsers}  color="#0284c7" />
            <StatChip label="Site Visits"    value={siteVisits}   color="#16a34a" />
            <StatChip label="Top Feature"    value={topFeature}   color="#e8a320" />
            <StatChip label="Peak Hour"      value={peakHour}     color="#6d28d9" />
            <StatChip
              label="Generation Success"
              value={genStats.successRate == null ? '—' : `${genStats.successRate}%`}
              color={successRateColor}
            />
            <StatChip label="Avg Generation Time" value={formatDuration(genStats.avgDurationMs)} color="#0284c7" />
            <StatChip label="Stickiness" value={stickiness == null ? '—' : `${stickiness}%`} color="#6d28d9" />
            <StatChip label="New Users" value={newCount} color="#16a34a" />
            <StatChip label="Returning Users" value={returningCount} color="#0284c7" />
            <StatChip label="Inactive Users" value={inactiveCount} color="#e05c5c" />
            <StatChip label="Sessions" value={sessionStats.totalSessions} color="#2d6a4f" />
            <StatChip label="Avg Session Length" value={formatDuration(sessionStats.avgSessionMs)} color="#e8a320" />
          </div>

          {/* Chart 1 — Most Used Features */}
          <div style={{ ...card, marginBottom: 20 }}>
            <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Most Used Features</p>
            <div ref={featureChartRef}>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={featureData} layout="vertical" margin={{ left: 8, right: 24, top: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(45,106,79,0.08)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }}
                  cursor={{ fill: 'rgba(45,106,79,0.05)' }}
                />
                <Bar dataKey="count" name="Uses" radius={[0, 4, 4, 0]}>
                  {featureData.map((_, i) => (
                    <Cell key={i} fill={FEATURE_COLORS[i % FEATURE_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2 — Daily Usage Trend */}
          <div style={{ ...card, marginBottom: 20 }}>
            <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Daily Usage &amp; Active Users — Last {range} Days</p>
            <div ref={dailyChartRef}>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <LineChart data={dailyData} margin={{ left: 0, right: 0, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,106,79,0.08)" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#4a6357' }} tickLine={false} axisLine={false} interval={Math.floor(dailyData.length / 8)} />
                <YAxis yAxisId="left" allowDecimals={false} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <YAxis yAxisId="right" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: '#0284c7' }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line yAxisId="left" type="monotone" dataKey="count" name="Events" stroke="#2d6a4f" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: '#2d6a4f' }} />
                <Line yAxisId="right" type="monotone" dataKey="users" name="Active Users" stroke="#0284c7" strokeWidth={2} dot={false} activeDot={{ r: 4, fill: '#0284c7' }} />
              </LineChart>
            </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 3 — Hour of Day Distribution */}
          <div style={card}>
            <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Activity by Hour of Day</p>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={hourData} margin={{ left: 0, right: 16, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,106,79,0.08)" vertical={false} />
                <XAxis dataKey="hour" tick={{ fontSize: 10, fill: '#4a6357' }} tickLine={false} axisLine={false} interval={2} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <Tooltip
                  contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }}
                />
                <Bar dataKey="count" name="Events" fill="#52b788" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Chart 4 — New Signups */}
          <div style={{ ...card, marginTop: 20 }}>
            <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>New Signups — Last {range} Days</p>
            <div ref={signupChartRef}>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={signupData} margin={{ left: 0, right: 16, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,106,79,0.08)" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#4a6357' }} tickLine={false} axisLine={false} interval={Math.floor(signupData.length / 8)} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }} />
                <Bar dataKey="count" name="Signups" fill="#16a34a" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 5 — Feature Adoption Depth */}
          <div style={{ ...card, marginTop: 20 }}>
            <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Feature Adoption Depth</p>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--kt-text-secondary)' }}>How many distinct features each active teacher touched this period</p>
            <ResponsiveContainer width="100%" height={chartHeight}>
              <BarChart data={adoptionData} margin={{ left: 0, right: 16, top: 4, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(45,106,79,0.08)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }} />
                <Bar dataKey="count" name="Teachers" fill="#6d28d9" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Weekly Retention Cohorts */}
          {retentionCohorts.length > 0 && (
            <div style={{ ...card, marginTop: 20 }}>
              <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Weekly Retention Cohorts</p>
              <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--kt-text-secondary)' }}>% of each signup-week cohort still active on Day 1 / 7 / 30 — a cell reads "—" until that cohort has actually reached that many days since signup</p>
              <div className="kt-scroll-x">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 420 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 70px 70px 70px 70px', gap: 8, padding: '0 12px 6px', borderBottom: '1px solid var(--kt-border)' }}>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Cohort (week of)</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' }}>Size</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' }}>Day 1</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' }}>Day 7</span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em', textAlign: 'center' }}>Day 30</span>
                </div>
                {retentionCohorts.map(c => (
                  <div key={c.label} style={{
                    display: 'grid', gridTemplateColumns: '1fr 70px 70px 70px 70px', gap: 8,
                    padding: '8px 12px', background: 'var(--kt-surface)', borderRadius: 8,
                    border: '1px solid var(--kt-border)', alignItems: 'center',
                  }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--kt-text-primary)' }}>{c.label}</span>
                    <span style={{ fontSize: 12, fontFamily: '"DM Mono", monospace', color: 'var(--kt-text-secondary)', textAlign: 'center' }}>{c.size}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, fontFamily: '"DM Mono", monospace', color: c.day1 == null ? 'var(--kt-text-secondary)' : '#16a34a', textAlign: 'center' }}>{c.day1 == null ? '—' : `${c.day1}%`}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, fontFamily: '"DM Mono", monospace', color: c.day7 == null ? 'var(--kt-text-secondary)' : '#0284c7', textAlign: 'center' }}>{c.day7 == null ? '—' : `${c.day7}%`}</span>
                    <span style={{ fontSize: 12, fontWeight: 700, fontFamily: '"DM Mono", monospace', color: c.day30 == null ? 'var(--kt-text-secondary)' : '#6d28d9', textAlign: 'center' }}>{c.day30 == null ? '—' : `${c.day30}%`}</span>
                  </div>
                ))}
              </div>
              </div>
            </div>
          )}

          {/* Wizard Funnels — where teachers drop off mid-flow */}
          {(lessonGenFunnel[0]?.count > 0 || dllGenFunnel[0]?.count > 0 || cotGenFunnel[0]?.count > 0 || testBuilderFunnel[0]?.count > 0) && (
            <div style={{ marginTop: 20 }}>
              <p style={{ margin: '0 0 12px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Wizard Funnels</p>
              <div className="kt-grid-2" style={{ gap: 20 }}>
                <FunnelCard title="Lesson Gen (ILAW)" stepLabels={LESSONGEN_STEPS} funnel={lessonGenFunnel} />
                <FunnelCard title="DLL Gen" stepLabels={DLLGEN_STEPS} funnel={dllGenFunnel} />
                <FunnelCard title="COT Gen" stepLabels={COTGEN_STEPS} funnel={cotGenFunnel} />
                <FunnelCard title="Test Builder" stepLabels={TEST_BUILDER_STEPS} funnel={testBuilderFunnel} />
              </div>
            </div>
          )}

          {/* kaTuro Protect — dedicated portion, not folded into the shared
              feature list. Always shown (unlike the wizard funnels above,
              which hide when empty) so "zero usage" is itself a visible,
              legible answer to "is this worth keeping" instead of the
              section just silently disappearing. */}
          <div style={{ ...card, marginTop: 20, borderLeft: '3px solid #dc2626' }}>
            <p style={{ margin: '0 0 4px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>kaTuro Protect</p>
            <p style={{ margin: '0 0 16px', fontSize: 12, color: 'var(--kt-text-secondary)' }}>
              Adoption for the child-protection decision-support tool, tracked separately from every other feature.
            </p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 20 }}>
              <StatChip label="Teachers Who Opened It" value={protectSummary.uniqueUsers} color="#dc2626" />
              <StatChip label="Chat Messages Sent"     value={protectSummary.chatMessages} color="#2d6a4f" />
              <StatChip label="Teachers Who Chatted"   value={protectSummary.chatUsers}    color="#0284c7" />
              <StatChip label="Cases Filed"            value={protectSummary.casesFiled}   color="#e8a320" />
              <StatChip label="Teachers Who Filed"     value={protectSummary.filers}       color="#6d28d9" />
              <StatChip
                label="Chat Reliability"
                value={protectChatStats.successRate == null ? '—' : `${protectChatStats.successRate}%`}
                color={protectChatStats.successRate == null ? undefined
                  : protectChatStats.successRate >= 90 ? '#16a34a'
                  : protectChatStats.successRate >= 70 ? '#e8a320' : '#e05c5c'}
              />
            </div>
            {protectFunnel[0]?.count > 0 ? (
              <FunnelCard title="Adoption Funnel" stepLabels={PROTECT_STEPS} funnel={protectFunnel} />
            ) : (
              <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)', fontStyle: 'italic' }}>
                No teacher has opened kaTuro Protect in this period yet.
              </p>
            )}
          </div>

          {/* Chart 6 & 7 — Subject / Grade Demand */}
          {(bySubject.length > 0 || byGrade.length > 0) && (
            <div className="kt-grid-2" style={{ gap: 20, marginTop: 20 }}>
              {bySubject.length > 0 && (
                <div style={card}>
                  <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Generations by Subject</p>
                  <div ref={subjectChartRef}>
                  <ResponsiveContainer width="100%" height={chartHeight}>
                    <BarChart data={bySubject} layout="vertical" margin={{ left: 8, right: 24, top: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(45,106,79,0.08)" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }} cursor={{ fill: 'rgba(45,106,79,0.05)' }} />
                      <Bar dataKey="count" name="Generations" radius={[0, 4, 4, 0]}>
                        {bySubject.map((_, i) => <Cell key={i} fill={FEATURE_COLORS[i % FEATURE_COLORS.length]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </div>
              )}
              {byGrade.length > 0 && (
                <div style={card}>
                  <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Generations by Grade Level</p>
                  <div ref={gradeChartRef}>
                  <ResponsiveContainer width="100%" height={chartHeight}>
                    <BarChart data={byGrade} layout="vertical" margin={{ left: 8, right: 24, top: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(45,106,79,0.08)" />
                      <XAxis type="number" tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                      <YAxis type="category" dataKey="name" width={90} tick={{ fontSize: 11, fill: '#4a6357' }} tickLine={false} axisLine={false} />
                      <Tooltip contentStyle={{ background: 'var(--kt-card)', border: '1px solid var(--kt-border)', borderRadius: 8, fontSize: 12, fontFamily: 'inherit' }} cursor={{ fill: 'rgba(45,106,79,0.05)' }} />
                      <Bar dataKey="count" name="Generations" radius={[0, 4, 4, 0]}>
                        {byGrade.map((_, i) => <Cell key={i} fill={FEATURE_COLORS[i % FEATURE_COLORS.length]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Top Schools */}
          {topSchools.length > 0 && (
            <div style={{ ...card, marginTop: 20 }}>
              <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Top Schools</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topSchools.map((s, i) => (
                  <div key={s.school} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '8px 12px', background: 'var(--kt-surface)', borderRadius: 8,
                    border: '1px solid var(--kt-border)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', width: 18, flexShrink: 0 }}>#{i + 1}</span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--kt-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.school}</span>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#16a34a', fontFamily: '"DM Mono", monospace', flexShrink: 0 }}>{s.count} teacher{s.count !== 1 ? 's' : ''}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Most Frequent Visitors */}
          {topVisitors.length > 0 && (
            <div style={{ ...card, marginTop: 20 }}>
              <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Most Frequent Visitors</p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {topVisitors.map((u, i) => (
                  <div key={u.uid} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '8px 12px', background: 'var(--kt-surface)', borderRadius: 8,
                    border: '1px solid var(--kt-border)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', width: 18, flexShrink: 0 }}>#{i + 1}</span>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--kt-text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.label}</span>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: '#0284c7', fontFamily: '"DM Mono", monospace', flexShrink: 0 }}>{u.visits} visits</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recent Generation Errors */}
          {genStats.recentErrors.length > 0 && (
            <div style={{ ...card, marginTop: 20 }}>
              <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertCircle size={14} color="#e05c5c" /> Recent Generation Errors
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {genStats.recentErrors.map(e => (
                  <div key={e.id} style={{
                    padding: '8px 12px', background: '#fdf2f2', borderRadius: 8,
                    border: '1px solid rgba(224,92,92,0.25)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{TOOL_LABELS[e.tool] || e.tool}</span>
                      <span style={{ fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                        {e.ts?.toDate ? e.ts.toDate().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                        {typeof e.durationMs === 'number' ? ` · ${formatDuration(e.durationMs)}` : ''}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, color: '#a13327', fontFamily: '"DM Mono", monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {e.error || 'Unknown error'}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Stale-deploy errors — self-healed automatically, shown for
              awareness only, kept visually distinct from real errors above
              so they never read as an actual AI/generation problem. */}
          {genStats.staleDeployErrors.length > 0 && (
            <div style={{ ...card, marginTop: 20 }}>
              <p style={{ margin: '0 0 16px', fontSize: 13, fontWeight: 700, color: 'var(--kt-text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                <AlertCircle size={14} color="var(--kt-text-secondary)" /> Stale Deploy Errors (self-healed, not an AI issue)
              </p>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {genStats.staleDeployErrors.map(e => (
                  <div key={e.id} style={{
                    padding: '8px 12px', background: 'var(--kt-surface)', borderRadius: 8,
                    border: '1px solid var(--kt-border)',
                  }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--kt-text-secondary)' }}>{TOOL_LABELS[e.tool] || e.tool}</span>
                      <span style={{ fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                        {e.ts?.toDate ? e.ts.toDate().toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                        {typeof e.durationMs === 'number' ? ` · ${formatDuration(e.durationMs)}` : ''}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)', fontFamily: '"DM Mono", monospace', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      A tab stayed open across a deploy — self-healed on reload, no action needed.
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Main ──────────────────────────────────────────────────────────────────────
// ── AI Engine & API Keys Management Center ───────────────────────────────────
function ApiKeySection({ adminUid }) {
  const [activeEngineTab, setActiveEngineTab] = useState('nvidia'); // 'gemini' | 'nvidia' | 'universal'

  // Gemini State
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [showGeminiKey, setShowGeminiKey]   = useState(false);
  const [geminiStatus, setGeminiStatus]     = useState(null);
  const [savingGemini, setSavingGemini]     = useState(false);
  const [testingGemini, setTestingGemini]   = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState(null);
  const [geminiTestMsg, setGeminiTestMsg]   = useState('');
  const [geminiErr, setGeminiErr]           = useState('');

  // KaTuroDesk Dedicated Key State
  const [deskKeyInput, setDeskKeyInput]     = useState('');
  const [showDeskKey, setShowDeskKey]       = useState(false);
  const [deskStatus, setDeskStatus]         = useState(null);
  const [savingDesk, setSavingDesk]         = useState(false);
  const [testingDesk, setTestingDesk]       = useState(false);
  const [deskTestResult, setDeskTestResult] = useState(null);
  const [deskTestMsg, setDeskTestMsg]       = useState('');
  const [deskErr, setDeskErr]               = useState('');

  // Vertex AI backup State
  const [vertexStatus, setVertexStatus]       = useState(null);
  const [testingVertex, setTestingVertex]     = useState(false);
  const [savingVertex, setSavingVertex]       = useState(false);
  const [vertexTest, setVertexTest]           = useState(null); // { ok, model, ms, reply, error }
  const [vertexLimitInput, setVertexLimitInput] = useState('');
  const [vertexLimitMsg, setVertexLimitMsg]   = useState('');

  // NVIDIA State
  const [nvidiaKeyInput, setNvidiaKeyInput]   = useState('');
  const [showNvidiaKey, setShowNvidiaKey]     = useState(false);
  const [nvidiaTextModel, setNvidiaTextModel] = useState('nvidia/llama-3.1-nemotron-70b-instruct');
  const [nvidiaImgModel, setNvidiaImgModel]   = useState('stabilityai/stable-diffusion-xl');
  const [nvidiaStatus, setNvidiaStatus]       = useState(null);
  const [savingNvidia, setSavingNvidia]       = useState(false);
  const [testingNvidia, setTestingNvidia]     = useState(false);
  const [nvidiaTestResult, setNvidiaTestResult] = useState(null);
  const [nvidiaTestMsg, setNvidiaTestMsg]     = useState('');
  const [nvidiaErr, setNvidiaErr]             = useState('');
  const [nvidiaModelList, setNvidiaModelList] = useState([]);
  const [modelPin, setModelPin]               = useState('');
  const [modelList, setModelList]             = useState([]);
  const [savingPin, setSavingPin]             = useState(false);
  const [pinMsg, setPinMsg]                   = useState('');

  useEffect(() => {
    getGeminiKeyStatus().then(setGeminiStatus).catch(() => setGeminiStatus({ hasKey: false }));
    getDeskGeminiKeyStatus().then(setDeskStatus).catch(() => setDeskStatus({ hasKey: false }));
    getVertexBackupStatus().then((s) => { setVertexStatus(s); setVertexLimitInput(String(s.dailyLimit)); }).catch(() => setVertexStatus({ enabled: true, error: true }));
    getNvidiaKeyStatus().then(status => {
      setNvidiaStatus(status);
      if (status?.model) setNvidiaTextModel(status.model);
      if (status?.imageModel) setNvidiaImgModel(status.imageModel);
    }).catch(() => setNvidiaStatus({ hasKey: false }));
    // NVIDIA's catalogue needs no key, so always show what actually exists —
    // the baked-in list had three retired models in it.
    listAvailableNvidiaModels().then(setNvidiaModelList).catch(() => setNvidiaModelList([]));
    getGeminiModelPin().then(setModelPin).catch(() => setModelPin(''));
    listAvailableGeminiModels().then(setModelList).catch(() => setModelList([]));
  }, []);

  async function handleSavePin(next) {
    setSavingPin(true); setPinMsg('');
    try {
      await saveGeminiModelPin(next, adminUid);
      setModelPin(next);
      setPinMsg(next ? `Pinned to ${next}.` : 'Back to automatic model selection.');
    } catch (e) {
      setPinMsg(e.message || 'Could not save the model pin.');
    } finally {
      setSavingPin(false);
    }
  }

  // Gemini handlers
  async function handleSaveGemini() {
    setGeminiErr(''); setGeminiTestResult(null);
    setSavingGemini(true);
    try {
      await saveGeminiKey(geminiKeyInput, adminUid);
      setGeminiKeyInput('');
      const fresh = await getGeminiKeyStatus();
      setGeminiStatus(fresh);
    } catch (e) {
      setGeminiErr(e.message);
    } finally {
      setSavingGemini(false);
    }
  }

  async function handleTestGemini() {
    if (!geminiKeyInput.trim()) { setGeminiErr('Enter a Gemini key to test first.'); return; }
    setGeminiErr(''); setGeminiTestResult(null); setGeminiTestMsg('');
    setTestingGemini(true);
    try {
      await testGeminiKey(geminiKeyInput.trim());
      setGeminiTestResult('ok');
      setGeminiTestMsg('Gemini Key is valid and responding correctly.');
    } catch (e) {
      setGeminiTestResult('fail');
      setGeminiTestMsg(e.message);
    } finally {
      setTestingGemini(false);
    }
  }

  // KaTuroDesk Dedicated Key handlers
  async function handleSaveDeskGemini() {
    setDeskErr(''); setDeskTestResult(null);
    setSavingDesk(true);
    try {
      await saveDeskGeminiKey(deskKeyInput, adminUid);
      setDeskKeyInput('');
      const fresh = await getDeskGeminiKeyStatus();
      setDeskStatus(fresh);
    } catch (e) {
      setDeskErr(e.message);
    } finally {
      setSavingDesk(false);
    }
  }

  async function handleTestDeskGemini() {
    if (!deskKeyInput.trim()) { setDeskErr('Enter a KaTuroDesk Gemini key to test first.'); return; }
    setDeskErr(''); setDeskTestResult(null); setDeskTestMsg('');
    setTestingDesk(true);
    try {
      await testGeminiKey(deskKeyInput.trim());
      setDeskTestResult('ok');
      setDeskTestMsg('KaTuroDesk Gemini Key is valid and responding correctly.');
    } catch (e) {
      setDeskTestResult('fail');
      setDeskTestMsg(e.message);
    } finally {
      setTestingDesk(false);
    }
  }

  // Vertex AI backup handlers
  async function handleTestVertex() {
    setTestingVertex(true);
    setVertexTest(null);
    try {
      setVertexTest(await testVertexBackup());
    } catch (e) {
      setVertexTest({ ok: false, error: e.message });
    } finally {
      setTestingVertex(false);
    }
  }

  async function handleToggleVertex() {
    const next = !(vertexStatus?.enabled !== false);
    setSavingVertex(true);
    try {
      await setVertexBackupEnabled(next, adminUid);
      setVertexStatus((s) => ({ ...(s || {}), enabled: next }));
    } catch (e) {
      setVertexTest({ ok: false, error: `Could not save: ${e.message}` });
    } finally {
      setSavingVertex(false);
    }
  }

  async function handleSaveVertexLimit() {
    setVertexLimitMsg('');
    setSavingVertex(true);
    try {
      const n = await setVertexBackupDailyLimit(vertexLimitInput, adminUid);
      setVertexStatus((s) => ({ ...(s || {}), dailyLimit: n }));
      setVertexLimitMsg(n === 0 ? 'Saved: the backup will not be used.' : `Saved: at most ${n} backup answers per day.`);
    } catch (e) {
      setVertexLimitMsg(e.message);
    } finally {
      setSavingVertex(false);
    }
  }

  // NVIDIA handlers
  async function handleSaveNvidia() {
    setNvidiaErr(''); setNvidiaTestResult(null);
    setSavingNvidia(true);
    try {
      await saveNvidiaConfig({
        apiKey:     nvidiaKeyInput || (nvidiaStatus?.hasKey ? undefined : ''),
        model:      nvidiaTextModel,
        imageModel: nvidiaImgModel,
      }, adminUid);
      setNvidiaKeyInput('');
      const fresh = await getNvidiaKeyStatus();
      setNvidiaStatus(fresh);
    } catch (e) {
      setNvidiaErr(e.message);
    } finally {
      setSavingNvidia(false);
    }
  }

  async function handleTestNvidia() {
    const keyToTest = nvidiaKeyInput.trim();
    if (!keyToTest) { setNvidiaErr('Enter a NVIDIA key to test first.'); return; }
    setNvidiaErr(''); setNvidiaTestResult(null); setNvidiaTestMsg('');
    setTestingNvidia(true);
    try {
      await testNvidiaKey(keyToTest, nvidiaTextModel);
      setNvidiaTestResult('ok');
      setNvidiaTestMsg(`NVIDIA NIM connected successfully with ${nvidiaTextModel}!`);
    } catch (e) {
      setNvidiaTestResult('fail');
      setNvidiaTestMsg(e.message);
    } finally {
      setTestingNvidia(false);
    }
  }

  const formatUpdateDate = (dateVal) => {
    if (!dateVal) return null;
    return (dateVal.toDate ? dateVal.toDate() : new Date(dateVal))
      .toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
  };

  return (
    <div style={{ ...card, marginBottom: 20 }}>
      {/* Top Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: '#76b90018', border: '1px solid #76b90040', display: 'grid', placeItems: 'center' }}>
            <Cpu size={18} color="#76b900" />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--kt-text-primary)' }}>AI Engines & API Settings</h2>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--kt-text-secondary)' }}>
              Manage AI models for Core Curriculum and PowerPoint Presentation Generation
            </p>
          </div>
        </div>

        {/* Engine switcher tabs */}
        <div style={{ display: 'flex', background: 'var(--kt-surface)', padding: 3, borderRadius: 10, gap: 4 }}>
          <button
            type="button"
            onClick={() => setActiveEngineTab('nvidia')}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', borderRadius: 8,
              border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: activeEngineTab === 'nvidia' ? '#76b900' : 'transparent',
              color: activeEngineTab === 'nvidia' ? '#000' : 'var(--kt-text-secondary)',
              transition: 'all 0.15s ease',
            }}
          >
            <Sparkles size={13} /> NVIDIA NIM Engine (PPT & Visuals)
            {nvidiaStatus?.hasKey && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#000' }} />}
          </button>
          <button
            type="button"
            onClick={() => setActiveEngineTab('gemini')}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', borderRadius: 8,
              border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: activeEngineTab === 'gemini' ? '#6d28d9' : 'transparent',
              color: activeEngineTab === 'gemini' ? '#fff' : 'var(--kt-text-secondary)',
              transition: 'all 0.15s ease',
            }}
          >
            <Key size={13} /> Gemini API (Core Generator)
            {geminiStatus?.hasKey && <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#22c55e' }} />}
          </button>
          <button
            type="button"
            onClick={() => setActiveEngineTab('universal')}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, padding: '6px 14px', borderRadius: 8,
              border: 'none', cursor: 'pointer', fontSize: 12, fontWeight: 700,
              background: activeEngineTab === 'universal' ? '#2d6a4f' : 'transparent',
              color: activeEngineTab === 'universal' ? '#fff' : 'var(--kt-text-secondary)',
              transition: 'all 0.15s ease',
            }}
          >
            <Key size={13} /> Universal AI key (any service)
          </button>
        </div>
      </div>

      {/* ── Tab 1: NVIDIA Engine (PPT Presentation & Image Generation) ── */}
      {activeEngineTab === 'nvidia' && (
        <div style={{ background: 'var(--kt-surface)', borderRadius: 12, padding: 18, border: '1px solid rgba(118,185,0,0.25)' }}>
          {/* Card Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#76b90022', color: '#76b900', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  NVIDIA NIM API
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kt-text-primary)' }}>
                  PowerPoint Lesson Presentation & AI Visual Engine
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                Enhances lesson presentation outlines, writes student-centered slide content, and generates educational diagrams/photos.
              </p>
            </div>

            {/* Status indicator */}
            <div>
              {nvidiaStatus === null ? (
                <Loader2 size={14} color="#76b900" style={{ animation: 'spin 1s linear infinite' }} />
              ) : nvidiaStatus.hasKey ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#76b90018', padding: '4px 10px', borderRadius: 20, border: '1px solid #76b90040' }}>
                  <CheckCircle2 size={13} color="#76b900" />
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#76b900' }}>NVIDIA Active</span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(224,92,92,0.1)', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(224,92,92,0.3)' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#e05c5c' }}>No Key Set</span>
                </div>
              )}
            </div>
          </div>

          {/* Active Key Preview */}
          {nvidiaStatus?.hasKey && (
            <div style={{ background: 'var(--kt-card)', borderRadius: 8, padding: '8px 12px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--kt-border)' }}>
              <Sparkles size={13} color="#76b900" />
              <span style={{ fontFamily: '"DM Mono", monospace', fontSize: 12, color: 'var(--kt-text-primary)', flex: 1 }}>{nvidiaStatus.preview}</span>
              {nvidiaStatus.updatedAt && (
                <span style={{ fontSize: 10, color: 'var(--kt-text-secondary)' }}>Updated {formatUpdateDate(nvidiaStatus.updatedAt)}</span>
              )}
            </div>
          )}

          {/* Configuration Form */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginBottom: 14 }}>
            {/* API Key Input */}
            <div style={{ gridColumn: '1 / -1' }}>
              <label style={labelStyle}>{nvidiaStatus?.hasKey ? 'Update NVIDIA API Key' : 'NVIDIA API Key'}</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showNvidiaKey ? 'text' : 'password'}
                  value={nvidiaKeyInput}
                  onChange={e => { setNvidiaKeyInput(e.target.value); setNvidiaErr(''); setNvidiaTestResult(null); }}
                  placeholder="nvapi-••••••••••••••••••••••••••••••••"
                  style={{ ...inputStyle, paddingRight: 40, fontFamily: '"DM Mono", monospace', fontSize: 13 }}
                />
                <button
                  type="button"
                  onClick={() => setShowNvidiaKey(v => !v)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 0 }}
                >
                  {showNvidiaKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            {/* Text / Slide Model */}
            <div>
              <label style={labelStyle}>PPT Content Model (Text & Outlines)</label>
              <select
                value={nvidiaTextModel}
                onChange={e => setNvidiaTextModel(e.target.value)}
                style={{ ...inputStyle, cursor: 'pointer' }}
              >
                {nvidiaModelList.length > 0
                  ? nvidiaModelList.map(id => <option key={id} value={id}>{id}</option>)
                  : POPULAR_TEXT_MODELS.map(m => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
              </select>
            </div>

            {/* Image / Diagram Model */}
            <div>
              <label style={labelStyle}>Slide Visual Model (AI Diagrams & Photos)</label>
              <select
                value={nvidiaImgModel}
                onChange={e => setNvidiaImgModel(e.target.value)}
                style={{ ...inputStyle, cursor: 'pointer' }}
              >
                {POPULAR_IMAGE_MODELS.map(m => (
                  <option key={m.id} value={m.id}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Action buttons */}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button
              type="button"
              onClick={handleTestNvidia}
              disabled={testingNvidia || !nvidiaKeyInput.trim()}
              title="Test connection to NVIDIA NIM"
              style={{ ...btnSecondary, opacity: (testingNvidia || !nvidiaKeyInput.trim()) ? 0.6 : 1 }}
            >
              {testingNvidia ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <FlaskConical size={13} />}
              Test Connection
            </button>
            <button
              type="button"
              onClick={handleSaveNvidia}
              disabled={savingNvidia || (!nvidiaKeyInput.trim() && !nvidiaStatus?.hasKey)}
              style={{ ...btnPrimary, background: '#76b900', color: '#000', opacity: (savingNvidia || (!nvidiaKeyInput.trim() && !nvidiaStatus?.hasKey)) ? 0.6 : 1 }}
            >
              {savingNvidia ? (
                <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
              ) : (
                <><Sparkles size={13} /> Save NVIDIA Settings</>
              )}
            </button>
          </div>

          {/* Test feedback */}
          {nvidiaTestResult && (
            <div style={{
              marginTop: 12, display: 'flex', gap: 8, alignItems: 'flex-start',
              background: nvidiaTestResult === 'ok' ? '#76b90018' : 'rgba(224,92,92,0.08)',
              border: `1px solid ${nvidiaTestResult === 'ok' ? '#76b90050' : 'rgba(224,92,92,0.3)'}`,
              borderRadius: 8, padding: '8px 12px',
            }}>
              {nvidiaTestResult === 'ok'
                ? <CheckCircle2 size={14} color="#76b900" style={{ flexShrink: 0, marginTop: 1 }} />
                : <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
              }
              <p style={{ margin: 0, fontSize: 12, color: nvidiaTestResult === 'ok' ? '#76b900' : '#c0392b' }}>{nvidiaTestMsg}</p>
            </div>
          )}

          {/* Error message */}
          {nvidiaErr && (
            <div style={{ marginTop: 12, display: 'flex', gap: 8, background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '8px 12px' }}>
              <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
              <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{nvidiaErr}</p>
            </div>
          )}

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--kt-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--kt-text-secondary)' }}>
              All PowerPoint lesson presentation requests automatically route to this NVIDIA NIM key.
            </p>
            <a
              href="https://build.nvidia.com"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 11, fontWeight: 700, color: '#76b900', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              Get Free NVIDIA NIM Key <ExternalLink size={11} />
            </a>
          </div>
        </div>
      )}

      {/* ── Tab 2: Gemini Engine (Core Lesson & Curriculum Generator) ── */}
      {activeEngineTab === 'gemini' && (
        <div style={{ background: 'var(--kt-surface)', borderRadius: 12, padding: 18, border: '1px solid rgba(109,40,217,0.25)' }}>
          {/* Model pin — Google retires models without notice, and a listed
              model is not necessarily one that can serve real work, so the
              server auto-resolves by default and this is the manual override. */}
          <div style={{ background: '#faf5ff', border: '1px solid rgba(109,40,217,0.2)', borderRadius: 10, padding: 14, marginBottom: 16 }}>
            <p style={{ margin: '0 0 4px', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.05em', color: '#6d28d9' }}>
              Generation model
            </p>
            <p style={{ margin: '0 0 10px', fontSize: 12, color: 'var(--kt-text-secondary)', lineHeight: 1.55 }}>
              Automatic picks the newest working model and sidelines any that start failing.
              Pin one only to override that — a listed model is not always able to serve real
              generations.
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select
                value={modelPin}
                onChange={e => handleSavePin(e.target.value)}
                disabled={savingPin}
                style={{
                  flex: '1 1 240px', minWidth: 200,
                  border: '1px solid rgba(45,106,79,0.2)', borderRadius: 8,
                  background: '#fff', padding: '9px 11px', fontSize: 14, fontFamily: 'inherit',
                  cursor: savingPin ? 'wait' : 'pointer',
                }}
              >
                <option value="">Automatic (recommended)</option>
                {modelList.map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              {modelPin && (
                <button
                  type="button"
                  onClick={() => handleSavePin('')}
                  disabled={savingPin}
                  style={{
                    background: '#ede9fe', color: '#6d28d9', border: 'none', borderRadius: 8,
                    padding: '9px 14px', fontSize: 12, fontWeight: 700, fontFamily: 'inherit',
                    cursor: savingPin ? 'wait' : 'pointer',
                  }}
                >
                  Reset to automatic
                </button>
              )}
            </div>
            <p style={{ margin: '8px 0 0', fontSize: 12, color: modelPin ? '#6d28d9' : 'var(--kt-text-secondary)' }}>
              {pinMsg || (modelPin ? `Pinned to ${modelPin}.` : 'Currently automatic.')}
            </p>
          </div>
          {/* Card Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#ede9fe', color: '#6d28d9', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Google Gemini API
                </span>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kt-text-primary)' }}>
                  Core Curriculum & Generator Engine
                </span>
              </div>
              <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                Powers DLL, COT, Lesson Plans, Action Research, Test Builder, and OMR Answer Sheet Scanning.
              </p>
            </div>

            {/* Status indicator */}
            <div>
              {geminiStatus === null ? (
                <Loader2 size={14} color="#6d28d9" style={{ animation: 'spin 1s linear infinite' }} />
              ) : geminiStatus.hasKey ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#ede9fe', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(109,40,217,0.3)' }}>
                  <CheckCircle2 size={13} color="#6d28d9" />
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#6d28d9' }}>Gemini Active</span>
                </div>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'rgba(224,92,92,0.1)', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(224,92,92,0.3)' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#e05c5c' }}>No Key Set</span>
                </div>
              )}
            </div>
          </div>

          {/* Current key preview */}
          {geminiStatus?.hasKey && (
            <div style={{ background: 'var(--kt-card)', borderRadius: 8, padding: '8px 12px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--kt-border)' }}>
              <Key size={12} color="#6d28d9" />
              <span style={{ fontFamily: '"DM Mono", monospace', fontSize: 12, color: 'var(--kt-text-primary)', flex: 1 }}>{geminiStatus.preview}</span>
              {geminiStatus.updatedAt && (
                <span style={{ fontSize: 10, color: 'var(--kt-text-secondary)' }}>Updated {formatUpdateDate(geminiStatus.updatedAt)}</span>
              )}
            </div>
          )}

          {/* Input row */}
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>{geminiStatus?.hasKey ? 'Replace Gemini API Key (KaTuro AI Web)' : 'Set Gemini API Key (KaTuro AI Web)'}</label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showGeminiKey ? 'text' : 'password'}
                  value={geminiKeyInput}
                  onChange={e => { setGeminiKeyInput(e.target.value); setGeminiErr(''); setGeminiTestResult(null); }}
                  placeholder="AIzaSy… or AQ.… (Paste Gemini API Key for KaTuro AI Web)"
                  style={{ ...inputStyle, paddingRight: 38, fontFamily: '"DM Mono", monospace', fontSize: 13 }}
                />
                <button
                  type="button"
                  onClick={() => setShowGeminiKey(v => !v)}
                  style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 0 }}
                >
                  {showGeminiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>
            <button
              onClick={handleTestGemini}
              disabled={testingGemini || !geminiKeyInput.trim()}
              title="Test the key before saving"
              style={{ ...btnSecondary, whiteSpace: 'nowrap', opacity: (testingGemini || !geminiKeyInput.trim()) ? 0.6 : 1 }}
            >
              {testingGemini ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <FlaskConical size={13} />}
              Test
            </button>
            <button
              onClick={handleSaveGemini}
              disabled={savingGemini || !geminiKeyInput.trim()}
              style={{ ...btnPrimary, background: '#6d28d9', whiteSpace: 'nowrap', opacity: (savingGemini || !geminiKeyInput.trim()) ? 0.6 : 1 }}
            >
              {savingGemini ? (
                <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
              ) : (
                <><Key size={13} /> Save Key</>
              )}
            </button>
          </div>

          {/* Test result */}
          {geminiTestResult && (
            <div style={{
              marginTop: 12, display: 'flex', gap: 7, alignItems: 'flex-start',
              background: geminiTestResult === 'ok' ? '#ede9fe' : 'rgba(224,92,92,0.08)',
              border: `1px solid ${geminiTestResult === 'ok' ? 'rgba(109,40,217,0.3)' : 'rgba(224,92,92,0.3)'}`,
              borderRadius: 8, padding: '8px 12px',
            }}>
              {geminiTestResult === 'ok'
                ? <CheckCircle2 size={14} color="#6d28d9" style={{ flexShrink: 0, marginTop: 1 }} />
                : <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
              }
              <p style={{ margin: 0, fontSize: 12, color: geminiTestResult === 'ok' ? '#4c1d95' : '#c0392b' }}>{geminiTestMsg}</p>
            </div>
          )}

          {/* Error */}
          {geminiErr && (
            <div style={{ marginTop: 12, display: 'flex', gap: 7, background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '8px 12px' }}>
              <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
              <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{geminiErr}</p>
            </div>
          )}

          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--kt-border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--kt-text-secondary)' }}>
              Key is write-only and stored securely in Firestore.
            </p>
            <a
              href="https://console.cloud.google.com/apis/credentials"
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: 11, fontWeight: 700, color: '#6d28d9', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: 4 }}
            >
              Google Cloud Console <ExternalLink size={11} />
            </a>
          </div>

          {/* ── KaTuroDesk Dedicated Gemini Key Card ── */}
          <div style={{ marginTop: 20, paddingTop: 18, borderTop: '2px dashed rgba(109,40,217,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#dcfce7', color: '#15803d', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    KaTuroDesk Desktop Engine
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kt-text-primary)' }}>
                    Dedicated Co-Teacher Desktop Studio Key
                  </span>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                  Gemini API key used only by KaTuroDesk, so desktop usage shows separately in AI Studio. Rate limits and prepaid credit belong to the Google Cloud project: if this key is in the same project as the web key, both share one limit and one balance.
                </p>
              </div>

              {/* Status indicator */}
              <div>
                {deskStatus === null ? (
                  <Loader2 size={14} color="#15803d" style={{ animation: 'spin 1s linear infinite' }} />
                ) : deskStatus.hasKey ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#dcfce7', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(21,128,61,0.3)' }}>
                    <CheckCircle2 size={13} color="#15803d" />
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#15803d' }}>Dedicated Key Active</span>
                  </div>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#fef3c7', padding: '4px 10px', borderRadius: 20, border: '1px solid rgba(217,119,6,0.3)' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#b45309' }}>Using Shared Web Key</span>
                  </div>
                )}
              </div>
            </div>

            {/* Current desk key preview */}
            {deskStatus?.hasKey && (
              <div style={{ background: 'var(--kt-card)', borderRadius: 8, padding: '8px 12px', marginBottom: 14, display: 'flex', alignItems: 'center', gap: 8, border: '1px solid var(--kt-border)' }}>
                <Key size={12} color="#15803d" />
                <span style={{ fontFamily: '"DM Mono", monospace', fontSize: 12, color: 'var(--kt-text-primary)', flex: 1 }}>{deskStatus.preview}</span>
                {deskStatus.updatedAt && (
                  <span style={{ fontSize: 10, color: 'var(--kt-text-secondary)' }}>Updated {formatUpdateDate(deskStatus.updatedAt)}</span>
                )}
              </div>
            )}

            {/* Input row */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
              <div style={{ flex: 1 }}>
                <label style={labelStyle}>{deskStatus?.hasKey ? 'Replace Dedicated Key (KaTuroDesk Desktop App)' : 'Assign Dedicated Key (KaTuroDesk Desktop App)'}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={showDeskKey ? 'text' : 'password'}
                    value={deskKeyInput}
                    onChange={e => { setDeskKeyInput(e.target.value); setDeskErr(''); setDeskTestResult(null); }}
                    placeholder="AIzaSy… or AQ.… (Paste Dedicated Gemini API Key for KaTuroDesk)"
                    style={{ ...inputStyle, paddingRight: 38, fontFamily: '"DM Mono", monospace', fontSize: 13 }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeskKey(v => !v)}
                    style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 0 }}
                  >
                    {showDeskKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
              </div>
              <button
                type="button"
                onClick={handleTestDeskGemini}
                disabled={testingDesk || !deskKeyInput.trim()}
                title="Test the key before saving"
                style={{ ...btnSecondary, whiteSpace: 'nowrap', opacity: (testingDesk || !deskKeyInput.trim()) ? 0.6 : 1 }}
              >
                {testingDesk ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <FlaskConical size={13} />}
                Test
              </button>
              <button
                type="button"
                onClick={handleSaveDeskGemini}
                disabled={savingDesk || !deskKeyInput.trim()}
                style={{ ...btnPrimary, background: '#15803d', whiteSpace: 'nowrap', opacity: (savingDesk || !deskKeyInput.trim()) ? 0.6 : 1 }}
              >
                {savingDesk ? (
                  <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Saving…</>
                ) : (
                  <><Key size={13} /> Save Desk Key</>
                )}
              </button>
            </div>

            {/* Test result */}
            {deskTestResult && (
              <div style={{
                marginTop: 12, display: 'flex', gap: 7, alignItems: 'flex-start',
                background: deskTestResult === 'ok' ? '#dcfce7' : 'rgba(224,92,92,0.08)',
                border: `1px solid ${deskTestResult === 'ok' ? 'rgba(21,128,61,0.3)' : 'rgba(224,92,92,0.3)'}`,
                borderRadius: 8, padding: '8px 12px',
              }}>
                {deskTestResult === 'ok'
                  ? <CheckCircle2 size={14} color="#15803d" style={{ flexShrink: 0, marginTop: 1 }} />
                  : <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
                }
                <p style={{ margin: 0, fontSize: 12, color: deskTestResult === 'ok' ? '#14532d' : '#c0392b' }}>{deskTestMsg}</p>
              </div>
            )}

            {/* Error */}
            {deskErr && (
              <div style={{ marginTop: 12, display: 'flex', gap: 7, background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '8px 12px' }}>
                <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
                <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{deskErr}</p>
              </div>
            )}
          </div>

          {/* ── Backup engine: Gemini on Vertex AI (Agent Platform) ── */}
          <div style={{ marginTop: 20, paddingTop: 18, borderTop: '2px dashed rgba(37,99,235,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 11, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: '#dbeafe', color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                    Backup engine
                  </span>
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--kt-text-primary)' }}>
                    Gemini on Vertex AI (Agent Platform)
                  </span>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: 11, color: 'var(--kt-text-secondary)' }}>
                  When the Gemini key above is busy or out of credit, the same request is answered through Vertex AI, which has its own capacity. No key needed: the server uses its own Google identity. Used only when the main route fails. Billed to the Firebase project's billing account (not the prepaid Gemini credit), so it has a daily limit.
                </p>
              </div>
              <div>
                {vertexStatus === null ? (
                  <Loader2 size={14} color="#1d4ed8" style={{ animation: 'spin 1s linear infinite' }} />
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: vertexStatus.enabled ? '#dbeafe' : '#f3f4f6', padding: '4px 10px', borderRadius: 20, border: `1px solid ${vertexStatus.enabled ? 'rgba(29,78,216,0.3)' : 'rgba(107,114,128,0.3)'}` }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: vertexStatus.enabled ? '#1d4ed8' : '#4b5563' }}>{vertexStatus.enabled ? 'Backup on' : 'Backup off'}</span>
                  </div>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
              <div>
                <label style={labelStyle}>Most backup answers per day (0 = never)</label>
                <input
                  type="number"
                  min="0"
                  value={vertexLimitInput}
                  onChange={(e) => { setVertexLimitInput(e.target.value); setVertexLimitMsg(''); }}
                  style={{ ...inputStyle, width: 140 }}
                />
              </div>
              <button
                type="button"
                onClick={handleSaveVertexLimit}
                disabled={savingVertex || vertexStatus === null || String(vertexStatus?.dailyLimit) === vertexLimitInput.trim()}
                style={{ ...btnSecondary, whiteSpace: 'nowrap', opacity: (savingVertex || vertexStatus === null || String(vertexStatus?.dailyLimit) === vertexLimitInput.trim()) ? 0.6 : 1 }}
              >
                Save limit
              </button>
              {vertexStatus && !vertexStatus.error && (
                <span style={{ fontSize: 11, color: 'var(--kt-text-secondary)', paddingBottom: 8 }}>
                  Used today: {vertexStatus.usedToday} of {vertexStatus.dailyLimit}
                </span>
              )}
            </div>
            {vertexLimitMsg && <p style={{ margin: '0 0 10px', fontSize: 11, color: 'var(--kt-text-secondary)' }}>{vertexLimitMsg}</p>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={handleTestVertex}
                disabled={testingVertex}
                title="Send one tiny real request through Vertex AI"
                style={{ ...btnSecondary, whiteSpace: 'nowrap', opacity: testingVertex ? 0.6 : 1 }}
              >
                {testingVertex ? <Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> : <FlaskConical size={13} />}
                Test backup
              </button>
              <button
                type="button"
                onClick={handleToggleVertex}
                disabled={savingVertex || vertexStatus === null}
                style={{ ...btnSecondary, whiteSpace: 'nowrap', opacity: (savingVertex || vertexStatus === null) ? 0.6 : 1 }}
              >
                {vertexStatus?.enabled === false ? <ToggleLeft size={13} /> : <ToggleRight size={13} />}
                {vertexStatus?.enabled === false ? 'Turn backup on' : 'Turn backup off'}
              </button>
            </div>
            {vertexTest && (
              <div style={{
                marginTop: 12, display: 'flex', gap: 7, alignItems: 'flex-start',
                background: vertexTest.ok ? '#dcfce7' : 'rgba(224,92,92,0.08)',
                border: `1px solid ${vertexTest.ok ? 'rgba(21,128,61,0.3)' : 'rgba(224,92,92,0.3)'}`,
                borderRadius: 8, padding: '8px 12px',
              }}>
                {vertexTest.ok
                  ? <CheckCircle2 size={14} color="#15803d" style={{ flexShrink: 0, marginTop: 1 }} />
                  : <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />}
                <p style={{ margin: 0, fontSize: 12, color: vertexTest.ok ? '#14532d' : '#c0392b' }}>
                  {vertexTest.ok
                    ? `Backup works: ${vertexTest.model} answered "${vertexTest.reply}" in ${(vertexTest.ms / 1000).toFixed(1)} s.`
                    : `Backup test failed: ${vertexTest.error}`}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── Tab 3: Universal AI key (any service; Gemini chain stays as backup) ── */}
      {activeEngineTab === 'universal' && <UniversalAiKeyCard adminUid={adminUid} />}

      {/* Email codes (every engine tab) */}
      <EmailCodeAdminCard adminUid={adminUid} />
    </div>
  );
}

// ── Free Mode control section ─────────────────────────────────────────────────
function FreeModeSection() {
  const [freeMode, setFreeMode] = useState(false);
  const [note,     setNote]     = useState('');
  const [saving,   setSaving]   = useState(false);
  const [err,      setErr]      = useState('');
  const [ok,       setOk]       = useState('');

  useEffect(() => subscribeFreeModeStatus(setFreeMode), []);

  async function handleToggle() {
    setSaving(true); setErr(''); setOk('');
    try {
      const next = !freeMode;
      await adminSetFreeMode(next, note.trim() || undefined);
      setOk(next ? 'Free for everyone is ON — every teacher now gets Subscription-level daily limits.' : "Free for everyone is OFF — each teacher is back on their own plan.");
      setNote('');
    } catch (e) {
      setErr(e.message || 'Failed to update the promo switch.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
        <div style={{ width: 34, height: 34, borderRadius: 9, background: freeMode ? '#d8f3dc' : '#fef3c7', display: 'grid', placeItems: 'center' }}>
          <Gift size={16} color={freeMode ? '#2d6a4f' : '#d97706'} />
        </div>
        <div>
          <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Free for Everyone (promo)</h3>
          <p style={{ margin: 0, fontSize: 11, color: 'var(--kt-text-secondary)' }}>
            When ON, every teacher gets Subscription-level daily limits, whatever their own plan. Use for launch periods and promos.
          </p>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: freeMode ? '#2d6a4f' : '#9bb8a5' }}>
            {freeMode ? 'ON' : 'OFF'}
          </span>
          <button
            onClick={handleToggle}
            disabled={saving}
            style={{ background: 'none', border: 'none', cursor: saving ? 'not-allowed' : 'pointer', padding: 0, opacity: saving ? 0.6 : 1 }}
            title={freeMode ? 'Turn off free for everyone' : 'Turn on free for everyone'}
          >
            {freeMode
              ? <ToggleRight size={38} color="#2d6a4f" />
              : <ToggleLeft  size={38} color="#9bb8a5" />
            }
          </button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
        <div style={{ flex: 1 }}>
          <label style={labelStyle}>Note (optional — shown in logs)</label>
          <input
            style={inputStyle}
            value={note}
            onChange={e => setNote(e.target.value)}
            placeholder={freeMode ? 'Reason for turning off…' : 'e.g. Launch week — everyone gets full limits'}
          />
        </div>
      </div>

      {ok && (
        <div style={{ marginTop: 10, display: 'flex', gap: 7, background: '#d8f3dc', border: '1px solid rgba(45,106,79,0.2)', borderRadius: 8, padding: '8px 12px' }}>
          <CheckCircle2 size={14} color="#2d6a4f" style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12, color: '#163828' }}>{ok}</p>
        </div>
      )}
      {err && (
        <div style={{ marginTop: 10, display: 'flex', gap: 7, background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '8px 12px' }}>
          <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
          <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{err}</p>
        </div>
      )}
    </div>
  );
}

// ── AI Error reports section ──────────────────────────────────────────────────
// Repeats are grouped (services/errorReports.js) so one problem is one row with a
// count, and "Resolve all" closes every open copy of it at once.
const REPORTS_LIMIT = 200;

function AIErrorSection() {
  const [reports,  setReports]  = useState([]);
  const [loading,  setLoading]  = useState(false);
  const [open,     setOpen]     = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  const [busyKey,  setBusyKey]  = useState(null);
  const [error,    setError]    = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      const snap = await getDocs(
        query(collection(db, 'aiErrorReports'), orderBy('createdAt', 'desc'), limit(REPORTS_LIMIT))
      );
      setReports(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {
      setError(`Could not load reports: ${e.message}`);
    } finally { setLoading(false); }
  }

  // Only marks reports resolved after Firestore confirms the write.
  async function resolveIds(key, ids) {
    if (!ids.length) return;
    setBusyKey(key);
    setError('');
    try {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach(id => batch.update(doc(db, 'aiErrorReports', id), { resolved: true }));
        await batch.commit();
      }
      const done = new Set(ids);
      setReports(prev => prev.map(r => (done.has(r.id) ? { ...r, resolved: true } : r)));
    } catch (e) {
      setError(`Could not resolve: ${e.message}`);
    } finally {
      setBusyKey(null);
    }
  }

  function ts(ms) {
    if (!ms) return '';
    return new Date(ms).toLocaleString('en-PH', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  const groups = groupReports(reports);
  const visible = showResolved ? groups : groups.filter(g => g.openCount > 0);
  const unresolved = reports.filter(r => !r.resolved).length;
  const allOpenIds = groups.flatMap(g => g.openIds);

  return (
    <div style={{ ...card, marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: open ? 14 : 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: unresolved > 0 ? 'rgba(224,92,92,0.1)' : '#f5faf7', display: 'grid', placeItems: 'center' }}>
            <Bug size={16} color={unresolved > 0 ? '#e05c5c' : '#9bb8a5'} />
          </div>
          <div>
            <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--kt-text-primary)' }}>
              AI Error Reports
              {unresolved > 0 && (
                <span style={{ marginLeft: 8, fontSize: 11, background: '#fef0f0', color: '#e05c5c', border: '1px solid rgba(224,92,92,0.2)', borderRadius: 20, padding: '1px 8px' }}>
                  {unresolved}{reports.length >= REPORTS_LIMIT ? '+' : ''} open · {groups.filter(g => g.openCount > 0).length} problem{groups.filter(g => g.openCount > 0).length === 1 ? '' : 's'}
                </span>
              )}
            </h3>
            <p style={{ margin: 0, fontSize: 11, color: 'var(--kt-text-secondary)' }}>App crashes and AI failures, grouped so repeats show once.</p>
          </div>
        </div>
        <button
          onClick={() => { setOpen(v => !v); if (!open) load(); }}
          style={{ ...btnSecondary, fontSize: 12 }}
        >
          {open ? 'Hide' : 'View Reports'}
        </button>
      </div>

      {open && (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 11, color: 'var(--kt-text-secondary)', display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
              <input type="checkbox" checked={showResolved} onChange={e => setShowResolved(e.target.checked)} />
              Show resolved
            </label>
            {allOpenIds.length > 0 && (
              <button
                onClick={() => { if (window.confirm(`Mark all ${allOpenIds.length} open reports as resolved?`)) resolveIds('__all__', allOpenIds); }}
                disabled={busyKey !== null}
                style={{ ...btnSecondary, fontSize: 10, padding: '4px 10px' }}
              >
                <CheckCircle2 size={11} /> Resolve all open
              </button>
            )}
          </div>
          {error && <p style={{ margin: '0 0 8px', fontSize: 11, color: '#c0392b' }}>{error}</p>}
          {loading
            ? <div style={{ textAlign: 'center', padding: 20 }}><Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} /></div>
            : visible.length === 0
              ? <p style={{ margin: 0, fontSize: 12, color: '#9bb8a5', textAlign: 'center', padding: 16 }}>{reports.length ? 'No open reports.' : 'No error reports yet.'}</p>
              : visible.map(g => {
                const r = g.sample;
                const isOpen = g.openCount > 0;
                return (
                  <div key={g.key} style={{
                    display: 'flex', gap: 10, alignItems: 'flex-start',
                    padding: '10px 12px', borderRadius: 8, marginBottom: 6,
                    background: isOpen ? 'rgba(224,92,92,0.05)' : 'var(--kt-surface)',
                    border: `1px solid ${isOpen ? 'rgba(224,92,92,0.15)' : 'var(--kt-border)'}`,
                    opacity: isOpen ? 1 : 0.65,
                  }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 6, marginBottom: 3, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span style={{ fontSize: 10, fontWeight: 700, background: '#e8f7ee', color: '#2d6a4f', borderRadius: 4, padding: '1px 6px' }}>{g.feature}</span>
                        {g.count > 1 && (
                          <span style={{ fontSize: 10, fontWeight: 700, background: '#fef0f0', color: '#c0392b', borderRadius: 4, padding: '1px 6px' }}>
                            {g.count}x{g.openCount !== g.count ? ` (${g.openCount} open)` : ''}
                          </span>
                        )}
                        <span style={{ fontSize: 10, color: '#9bb8a5' }}>
                          {g.count > 1 ? `${ts(g.firstAt)} – ${ts(g.lastAt)}` : ts(g.lastAt)}
                        </span>
                        {!isOpen && <span style={{ fontSize: 10, color: '#9bb8a5' }}>Resolved</span>}
                      </div>
                      <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-primary)', wordBreak: 'break-word' }}>{r.errorMessage || '(no message)'}</p>
                      {r.inputContext && Object.keys(r.inputContext).length > 0 && (
                        <p style={{ margin: '3px 0 0', fontSize: 10, color: '#9bb8a5', fontFamily: 'monospace', wordBreak: 'break-all' }}>
                          {JSON.stringify(r.inputContext).slice(0, 160)}
                        </p>
                      )}
                    </div>
                    {isOpen && (
                      <button
                        onClick={() => resolveIds(g.key, g.openIds)}
                        disabled={busyKey !== null}
                        style={{ ...btnSecondary, fontSize: 10, padding: '4px 10px', flexShrink: 0 }}
                      >
                        {busyKey === g.key ? <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle2 size={11} />}
                        {g.openCount > 1 ? ` Resolve all ${g.openCount}` : ' Resolve'}
                      </button>
                    )}
                  </div>
                );
              })}
        </>
      )}
    </div>
  );
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { dark, toggle } = useTheme();

  // Ticks once a minute so relative timestamps stay current while the panel is
  // open; previously they were frozen at whenever the last render happened.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  const [activeTab,      setActiveTab]       = useState('users');
  const [teachers,       setTeachers]       = useState([]);
  const [loadingList,    setLoadingList]     = useState(true);
  const [listErr,        setListErr]         = useState('');
  const [addUserOpen,    setAddUserOpen]     = useState(false);
  const [planTarget,     setPlanTarget]      = useState(null);
  const [togglingUid,    setTogglingUid]     = useState(null);
  const [pwTarget,       setPwTarget]        = useState(null);
  const [detailUser,     setDetailUser]      = useState(null);
  const [deleteTarget,   setDeleteTarget]    = useState(null);
  const [deleting,       setDeleting]        = useState(false);
  const [deleteError,    setDeleteError]     = useState('');
  const [approving,      setApproving]       = useState(false);
  const [approveMsg,     setApproveMsg]      = useState('');
  const [unreadFeedback, setUnreadFeedback]  = useState(0);
  const [userSearch,     setUserSearch]      = useState('');

  useEffect(() => {
    const unsub = onSnapshot(
      query(collection(db, 'feedback_inbox'), where('read', '==', false)),
      (snap) => setUnreadFeedback(snap.docs.filter(d => !d.data().archived).length),
      () => {},
    );
    return unsub;
  }, []);

  // Notifications
  const [notifications,  setNotifications]  = useState([]);
  const [showNotifs,     setShowNotifs]      = useState(false);
  const unreadCount = notifications.filter(n => !n.read).length;
  const prevNotifsLen = useRef(null);

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') {
      Notification.requestPermission();
    }
    return subscribeAdminNotifications(setNotifications);
  }, []);

  useEffect(() => {
    if (prevNotifsLen.current === null) {
      prevNotifsLen.current = notifications.length;
      return;
    }
    if (notifications.length > prevNotifsLen.current) {
      const latest = notifications[0];
      if (latest && !latest.read && 'Notification' in window && Notification.permission === 'granted') {
        const name = latest.givenName && latest.surname
          ? `${latest.givenName} ${latest.surname}`
          : latest.displayName || latest.email;
        new Notification('New kaTuro Registration!', {
          body: `${name} from ${latest.school || latest.email} just registered.`,
        });
      }
    }
    prevNotifsLen.current = notifications.length;
  }, [notifications]);

  async function handleMarkAllRead() {
    try {
      await markAllNotificationsRead();
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (ex) {
      console.warn('Could not mark notifications read:', ex);
    }
  }

  const fetchTeachers = useCallback(async () => {
    setLoadingList(true); setListErr('');
    try {
      const all = await getAllTeachers();
      all.sort((a, b) => (a.email || '').localeCompare(b.email || ''));
      setTeachers(all);
    } catch (ex) {
      setListErr(ex.message || 'Could not load users. Check Firestore rules.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  // The user list is LIVE: added, deleted (e.g. Inactivity Cleanup) or changed accounts
  // show at once, so Total / Active / Subscribed always match the database.
  useEffect(() => {
    const unsub = onSnapshot(
      collection(db, 'teachers'),
      (snap) => {
        const all = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        all.sort((a, b) => (a.email || '').localeCompare(b.email || ''));
        setTeachers(all);
        setListErr('');
        setLoadingList(false);
      },
      (ex) => {
        setListErr(ex.message || 'Could not load users. Check Firestore rules.');
        setLoadingList(false);
      },
    );
    return unsub;
  }, []);

  // Activity color-coding — Green: used kaTuro in the last 7 days. Orange:
  // used it 8-30 days ago. Red: no activity in 30+ days, or never logged in.
  // This is a separate signal from the Status column (which reflects account
  // enablement, not usage) — computed from usageEvents (login + every
  // feature use) rather than a stored field, so it never goes stale.
  const [activityStatus, setActivityStatus] = useState({}); // uid -> 'green' | 'orange'
  useEffect(() => {
    (async () => {
      try {
        const cutoff = Timestamp.fromMillis(Date.now() - 30 * 86400000);
        const snap = await getDocs(query(collection(db, 'usageEvents'), where('ts', '>=', cutoff)));
        const lastSeen = {};
        snap.docs.forEach(d => {
          const data = d.data();
          if (!data.uid) return;
          const ms = data.ts?.toMillis ? data.ts.toMillis() : (data.ts?.seconds ? data.ts.seconds * 1000 : 0);
          if (ms > (lastSeen[data.uid] || 0)) lastSeen[data.uid] = ms;
        });
        const now = Date.now();
        const status = {};
        Object.entries(lastSeen).forEach(([uid, ms]) => {
          status[uid] = (now - ms) / 86400000 <= 7 ? 'green' : 'orange';
        });
        setActivityStatus(status);
      } catch {
        // Non-fatal — rows just fall back to "inactive" coloring if this fails
      }
    })();
  }, []);

  async function toggleDisabled(teacher) {
    setTogglingUid(teacher.id);
    try {
      await adminSetDisabled(teacher.id, !teacher.disabled);
      // Enabling also approves a pending account on the server; mirror both.
      setTeachers(prev => prev.map(t => t.id === teacher.id
        ? { ...t, disabled: !t.disabled, ...(t.disabled ? { pendingApproval: false } : {}) }
        : t));
    } catch (ex) {
      setListErr(`Could not ${teacher.disabled ? 'enable' : 'disable'} ${teacher.email || 'this account'}: ${ex.message || 'unknown error'}`);
    } finally {
      setTogglingUid(null);
    }
  }

  // Approves pending accounts oldest-first, but never past MAX_ACCOUNTS active
  // users — mirrors the registration cap enforced server-side in registerUser.
  async function handleApproveAllPending() {
    setApproving(true); setApproveMsg('');
    try {
      const activeNow = teachers.filter(t => !t.disabled).length;
      const slots = MAX_ACCOUNTS - activeNow;
      if (slots <= 0) {
        setApproveMsg(`Already at the ${MAX_ACCOUNTS}-user cap (${activeNow} active) — no pending accounts approved.`);
        return;
      }

      const pending = teachers
        .filter(t => t.pendingApproval)
        .sort((a, b) => toMs(a.createdAt) - toMs(b.createdAt));
      if (pending.length === 0) {
        setApproveMsg('No pending accounts to approve.');
        return;
      }

      const toApprove = pending.slice(0, slots);
      for (const t of toApprove) {
        await adminSetDisabled(t.id, false);
      }
      const approvedIds = new Set(toApprove.map(t => t.id));
      setTeachers(prev => prev.map(t =>
        approvedIds.has(t.id) ? { ...t, disabled: false, pendingApproval: false } : t
      ));

      const leftover = pending.length - toApprove.length;
      setApproveMsg(
        `Approved ${toApprove.length} pending account${toApprove.length !== 1 ? 's' : ''}.` +
        (leftover > 0 ? ` ${leftover} still pending — cap reached at ${MAX_ACCOUNTS} active users.` : '')
      );
    } catch (err) {
      setApproveMsg(err.message || 'Failed to approve pending accounts.');
    } finally {
      setApproving(false);
    }
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget) return;
    setDeleting(true); setDeleteError('');
    try {
      await adminDeleteUser(deleteTarget.id);
      setTeachers(prev => prev.filter(t => t.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(err.message || 'Failed to delete account.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleLogout() {
    await signOut(auth);
    navigate('/login', { replace: true });
  }

  const { total: totalCount, active: activeCount, subscribed: subscribedCount } = userStats(teachers, { recentUids: new Set(Object.keys(activityStatus)) });
  const records = recordBreakdown(teachers, { selfUid: user?.uid });
  const pendingCount  = teachers.filter(t => t.pendingApproval).length;

  // Pending users appear first, then sort all groups by registration date (oldest → newest)
  const toMs = ts => ts?.toDate?.()?.getTime() ?? (ts?.seconds ? ts.seconds * 1000 : 0);
  const sortedTeachers = [...teachers].sort((a, b) => {
    const rank = t => t.pendingApproval ? 0 : t.disabled ? 2 : 1;
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    return toMs(a.createdAt) - toMs(b.createdAt);
  });

  // Name/email search over the already-sorted list -- pending/disabled
  // ordering is preserved for whatever subset matches.
  const userSearchQuery = userSearch.trim().toLowerCase();
  const visibleTeachers = userSearchQuery
    ? sortedTeachers.filter(t => {
        const fullName = [t.givenName, t.mi, t.surname].filter(Boolean).join(' ').toLowerCase();
        return fullName.includes(userSearchQuery)
          || (t.displayName || '').toLowerCase().includes(userSearchQuery)
          || (t.email || '').toLowerCase().includes(userSearchQuery);
      })
    : sortedTeachers;

  return (
    <div style={{ minHeight: '100vh', background: 'var(--kt-surface)', fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
      <style>{`
        @keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
      `}</style>

      {/* Topbar */}
      <style>{`
        @media (max-width: 640px) {
          .admin-header { padding: 0 12px !important; gap: 8px !important; }
          .admin-header-crumb, .admin-btn-label { display: none !important; }
          .admin-header-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
          .admin-notif-panel { position: fixed !important; top: 62px !important; left: 12px !important; right: 12px !important; width: auto !important; max-width: none !important; }
        }
      `}</style>
      <header className="admin-header" style={{
        height: 56, background: 'var(--kt-card)', borderBottom: '1px solid var(--kt-border)',
        display: 'flex', alignItems: 'center', padding: '0 24px', gap: 14,
        position: 'sticky', top: 0, zIndex: 40,
      }}>
        <img src={ktLogo} alt="kaTuro AI" style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover', flexShrink: 0 }} />
        <span className="admin-header-crumb" style={{ fontSize: 14, fontWeight: 700, color: 'var(--kt-text-primary)' }}>kaTuro AI</span>
        <span className="admin-header-crumb" style={{ fontSize: 12, color: 'rgba(45,106,79,0.4)', margin: '0 2px' }}>›</span>
        <span className="admin-header-title" style={{ fontSize: 13, fontWeight: 700, color: '#2d6a4f' }}>Admin Dashboard</span>
        <div style={{ flex: 1 }} />

        {/* Dark mode toggle */}
        <button
          onClick={toggle}
          style={{ ...btnSecondary, fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}
          title={dark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        >
          {dark ? <Sun size={14} /> : <Moon size={14} />}
          <span className="admin-btn-label">{dark ? 'Light' : 'Dark'}</span>
        </button>

        {/* Bell notification button */}
        <div style={{ position: 'relative' }}>
          <button
            onClick={() => setShowNotifs(v => !v)}
            style={{
              ...btnSecondary, fontSize: 12, position: 'relative',
              background: showNotifs ? '#f0f9f4' : undefined,
              borderColor: showNotifs ? 'rgba(45,106,79,0.3)' : undefined,
            }}
            title="Notifications"
          >
            <Bell size={14} />
            {unreadCount > 0 && (
              <span style={{
                position: 'absolute', top: -6, right: -6,
                background: '#e05c5c', color: '#fff',
                fontSize: 9, fontWeight: 800, lineHeight: 1,
                borderRadius: '50%', width: 16, height: 16,
                display: 'grid', placeItems: 'center',
                border: '2px solid #fff',
              }}>{unreadCount > 9 ? '9+' : unreadCount}</span>
            )}
          </button>

          {/* Notification panel */}
          {showNotifs && (
            <div className="admin-notif-panel" style={{
              position: 'absolute', top: 'calc(100% + 8px)', right: 0,
              width: 340, maxWidth: 'calc(100vw - 24px)', background: 'var(--kt-card)', borderRadius: 14,
              border: '1px solid var(--kt-border)',
              boxShadow: '0 12px 40px rgba(13,34,24,0.16)',
              zIndex: 100, overflow: 'hidden',
            }}>
              {/* Panel header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 10px', borderBottom: '1px solid rgba(45,106,79,0.08)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Bell size={13} color="#2d6a4f" />
                  <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Notifications</span>
                  {unreadCount > 0 && (
                    <span style={{ fontSize: 10, fontWeight: 700, background: '#e05c5c', color: '#fff', borderRadius: 20, padding: '1px 7px' }}>
                      {unreadCount} new
                    </span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  {unreadCount > 0 && (
                    <button onClick={handleMarkAllRead} style={{
                      background: 'none', border: 'none', cursor: 'pointer',
                      fontSize: 10, fontWeight: 700, color: '#2d6a4f', padding: '3px 6px',
                    }}>
                      Mark all read
                    </button>
                  )}
                  <button onClick={() => setShowNotifs(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 2 }}>
                    <X size={14} />
                  </button>
                </div>
              </div>

              {/* Notification list */}
              <div style={{ maxHeight: 380, overflowY: 'auto' }}>
                {notifications.length === 0 ? (
                  <div style={{ padding: '28px 16px', textAlign: 'center', color: '#9bb8a5' }}>
                    <Bell size={24} style={{ opacity: 0.3, marginBottom: 8 }} />
                    <p style={{ margin: 0, fontSize: 12 }}>No notifications yet</p>
                  </div>
                ) : notifications.map(n => !isSignupNotice(n) ? (
                  // System notices (e.g. the nightly inactivity cleanup): their own message, never shown as a sign-up.
                  <div key={n.id} style={{
                    display: 'flex', gap: 10, padding: '12px 16px',
                    borderBottom: '1px solid rgba(45,106,79,0.06)',
                    background: n.read ? '#fff' : '#fdf8ec',
                  }}>
                    <div style={{ width: 34, height: 34, borderRadius: '50%', flexShrink: 0, background: '#f3ead2', display: 'grid', placeItems: 'center', color: '#8a6d1f' }}>
                      {n.type === 'inactivity_cleanup' ? <UserX size={15} /> : <Bell size={15} />}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: '#8a6d1f', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                          {n.type === 'inactivity_cleanup' ? 'Inactivity cleanup' : 'System notice'}
                        </span>
                        {!n.read && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#e05c5c', flexShrink: 0 }} />}
                      </div>
                      <p style={{ margin: '0 0 4px', fontSize: 12, color: 'var(--kt-text-primary)', lineHeight: 1.45 }}>{n.message || 'No details were recorded for this notice.'}</p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: 9, color: '#9bb8a5', display: 'flex', alignItems: 'center', gap: 3, marginLeft: 'auto' }}>
                          <Clock size={8} />{timeAgo(n.createdAt, now)}
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div key={n.id} style={{
                    display: 'flex', gap: 10, padding: '12px 16px',
                    borderBottom: '1px solid rgba(45,106,79,0.06)',
                    background: n.read ? '#fff' : '#f0faf5',
                    transition: 'background 0.15s',
                  }}>
                    {/* Avatar */}
                    <div style={{
                      width: 34, height: 34, borderRadius: '50%', flexShrink: 0,
                      background: 'linear-gradient(135deg,#2d6a4f,#52b788)',
                      display: 'grid', placeItems: 'center',
                      fontSize: 12, fontWeight: 700, color: '#fff',
                    }}>
                      {(n.givenName?.[0] || n.email?.[0] || 'T').toUpperCase()}
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2 }}>
                        <UserPlus size={10} color="#2d6a4f" />
                        <span style={{ fontSize: 10, fontWeight: 700, color: '#2d6a4f', textTransform: 'uppercase', letterSpacing: '0.05em' }}>New Registration</span>
                        {!n.read && <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#e05c5c', flexShrink: 0 }} />}
                      </div>
                      <p style={{ margin: '0 0 2px', fontSize: 12, fontWeight: 700, color: 'var(--kt-text-primary)' }}>
                        {n.givenName && n.surname ? `${n.givenName} ${n.surname}` : n.displayName || n.email}
                      </p>
                      <p style={{ margin: '0 0 4px', fontSize: 11, color: 'var(--kt-text-secondary)' }}>{n.school || n.email}</p>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {n.pendingApproval && (
                          <span style={{ fontSize: 9, fontWeight: 700, borderRadius: 20, padding: '2px 7px', background: '#fef9e7', color: '#d97706' }}>
                            Pending Approval
                          </span>
                        )}
                        <span style={{ fontSize: 9, color: '#9bb8a5', display: 'flex', alignItems: 'center', gap: 3, marginLeft: 'auto' }}>
                          <Clock size={8} />{timeAgo(n.createdAt, now)}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          onClick={() => navigate('/dashboard')}
          style={{ ...btnSecondary, fontSize: 12 }}
        >
          <LayoutDashboard size={13} /> <span className="admin-btn-label">App</span>
        </button>
        <button onClick={handleLogout} title="Sign out" aria-label="Sign out" style={{ ...btnSecondary, fontSize: 12 }}>
          <LogOut size={13} /> <span className="admin-btn-label">Sign Out</span>
        </button>
      </header>

      <div style={{ maxWidth: 900, margin: '0 auto', padding: '28px 20px' }}>

        {/* Tab bar — scrollable on mobile */}
        <div style={{ display: 'flex', gap: 4, marginBottom: 24, background: 'var(--kt-card)', borderRadius: 12, padding: 4, border: '1px solid var(--kt-border)', maxWidth: '100%', overflowX: 'auto', WebkitOverflowScrolling: 'touch', width: 'fit-content' }}>
          {[
            { id: 'users',      label: 'Users',            Icon: Users },
            { id: 'analytics',  label: 'Analytics',        Icon: BarChart2 },
            { id: 'feedback',    label: 'Feedback Inbox',   Icon: MessageSquare, badge: unreadFeedback },
            { id: 'featureReq',  label: 'Feature Requests', Icon: Lightbulb },
            { id: 'announce',    label: 'Announcement',     Icon: Megaphone },
            { id: 'inactivity',  label: 'Inactivity',       Icon: UserX },
            { id: 'deskAi',      label: 'KaTuroDesk AI',    Icon: Bot },
          ].map(({ id, label, Icon, badge }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
                padding: '8px 16px', borderRadius: 9, border: 'none', cursor: 'pointer',
                fontSize: 13, fontWeight: activeTab === id ? 700 : 500,
                fontFamily: 'inherit',
                background: activeTab === id ? '#2d6a4f' : 'transparent',
                color: activeTab === id ? '#fff' : 'var(--kt-text-secondary)',
                transition: 'background 0.15s, color 0.15s',
              }}
            >
              <Icon size={14} /> {label}
              {!!badge && (
                <span style={{
                  fontSize: 10, fontWeight: 700, borderRadius: 20, padding: '1px 6px',
                  background: activeTab === id ? 'rgba(255,255,255,0.25)' : '#fef0f0',
                  color: activeTab === id ? '#fff' : '#e05c5c',
                }}>{badge}</span>
              )}
            </button>
          ))}
        </div>

        {/* Stats */}
        <div className="kt-grid-4" style={{ gap: 14, marginBottom: 24 }}>
          {[
            { label: 'Total Users',      value: totalCount,      extra: <TotalUsersBreakdown total={totalCount} breakdown={records} />, Icon: Users, accent: '#d8f3dc', iconColor: '#2d6a4f' },
            { label: 'Active Users',     value: activeCount,     hint: 'Used kaTuro in the last 30 days',     Icon: ShieldCheck, accent: '#d8f3dc', iconColor: '#2d6a4f' },
            // Free-trial counting is not built yet: the card shows a dash until it is.
            { label: 'Under Free Trial', value: '—',             Icon: ShieldOff,   accent: '#f5faf7', iconColor: '#9BB8A5' },
            { label: 'Subscribed',       value: subscribedCount, Icon: BadgeCheck,       accent: '#d8f3dc', iconColor: '#2d6a4f' },
          ].map(({ label, value, hint, extra, Icon, accent, iconColor }) => (
            <div key={label} style={{ ...card, display: 'flex', alignItems: 'center', gap: 14 }}>
              <div style={{ width: 40, height: 40, borderRadius: 10, background: accent, display: 'grid', placeItems: 'center' }}>
                <Icon size={18} color={iconColor} />
              </div>
              <div>
                <p style={{ margin: 0, fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.07em' }}>{label}</p>
                <p style={{ margin: '2px 0 0', fontSize: 22, fontWeight: 700, color: 'var(--kt-text-primary)', fontFamily: '"DM Mono", monospace' }}>{value}</p>
                {hint && <p style={{ margin: '2px 0 0', fontSize: 10, color: 'var(--kt-text-secondary)' }}>{hint}</p>}
                {extra}
              </div>
            </div>
          ))}
        </div>

        {activeTab === 'analytics' && (
          <div style={card}>
            <AnalyticsSection teachers={teachers} />
          </div>
        )}

        {activeTab === 'feedback' && <FeedbackArchive />}

        {activeTab === 'featureReq' && <FeatureRequestAdmin />}

        {activeTab === 'announce' && <AnnouncementAdmin />}

        {activeTab === 'inactivity' && <InactiveUsersSection />}

        {activeTab === 'deskAi' && <DeskAiAdmin adminUid={user?.uid} />}

        {activeTab === 'users' && <>

        {/* API Key settings */}
        <ApiKeySection adminUid={user?.uid} />

        {/* Free Mode control */}
        <FreeModeSection />


        {/* AI Error Reports */}
        <AIErrorSection />

        {/* Messages: reported messages + read-only access to chats */}
        <AdminMessagesSection />

        {/* Users table */}
        <div style={card}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--kt-text-primary)' }}>Users</h2>
            <div style={{ display: 'flex', gap: 8 }}>
              <button onClick={fetchTeachers} style={btnSecondary} title="Refresh">
                <RefreshCw size={13} />
              </button>
              {pendingCount > 0 && (
                <button
                  onClick={handleApproveAllPending}
                  disabled={approving}
                  style={{ ...btnSecondary, opacity: approving ? 0.6 : 1 }}
                  title={`Approve pending accounts, up to the ${MAX_ACCOUNTS}-user cap`}
                >
                  {approving
                    ? <><Loader2 size={13} style={{ animation: 'spin 1s linear infinite' }} /> Approving…</>
                    : <><UserCheck size={13} /> Approve All Pending ({pendingCount})</>
                  }
                </button>
              )}
              <button onClick={() => setAddUserOpen(true)} style={btnPrimary}>
                <Plus size={14} /> Add User
              </button>
            </div>
          </div>

          <div style={{ position: 'relative', maxWidth: 320, marginBottom: 16 }}>
            <Search size={14} color="var(--kt-text-secondary)" style={{ position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }} />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search by name or email…"
              style={{
                width: '100%', boxSizing: 'border-box',
                padding: '8px 12px 8px 32px', fontSize: 13,
                border: '1px solid var(--kt-border)', borderRadius: 8,
                background: 'var(--kt-input-bg)', color: 'var(--kt-text-primary)',
                outline: 'none', fontFamily: 'inherit',
              }}
            />
            {userSearch && (
              <button
                onClick={() => setUserSearch('')}
                title="Clear search"
                style={{
                  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
                  background: 'none', border: 'none', cursor: 'pointer', padding: 2,
                  color: 'var(--kt-text-secondary)', display: 'flex',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          {approveMsg && (
            <div style={{ display: 'flex', gap: 8, background: 'rgba(45,106,79,0.08)', border: '1px solid rgba(45,106,79,0.25)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
              <CheckCircle2 size={15} color="#2d6a4f" style={{ flexShrink: 0, marginTop: 1 }} />
              <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--kt-text-primary)', flex: 1 }}>{approveMsg}</p>
              <button onClick={() => setApproveMsg('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--kt-text-secondary)', padding: 0, flexShrink: 0 }}>
                <X size={14} />
              </button>
            </div>
          )}

          {listErr && (
            <div style={{ display: 'flex', gap: 8, background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.25)', borderRadius: 10, padding: '12px 16px', marginBottom: 16 }}>
              <AlertCircle size={15} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: '#c0392b' }}>{listErr}</p>
                <p style={{ margin: '4px 0 0', fontSize: 11, color: '#c0392b', opacity: 0.8 }}>
                  Make sure your Firestore security rules allow admins to read <code>/teachers</code>.
                </p>
              </div>
            </div>
          )}

          {/* Activity color legend */}
          <div style={{
            display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center',
            marginBottom: 16, padding: '10px 14px',
            background: 'var(--kt-surface)', borderRadius: 8, border: '1px solid var(--kt-border)',
          }}>
            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Activity dot:
            </span>
            {[
              { color: ACTIVITY_COLORS.green,  label: 'Active',     desc: 'used kaTuro in the last 7 days' },
              { color: ACTIVITY_COLORS.orange, label: 'Mid-active', desc: '8–30 days ago' },
              { color: ACTIVITY_COLORS.red,    label: 'Inactive',   desc: 'no activity in 30+ days, or never logged in' },
            ].map(({ color, label, desc }) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 9, height: 9, borderRadius: '50%', background: color, flexShrink: 0 }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--kt-text-primary)' }}>{label}</span>
                <span style={{ fontSize: 11, color: 'var(--kt-text-secondary)' }}>— {desc}</span>
              </div>
            ))}
            <span style={{ fontSize: 11, color: 'var(--kt-text-secondary)', fontStyle: 'italic' }}>
              (Reflects product usage — separate from the Status column, which reflects account enablement.)
            </span>
          </div>

          {loadingList ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 40, gap: 10, color: 'var(--kt-text-secondary)' }}>
              <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
              <span style={{ fontSize: 13, fontWeight: 600 }}>Loading users…</span>
            </div>
          ) : teachers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--kt-text-secondary)' }}>
              <Users size={32} style={{ opacity: 0.3, marginBottom: 10 }} />
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>No users yet</p>
              <p style={{ margin: '6px 0 0', fontSize: 13, opacity: 0.7 }}>Click "Add User" to create the first teacher account.</p>
            </div>
          ) : visibleTeachers.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--kt-text-secondary)' }}>
              <Search size={32} style={{ opacity: 0.3, marginBottom: 10 }} />
              <p style={{ margin: 0, fontSize: 14, fontWeight: 600 }}>No users match "{userSearch}"</p>
              <p style={{ margin: '6px 0 0', fontSize: 13, opacity: 0.7 }}>Try a different name or email.</p>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(45,106,79,0.1)' }}>
                    {['Name / School', 'Plan', 'Status', 'Actions'].map(h => (
                      <th key={h} style={{ textAlign: 'left', padding: '6px 12px 10px', fontSize: 11, fontWeight: 700, color: 'var(--kt-text-secondary)', textTransform: 'uppercase', letterSpacing: '0.07em', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleTeachers.map(t => (
                    <tr key={t.id} style={{ borderBottom: '1px solid rgba(45,106,79,0.06)' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#fafcfa'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <td style={{ padding: '10px 12px' }}>
                        <button
                          onClick={() => setDetailUser(t)}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, textAlign: 'left', width: '100%' }}
                          title="View user details"
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                            <div style={{ position: 'relative', flexShrink: 0 }}>
                              <div style={{
                                width: 28, height: 28, borderRadius: '50%',
                                background: t.isAdmin ? 'linear-gradient(135deg,#e8a320,#b47a10)' : 'linear-gradient(135deg,#2d6a4f,#52b788)',
                                display: 'grid', placeItems: 'center',
                                fontSize: 10, fontWeight: 700, color: '#fff',
                              }}>
                                {(t.givenName?.[0] || t.email?.[0] || 'T').toUpperCase()}
                              </div>
                              <span
                                title={
                                  activityStatus[t.id] === 'green'  ? 'Active — used kaTuro in the last 7 days' :
                                  activityStatus[t.id] === 'orange' ? 'Mid-active — used kaTuro 8–30 days ago' :
                                  'Inactive — no activity in 30+ days, or never logged in'
                                }
                                style={{
                                  position: 'absolute', bottom: -1, right: -1,
                                  width: 9, height: 9, borderRadius: '50%',
                                  background: ACTIVITY_COLORS[activityStatus[t.id] || 'red'],
                                  border: '2px solid var(--kt-card)',
                                }}
                              />
                            </div>
                            <div>
                              {(t.givenName || t.surname) && (
                                <p style={{ margin: '0 0 1px', fontWeight: 700, fontSize: 13, color: 'var(--kt-text-primary)' }}>
                                  {[t.givenName, t.mi ? `${t.mi}.` : '', t.surname].filter(Boolean).join(' ')}
                                </p>
                              )}
                              <p style={{ margin: 0, fontWeight: 600, color: 'var(--kt-text-secondary)', fontSize: 12 }}>{t.school || '—'}</p>
                              {t.isAdmin && <span style={{ fontSize: 10, fontWeight: 700, color: '#b47a10', background: 'rgba(232,163,32,0.12)', borderRadius: 4, padding: '1px 5px' }}>Admin</span>}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <PlanBadge teacher={t} />
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{
                          fontSize: 11, fontWeight: 700, borderRadius: 20, padding: '3px 9px',
                          background: t.pendingApproval ? '#fef9e7'
                            : t.disabled ? 'rgba(224,92,92,0.1)'
                            : '#d8f3dc',
                          color: t.pendingApproval ? '#d97706'
                            : t.disabled ? '#c0392b'
                            : '#1a3d2b',
                        }}>
                          {t.pendingApproval ? 'Pending Approval' : t.disabled ? 'Disabled' : 'Active'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            onClick={() => setPlanTarget(t)}
                            style={{ ...btnSecondary, padding: '5px 10px', fontSize: 11 }}
                            title="Set Free or Subscription plan"
                          >
                            <BadgeCheck size={12} /> Plan
                          </button>
                          <button
                            onClick={() => setPwTarget(t)}
                            style={{ ...btnSecondary, padding: '5px 10px', fontSize: 11 }}
                            title="View / change password"
                          >
                            <Lock size={12} /> Password
                          </button>
                          {!t.isAdmin && (
                            <button
                              onClick={() => toggleDisabled(t)}
                              disabled={togglingUid === t.id}
                              style={{
                                ...btnSecondary, padding: '5px 10px', fontSize: 11,
                                opacity: togglingUid === t.id ? 0.6 : 1,
                                color: t.disabled ? '#2d6a4f' : '#c0392b',
                                borderColor: t.disabled ? 'rgba(45,106,79,0.2)' : 'rgba(224,92,92,0.25)',
                              }}
                              title={t.disabled ? 'Enable account' : 'Disable account'}
                            >
                              {togglingUid === t.id
                                ? <Loader2 size={12} style={{ animation: 'spin 1s linear infinite' }} />
                                : t.disabled
                                  ? <><ShieldCheck size={12} /> Enable</>
                                  : <><ShieldOff size={12} /> Disable</>
                              }
                            </button>
                          )}
                          {!t.isAdmin && (
                            <button
                              onClick={() => { setDeleteTarget(t); setDeleteError(''); }}
                              style={{
                                ...btnSecondary, padding: '5px 10px', fontSize: 11,
                                color: '#c0392b', borderColor: 'rgba(224,92,92,0.25)',
                              }}
                              title="Delete account permanently"
                            >
                              <Trash2 size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        </> }

      </div>

      {addUserOpen && (
        <AddUserModal
          adminUid={user?.uid}
          onClose={() => setAddUserOpen(false)}
          onSuccess={fetchTeachers}
        />
      )}
      {planTarget && (
        <SetPlanModal
          target={planTarget}
          onClose={() => setPlanTarget(null)}
          onSuccess={() => {
            fetchTeachers();
            setPlanTarget(null);
          }}
        />
      )}
      {pwTarget && (
        <ChangePasswordModal
          target={pwTarget}
          onClose={() => setPwTarget(null)}
          onSuccess={(uid) => {
            // The server removed any stored plain-text password.
            setTeachers(prev => prev.map(t => t.id === uid ? { ...t, password: undefined, pendingPassword: undefined } : t));
          }}
        />
      )}
      {detailUser && (
        <UserDetailsModal
          teacher={detailUser}
          onClose={() => setDetailUser(null)}
        />
      )}

      {/* Delete confirmation modal */}
      {deleteTarget && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          background: 'rgba(13,34,24,0.6)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          padding: 20,
        }} onClick={() => !deleting && setDeleteTarget(null)}>
          <div style={{
            background: 'var(--kt-card)', borderRadius: 16, padding: '28px 28px 24px',
            width: '100%', maxWidth: 400,
            boxShadow: '0 20px 60px rgba(13,34,24,0.22)',
          }} onClick={e => e.stopPropagation()}>
            {/* Icon */}
            <div style={{ width: 48, height: 48, borderRadius: 14, background: 'rgba(224,92,92,0.1)', display: 'grid', placeItems: 'center', marginBottom: 16 }}>
              <Trash2 size={22} color="#c0392b" />
            </div>
            <h3 style={{ margin: '0 0 6px', fontSize: 17, fontWeight: 700, color: 'var(--kt-text-primary)' }}>
              Delete Account?
            </h3>
            <p style={{ margin: '0 0 6px', fontSize: 13, color: 'var(--kt-text-secondary)', lineHeight: 1.5 }}>
              This will permanently delete:
            </p>
            <div style={{ background: 'rgba(224,92,92,0.06)', border: '1px solid rgba(224,92,92,0.2)', borderRadius: 10, padding: '12px 14px', marginBottom: 16 }}>
              <p style={{ margin: '0 0 2px', fontSize: 13, fontWeight: 700, color: '#c0392b' }}>
                {[deleteTarget.givenName, deleteTarget.mi ? `${deleteTarget.mi}.` : '', deleteTarget.surname].filter(Boolean).join(' ') || deleteTarget.email}
              </p>
              <p style={{ margin: 0, fontSize: 12, color: 'var(--kt-text-secondary)' }}>{deleteTarget.email}</p>
              <p style={{ margin: '6px 0 0', fontSize: 11, color: '#c0392b' }}>
                All lessons, quizzes, plan history, and classroom data will be erased. This cannot be undone.
              </p>
            </div>
            {deleteError && (
              <div style={{ display: 'flex', gap: 7, alignItems: 'flex-start', background: 'rgba(224,92,92,0.08)', border: '1px solid rgba(224,92,92,0.3)', borderRadius: 8, padding: '10px 12px', marginBottom: 14 }}>
                <AlertCircle size={14} color="#e05c5c" style={{ flexShrink: 0, marginTop: 1 }} />
                <p style={{ margin: 0, fontSize: 12, color: '#c0392b' }}>{deleteError}</p>
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                style={{ ...btnSecondary }}
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                disabled={deleting}
                style={{
                  background: deleting ? 'rgba(192,57,43,0.5)' : '#c0392b',
                  color: '#fff', border: 'none', borderRadius: 8,
                  padding: '10px 20px', fontSize: 13, fontWeight: 600,
                  cursor: deleting ? 'not-allowed' : 'pointer', fontFamily: 'inherit',
                  display: 'flex', alignItems: 'center', gap: 6,
                }}
              >
                {deleting
                  ? <><Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> Deleting…</>
                  : <><Trash2 size={14} /> Yes, Delete Account</>
                }
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
