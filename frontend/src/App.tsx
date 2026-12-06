import { useEffect, useMemo, useState } from 'react';
import { ProgressRing, StatCard } from './components/DashboardCards';
import { DocumentsPage } from './components/DocumentsPage';
import { AiChatPage } from './components/AiChatPage';
import { FeedbackPage } from './components/FeedbackPage';
import { AuthPage } from './components/AuthPage';
import { AdminPage } from './components/AdminPage';
import { apiRequest, clearToken, getToken, type AuthResponse, type User } from './lib/auth';
import type { LucideIcon } from 'lucide-react';
import {
  Activity,
  BookOpen,
  Bot,
  ChevronRight,
  Flame,
  Home,
  Library,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquareHeart,
  MessageSquareText,
  ShieldCheck,
  Upload,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

const navItems: { label: string; icon: LucideIcon }[] = [
  { label: 'Tổng quan', icon: Home },
  { label: 'Tài liệu', icon: Library },
  { label: 'Trợ lý AI', icon: Bot },
  { label: 'Phản hồi', icon: MessageSquareHeart },
];

const quickActions = [
  { title: 'Tải tài liệu lên', description: 'PDF, Word, Excel hoặc ảnh chụp', icon: Upload, page: 'Tài liệu' },
  { title: 'Hỏi trợ lý AI', description: 'Giải thích bài học & trích dẫn nguồn', icon: MessageSquareText, page: 'Trợ lý AI' },
  { title: 'Gửi phản hồi', description: 'Đánh giá và góp ý cho quản trị', icon: MessageSquareHeart, page: 'Phản hồi' },
];

type ProgressOverview = { documents: number; questions: number; conversations: number };
type SubjectProgress = { subject: string; study_minutes: number; questions_asked: number };
type DailyActivityItem = { day: string; questions: number; documents: number };
type ProgressSuggestion = { subject: string; reason: string } | null;
type ProgressActivity = {
  id: string;
  type: string;
  title: string;
  detail: string;
  subject: string | null;
  at: string;
};

type ProgressPayload = {
  overview: ProgressOverview;
  subjects: SubjectProgress[];
  suggestion: ProgressSuggestion;
  daily_activity: DailyActivityItem[];
  activities: ProgressActivity[];
};

export type HealthInfo = {
  status: string;
  ollama: string;
  llm_provider?: string;
  model: string;
  model_available: boolean;
  embedding_model: string;
  embedding_model_available: boolean;
  max_upload_mb?: number;
};

function formatActivityTime(value: string) {
  const date = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(date.getTime())) return '';
  const diffMin = Math.floor((Date.now() - date.getTime()) / 60000);
  if (diffMin < 1) return 'Vừa xong';
  if (diffMin < 60) return `${diffMin} phút trước`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} giờ trước`;
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
}

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white">
        <BookOpen size={18} strokeWidth={2.2} />
      </div>
      <div className="min-w-0">
        <p className="section-title text-[17px] leading-tight text-ink">Mindora</p>
        <p className="whitespace-nowrap text-[10px] font-semibold uppercase tracking-[0.16em] text-muted">Học tập thông minh</p>
      </div>
    </div>
  );
}

function Sidebar({
  open,
  onClose,
  activePage,
  onNavigate,
  role,
  health,
}: {
  open: boolean;
  onClose: () => void;
  activePage: string;
  onNavigate: (page: string) => void;
  role: 'user' | 'admin';
  health: HealthInfo | null;
}) {
  const visibleItems = role === 'admin' ? [...navItems, { label: 'Quản trị', icon: ShieldCheck }] : navItems;
  const aiOk = health?.ollama === 'connected';
  const providerLabel = health?.llm_provider === 'gemini' ? 'Gemini API' : 'Ollama';
  return (
    <>
      {open && <button aria-label="Đóng menu" className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-[1px] lg:hidden" onClick={onClose} />}
      <aside className={`fixed inset-y-0 left-0 z-50 flex w-[248px] flex-col border-r border-line bg-surface px-4 py-6 transition-transform duration-300 lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="mb-8 flex items-center justify-between gap-2">
          <Brand />
          <button aria-label="Đóng menu" className="shrink-0 rounded-lg p-2 text-muted hover:bg-[#efece3] hover:text-ink lg:hidden" onClick={onClose}><X size={18} /></button>
        </div>

        <p className="mb-2 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-muted">Không gian học tập</p>
        <nav className="flex-1 space-y-1">
          {visibleItems.map((item) => (
            <button
              key={item.label}
              onClick={() => onNavigate(item.label)}
              className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-semibold transition ${
                activePage === item.label ? 'bg-accent-soft text-accent' : 'text-muted hover:bg-[#efece3] hover:text-ink'
              }`}
            >
              <item.icon size={18} />
              <span className="flex-1 text-left">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className={`mt-4 rounded-xl border p-3 text-xs ${aiOk ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800' : 'border-amber-200 bg-amber-50/90 text-amber-900'}`}>
          <div className="flex items-center gap-2 font-semibold">
            {aiOk ? <Wifi size={14} className="shrink-0 text-emerald-600" /> : <WifiOff size={14} className="shrink-0 text-amber-600" />}
            <span>{aiOk ? `AI ${providerLabel} sẵn sàng` : `${providerLabel} chưa kết nối`}</span>
          </div>
          <p className="mt-1 truncate text-[11px] opacity-80">
            {aiOk ? `Model: ${health?.model || 'qwen2.5:3b'}` : (health?.llm_provider === 'gemini' ? 'Kiểm tra GEMINI_API_KEY trong .env' : 'Bật Ollama local để hỏi đáp AI')}
          </p>
        </div>
      </aside>
    </>
  );
}

function Header({
  onMenu,
  user,
  activePage,
  onLogout,
}: {
  onMenu: () => void;
  user: User;
  activePage: string;
  onLogout: () => void;
}) {
  const roleLabel = user.role === 'admin' ? 'Quản trị viên' : 'Học viên';
  const showRoleSub = user.full_name.trim().toLowerCase() !== roleLabel.toLowerCase();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-paper/90 backdrop-blur">
      <div className="flex h-16 items-center gap-3 px-4 sm:px-7 lg:px-9">
        <button aria-label="Mở menu" onClick={onMenu} className="rounded-lg border border-line bg-surface p-2.5 text-muted hover:text-ink lg:hidden"><Menu size={19} /></button>
        <p className="hidden text-xs font-semibold text-muted sm:block lg:hidden">{activePage}</p>
        <div className="ml-auto flex items-center gap-3">
          <div className="grid size-9 place-items-center rounded-lg bg-accent text-xs font-bold text-white">{user.full_name.slice(0, 1).toUpperCase()}</div>
          <div className="hidden sm:block">
            <p className="text-sm font-semibold leading-tight text-ink">{user.full_name}</p>
            <p className="text-[11px] text-muted">{showRoleSub ? roleLabel : user.email}</p>
          </div>
          <button
            aria-label="Đăng xuất"
            title="Đăng xuất"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 rounded-lg border border-transparent px-2.5 py-2 text-xs font-semibold text-muted transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
          >
            <LogOut size={16} />
            <span className="hidden md:inline">Đăng xuất</span>
          </button>
        </div>
      </div>
    </header>
  );
}

function QuickAction({ item, onGo }: { item: (typeof quickActions)[number]; onGo: (page: string) => void }) {
  return (
    <button onClick={() => onGo(item.page)} className="card group flex items-center gap-3.5 p-4 text-left transition hover:border-accent">
      <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent transition group-hover:bg-accent group-hover:text-white"><item.icon size={19} /></div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">{item.title}</p>
        <p className="mt-0.5 line-clamp-2 text-xs leading-4 text-muted">{item.description}</p>
      </div>
      <ChevronRight className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" size={17} />
    </button>
  );
}

/** Bảng nhiệt hoạt động 12 tuần (84 ngày) từ dữ liệu thật của /api/progress. */
function ActivityHeatmap({ daily }: { daily: DailyActivityItem[] }) {
  const cells = useMemo(() => {
    const map = new Map(daily.map((d) => [d.day, d.questions + d.documents]));
    const today = new Date();
    const list: { day: string; count: number }[] = [];
    for (let i = 83; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const iso = d.toISOString().slice(0, 10);
      list.push({ day: iso, count: map.get(iso) ?? 0 });
    }
    return list;
  }, [daily]);

  const activeDays = cells.filter((c) => c.count > 0).length;
  const levelClass = (count: number) => {
    if (count === 0) return 'bg-[#efece3]';
    if (count === 1) return 'bg-[#b7d9c4]';
    if (count <= 3) return 'bg-[#5ca87c]';
    return 'bg-accent';
  };

  return (
    <div className="card p-5">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="section-title text-ink">Nhịp học 12 tuần gần nhất</h2>
          <p className="mt-0.5 text-xs text-muted">{activeDays} ngày có hoạt động hỏi đáp hoặc tải tài liệu</p>
        </div>
        <span className="pill bg-accent-soft text-accent"><Flame size={12} className="mr-1" />84 ngày</span>
      </div>
      <div className="mt-4 grid grid-cols-12 gap-1.5 sm:grid-cols-[repeat(21,minmax(0,1fr))]">
        {cells.map((cell) => (
          <div
            key={cell.day}
            title={`${cell.day}: ${cell.count} hoạt động`}
            className={`aspect-square rounded-[4px] transition ${levelClass(cell.count)}`}
          />
        ))}
      </div>
      <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-muted">
        <span>Ít</span>
        <span className="size-2.5 rounded-[3px] bg-[#efece3]" />
        <span className="size-2.5 rounded-[3px] bg-[#b7d9c4]" />
        <span className="size-2.5 rounded-[3px] bg-[#5ca87c]" />
        <span className="size-2.5 rounded-[3px] bg-accent" />
        <span>Nhiều</span>
      </div>
    </div>
  );
}

/** Trang Tổng quan dùng số liệu thật từ /api/progress. */
function OverviewPage({
  onGo,
  onOpenActivity,
}: {
  onGo: (page: string) => void;
  onOpenActivity: (activity: ProgressActivity) => void;
}) {
  const [data, setData] = useState<ProgressPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<ProgressPayload>('/api/progress')
      .then((payload) => setData(payload))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  const overview = data?.overview;
  const subjects = data?.subjects ?? [];
  const activities = (data?.activities ?? []).slice(0, 6);
  const totalSubjectQuestions = subjects.reduce((sum, s) => sum + s.questions_asked, 0);
  // Mục tiêu học tập tuần: đạt 20 câu hỏi hoặc có ít nhất 1 tài liệu & 5 câu hỏi
  const goalPercent = Math.min(100, Math.round(((overview?.questions ?? 0) / 20) * 100));

  return (
    <>
      <section className="animate-fade-up flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow text-accent">Không gian cá nhân</p>
          <h1 className="page-title mt-2 text-3xl text-ink">Tổng quan học tập</h1>
          <p className="mt-2 text-sm text-muted">Số liệu cập nhật trực tiếp theo hoạt động hỏi đáp và tài liệu của bạn.</p>
        </div>
      </section>

      {data?.suggestion && (
        <section className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-accent/25 bg-accent-soft/80 p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white"><Lightbulb size={17} /></div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-accent">Gợi ý ôn tập — {data.suggestion.subject}</p>
              <p className="mt-0.5 text-sm text-ink">{data.suggestion.reason}</p>
            </div>
          </div>
          <button onClick={() => onGo('Trợ lý AI')} className="btn btn-primary shrink-0 px-4 py-2 text-xs">Hỏi AI ngay</button>
        </section>
      )}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard title="Tài liệu" value={loading ? '…' : String(overview?.documents ?? 0)} detail="Đã tải lên thư viện" icon={BookOpen} tone="indigo" />
        <StatCard title="Câu hỏi đã hỏi" value={loading ? '…' : String(overview?.questions ?? 0)} detail="Đã hỏi trợ lý AI" icon={MessageSquareText} tone="orange" />
        <StatCard title="Hội thoại" value={loading ? '…' : String(overview?.conversations ?? 0)} detail="Cuộc trò chuyện đã lưu" icon={Bot} tone="emerald" />
      </section>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_1.35fr]">
        <div className="card flex flex-col justify-between gap-5 p-5 sm:flex-row sm:items-center">
          <div className="flex items-center gap-5">
            <ProgressRing value={loading ? 0 : goalPercent} />
            <div>
              <p className="eyebrow text-accent">Mục tiêu học tập</p>
              <h2 className="section-title mt-1 text-lg text-ink">Tiến độ theo môn</h2>
              <p className="mt-1 text-xs leading-5 text-muted">
                {overview?.questions ?? 0}/20 câu hỏi mục tiêu · {subjects.length} chủ đề đã hỏi
              </p>
            </div>
          </div>
          {subjects.length > 0 && (
            <div className="w-full space-y-2.5 sm:max-w-[230px]">
              {subjects.slice(0, 4).map((subj) => {
                const pct = totalSubjectQuestions > 0 ? Math.round((subj.questions_asked / totalSubjectQuestions) * 100) : 0;
                return (
                  <div key={subj.subject}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-semibold text-ink">{subj.subject}</span>
                      <span className="ml-2 shrink-0 text-muted">{subj.questions_asked} câu</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#efece3]">
                      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(8, pct)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <ActivityHeatmap daily={data?.daily_activity ?? []} />
      </section>

      <section>
        <div className="mb-4"><h2 className="section-title text-ink">Bắt đầu nhanh</h2><p className="mt-1 text-xs text-muted">Tính năng bạn có thể sử dụng ngay</p></div>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">{quickActions.map((item) => <QuickAction key={item.title} item={item} onGo={onGo} />)}</div>
      </section>

      <section className="card p-5 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <h2 className="section-title text-ink">Hoạt động gần đây</h2>
            <p className="mt-1 text-xs text-muted">Bấm vào từng mục để mở lại cuộc trò chuyện hoặc kho tài liệu</p>
          </div>
          <Activity size={17} className="text-muted" />
        </div>
        {loading && <p className="py-6 text-center text-sm text-muted">Đang tải...</p>}
        {!loading && activities.length === 0 && (
          <div className="rounded-2xl border border-dashed border-line bg-paper py-10 text-center">
            <p className="font-semibold text-ink">Chưa có hoạt động nào</p>
            <p className="mt-1 text-sm text-muted">Hãy tải tài liệu lên rồi đặt câu hỏi đầu tiên.</p>
          </div>
        )}
        <div className="divide-y divide-line">
          {activities.map((activity) => (
            <button
              key={activity.id}
              onClick={() => onOpenActivity(activity)}
              className="group flex w-full items-center gap-3 rounded-lg px-2 py-3 text-left transition hover:bg-paper"
            >
              <div className={`grid size-10 shrink-0 place-items-center rounded-lg text-[10px] font-bold ${activity.type === 'Chat AI' ? 'bg-accent-soft text-accent' : 'bg-sky-50 text-sky-700'}`}>
                {activity.type === 'Chat AI' ? 'AI' : 'TL'}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink group-hover:text-accent">{activity.title}</p>
                <p className="mt-0.5 truncate text-[11px] text-muted">{activity.detail}{activity.subject ? ` · ${activity.subject}` : ''}</p>
              </div>
              <span className="shrink-0 text-[11px] text-muted">{formatActivityTime(activity.at)}</span>
              <ChevronRight size={15} className="shrink-0 text-muted transition group-hover:translate-x-0.5 group-hover:text-accent" />
            </button>
          ))}
        </div>
      </section>
    </>
  );
}

export default function App() {
  const [auth, setAuth] = useState<AuthResponse | null>(null);
  const [checkingSession, setCheckingSession] = useState(Boolean(getToken()));
  const [menuOpen, setMenuOpen] = useState(false);
  const [activePage, setActivePage] = useState('Tổng quan');
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [pendingConversationId, setPendingConversationId] = useState<number | null>(null);

  useEffect(() => {
    if (!getToken()) return;
    apiRequest<{ user: User }>('/api/auth/me')
      .then((data) => setAuth({ token: getToken() || '', user: data.user }))
      .catch(() => clearToken())
      .finally(() => setCheckingSession(false));
  }, []);

  useEffect(() => {
    if (!auth) return;
    apiRequest<HealthInfo>('/api/health').then(setHealth).catch(() => undefined);
  }, [auth, activePage]);

  if (checkingSession) return <div className="grid min-h-screen place-items-center bg-paper text-sm font-semibold text-muted">Đang kiểm tra phiên đăng nhập...</div>;
  if (!auth) return <AuthPage onAuthenticated={setAuth} />;

  const logout = async () => {
    try { await apiRequest('/api/auth/logout', { method: 'POST' }); } catch { /* phiên có thể đã hết hạn */ }
    clearToken();
    setAuth(null);
    setActivePage('Tổng quan');
  };

  const navigate = (page: string) => {
    if (page === 'Quản trị' && auth.user.role !== 'admin') return;
    setActivePage(page);
    setMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const openActivity = (activity: ProgressActivity) => {
    if (activity.type === 'Chat AI') {
      const numericId = Number(activity.id.replace(/^\D+/, ''));
      if (Number.isFinite(numericId) && numericId > 0) setPendingConversationId(numericId);
      navigate('Trợ lý AI');
    } else {
      navigate('Tài liệu');
    }
  };

  return (
    <div className="min-h-screen">
      <Sidebar open={menuOpen} onClose={() => setMenuOpen(false)} activePage={activePage} onNavigate={navigate} role={auth.user.role} health={health} />
      <div className="min-h-screen lg:pl-[248px]">
        <Header onMenu={() => setMenuOpen(true)} user={auth.user} activePage={activePage} onLogout={() => void logout()} />
        <main className="mx-auto max-w-[1500px] space-y-6 p-4 sm:p-6 lg:p-8">
          {activePage === 'Quản trị' && auth.user.role === 'admin' ? (
            <AdminPage currentUser={auth.user} />
          ) : activePage === 'Trợ lý AI' ? (
            <AiChatPage
              currentUser={auth.user}
              health={health}
              initialConversationId={pendingConversationId}
              onConsumedInitialConversation={() => setPendingConversationId(null)}
            />
          ) : activePage === 'Phản hồi' ? (
            <FeedbackPage />
          ) : activePage === 'Tài liệu' ? (
            <DocumentsPage health={health} />
          ) : (
            <OverviewPage onGo={navigate} onOpenActivity={openActivity} />
          )}
        </main>
      </div>
    </div>
  );
}
