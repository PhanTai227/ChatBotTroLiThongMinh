import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  History,
  KeyRound,
  Loader2,
  Lock,
  MessageSquareHeart,
  Search,
  Settings,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Unlock,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, type User } from '../lib/auth';
import { StatCard } from './DashboardCards';
import { MathMarkdown } from './MathMarkdown';

type Stats = { users: number; active_users: number; conversations: number; questions: number; feedback_new: number };
type Setting = { key: string; value: string; updated_at: string };

type FeedbackItem = {
  id: number;
  rating: number;
  category: 'bug' | 'suggestion' | 'praise' | 'other';
  content: string;
  status: 'new' | 'read' | 'replied';
  admin_reply: string | null;
  created_at: string;
  user_id: number;
  full_name: string;
  email: string;
};

type MessageRating = {
  id: number;
  message_id: number;
  rating: 1 | -1;
  question: string | null;
  answer: string;
  created_at: string;
  full_name: string;
  email: string;
};

type ChatMessage = { id: number; role: 'user' | 'assistant'; content: string; created_at: string };
type UserConversation = { id: number; title: string; created_at: string; message_count: number; messages: ChatMessage[] };
type AdminTab = 'users' | 'ratings' | 'feedback' | 'settings';

const categoryLabels: Record<FeedbackItem['category'], string> = {
  bug: 'Lỗi hệ thống',
  suggestion: 'Góp ý cải thiện',
  praise: 'Đánh giá tốt',
  other: 'Khác',
};

export function AdminPage({ currentUser }: { currentUser?: User }) {
  const [tab, setTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<User[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [stats, setStats] = useState<Stats>({ users: 0, active_users: 0, conversations: 0, questions: 0, feedback_new: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [maxUploadMb, setMaxUploadMb] = useState('20');
  const [savingSettings, setSavingSettings] = useState(false);
  const [feedbacks, setFeedbacks] = useState<FeedbackItem[]>([]);
  const [messageRatings, setMessageRatings] = useState<MessageRating[]>([]);
  const [expandedRatings, setExpandedRatings] = useState<Record<number, boolean>>({});
  const [replyingId, setReplyingId] = useState<number | null>(null);
  const [replyText, setReplyText] = useState('');
  const [historyUser, setHistoryUser] = useState<User | null>(null);
  const [history, setHistory] = useState<UserConversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 3200);
  };

  const load = async () => {
    try {
      const [userData, statData, settingData, feedbackData, messageRatingData] = await Promise.all([
        apiRequest<User[]>('/api/admin/users'),
        apiRequest<Stats>('/api/admin/stats'),
        apiRequest<Setting[]>('/api/admin/settings'),
        apiRequest<{ items: FeedbackItem[] }>('/api/admin/feedback'),
        apiRequest<{ items: MessageRating[] }>('/api/admin/message-feedback'),
      ]);
      setUsers(userData);
      setStats(statData);
      setFeedbacks(feedbackData.items);
      setMessageRatings(messageRatingData.items);
      const uploadSetting = settingData.find((setting) => setting.key === 'max_upload_mb');
      if (uploadSetting) setMaxUploadMb(uploadSetting.value);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không tải được dữ liệu Admin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => u.full_name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q));
  }, [users, userSearch]);

  const saveMaxUpload = async () => {
    setSavingSettings(true);
    setError('');
    try {
      await apiRequest('/api/admin/settings/max_upload_mb', { method: 'PATCH', body: JSON.stringify({ value: maxUploadMb }) });
      showToast(`Đã lưu giới hạn tải tệp tối đa: ${maxUploadMb} MB.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Lưu cấu hình thất bại.');
    } finally {
      setSavingSettings(false);
    }
  };

  const update = async (user: User, changes: { is_active?: boolean; role?: string; new_password?: string }, successMsg?: string) => {
    setError('');
    try {
      await apiRequest('/api/admin/users', { method: 'PATCH', body: JSON.stringify({ user_id: user.id, ...changes }) });
      await load();
      if (successMsg) showToast(successMsg);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Cập nhật thất bại.');
    }
  };

  const confirmDeleteUser = async () => {
    if (!deleteTarget) return;
    setError('');
    try {
      await apiRequest(`/api/admin/users/${deleteTarget.id}`, { method: 'DELETE' });
      const email = deleteTarget.email;
      setDeleteTarget(null);
      await load();
      showToast(`Đã xóa tài khoản ${email}.`);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Xóa tài khoản thất bại.');
    }
  };

  const submitResetPassword = async () => {
    if (!resetTarget || newPassword.length < 8) return;
    const target = resetTarget;
    const pw = newPassword;
    setResetTarget(null);
    setNewPassword('');
    await update(target, { new_password: pw }, `Đã đặt lại mật khẩu cho ${target.email}.`);
  };

  const markFeedbackRead = async (id: number) => {
    setError('');
    try {
      await apiRequest(`/api/admin/feedback/${id}`, { method: 'PATCH' });
      await load();
      showToast('Đã đánh dấu phản hồi là đã xem.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Cập nhật phản hồi thất bại.');
    }
  };

  const sendReply = async (id: number) => {
    if (!replyText.trim()) return;
    setError('');
    try {
      await apiRequest(`/api/admin/feedback/${id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ admin_reply: replyText.trim() }),
      });
      setReplyingId(null);
      setReplyText('');
      await load();
      showToast('Đã gửi câu trả lời tới học viên.');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Trả lời phản hồi thất bại.');
    }
  };

  const openHistory = async (user: User) => {
    setError('');
    setHistoryUser(user);
    setHistory([]);
    setHistoryLoading(true);
    try {
      const data = await apiRequest<{ conversations: UserConversation[] }>(`/api/admin/users/${user.id}/history`);
      setHistory(data.conversations);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không tải được lịch sử hỏi.');
    } finally {
      setHistoryLoading(false);
    }
  };

  const tabs: { id: AdminTab; label: string; count?: number; icon: typeof Users }[] = [
    { id: 'users', label: 'Tài khoản', count: users.length, icon: Users },
    { id: 'ratings', label: 'Đánh giá AI', count: messageRatings.length, icon: ThumbsUp },
    { id: 'feedback', label: 'Phản hồi', count: feedbacks.length, icon: MessageSquareHeart },
    { id: 'settings', label: 'Cấu hình', icon: Settings },
  ];

  return (
    <>
      <section className="animate-fade-up">
        <p className="eyebrow text-accent">Quản trị hệ thống</p>
        <h1 className="page-title mt-2 text-3xl text-ink">Bảng quản trị</h1>
        <p className="mt-2 text-sm text-muted">Quản lý người dùng, giám sát chất lượng AI và cấu hình hệ thống.</p>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard title="Tổng tài khoản" value={loading ? '…' : String(stats.users)} detail="Tất cả người dùng" icon={Users} tone="indigo" />
        <StatCard title="Đang hoạt động" value={loading ? '…' : String(stats.active_users)} detail="Tài khoản được mở" icon={Unlock} tone="emerald" />
        <StatCard title="Cuộc hội thoại" value={loading ? '…' : String(stats.conversations)} detail="Tổng hội thoại đã lưu" icon={UserCog} tone="orange" />
        <StatCard title="Phản hồi mới" value={loading ? '…' : String(stats.feedback_new)} detail="Đang chờ quản trị xem" icon={MessageSquareHeart} tone="indigo" />
      </section>

      {toast && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          <Check size={16} className="shrink-0" />
          <span className="flex-1">{toast}</span>
          <button aria-label="Đóng thông báo" onClick={() => setToast('')}><X size={15} /></button>
        </div>
      )}
      {error && <p className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</p>}

      {/* Thanh chuyển Tab Quản trị gọn gàng */}
      <nav className="flex flex-wrap gap-2 rounded-xl border border-line bg-surface p-1.5" role="tablist" aria-label="Phân mục quản trị">
        {tabs.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={active}
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition sm:text-sm ${
                active ? 'bg-accent text-white shadow-xs' : 'text-muted hover:bg-paper hover:text-ink'
              }`}
            >
              <item.icon size={15} />
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? 'bg-white/20 text-white' : 'bg-[#efece3] text-muted'}`}>
                  {item.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: QUẢN LÝ TÀI KHOẢN */}
      {tab === 'users' && (
        <section className="card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-line p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <h2 className="section-title text-ink">Quản lý tài khoản</h2>
              <p className="mt-1 text-xs text-muted">Xem lịch sử hỏi, đổi vai trò, đặt lại mật khẩu hoặc khóa tài khoản.</p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
              <input value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Tìm tên hoặc email..." className="input input-icon py-2 text-xs" />
            </div>
          </div>
          <div className="divide-y divide-line">
            {filteredUsers.map((user) => {
              const isSelf = currentUser?.id === user.id;
              return (
                <article key={user.id} className="flex flex-col gap-3 p-5 xl:flex-row xl:items-center xl:justify-between">
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft font-bold text-accent">
                      {user.full_name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-ink">{user.full_name}</p>
                        {isSelf && <span className="pill bg-emerald-50 text-emerald-700">Bạn</span>}
                        <span className={`pill ${user.role === 'admin' ? 'bg-accent-soft text-accent' : 'bg-[#efece3] text-muted'}`}>{user.role}</span>
                        <span className={`size-2 rounded-full ${user.is_active ? 'bg-emerald-500' : 'bg-rose-500'}`} title={user.is_active ? 'Đang hoạt động' : 'Đã khóa'} />
                      </div>
                      <p className="mt-0.5 truncate text-xs text-muted">{user.email}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => void openHistory(user)} className="btn btn-outline px-3 py-2 text-xs"><History size={14} />Lịch sử hỏi</button>
                    <select
                      aria-label={`Vai trò ${user.email}`}
                      disabled={isSelf}
                      value={user.role}
                      onChange={(e) => void update(user, { role: e.target.value }, `Đã cập nhật vai trò của ${user.email}.`)}
                      className="input w-auto px-3 py-2 text-xs font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <option value="user">User</option>
                      <option value="admin">Admin</option>
                    </select>
                    <button onClick={() => { setResetTarget(user); setNewPassword(''); }} className="btn btn-outline px-3 py-2 text-xs"><KeyRound size={14} />Đặt lại MK</button>
                    <button
                      disabled={isSelf}
                      title={isSelf ? 'Không thể tự khóa tài khoản đang đăng nhập' : undefined}
                      onClick={() => void update(user, { is_active: !user.is_active }, user.is_active ? `Đã khóa tài khoản ${user.email}.` : `Đã mở khóa tài khoản ${user.email}.`)}
                      className={`btn px-3 py-2 text-xs ${user.is_active ? 'bg-rose-50 text-rose-600 hover:bg-rose-100' : 'bg-accent-soft text-accent hover:bg-[#dde9e0]'}`}
                    >
                      {user.is_active ? <><Lock size={14} />Khóa</> : <><Unlock size={14} />Mở khóa</>}
                    </button>
                    <button
                      aria-label={`Xóa ${user.email}`}
                      disabled={isSelf}
                      title={isSelf ? 'Không thể tự xóa tài khoản đang đăng nhập' : undefined}
                      onClick={() => setDeleteTarget(user)}
                      className="btn border border-rose-200 px-3 py-2 text-xs text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 size={14} />Xóa
                    </button>
                  </div>
                </article>
              );
            })}
            {filteredUsers.length === 0 && (
              <p className="py-10 text-center text-sm text-muted">Không tìm thấy tài khoản phù hợp.</p>
            )}
          </div>
        </section>
      )}

      {/* TAB 2: ĐÁNH GIÁ CÂU TRẢ LỜI AI */}
      {tab === 'ratings' && (
        <section className="card p-5 sm:p-6">
          <h2 className="section-title text-ink">Đánh giá câu trả lời AI</h2>
          <p className="mt-1 text-xs text-muted">Lượt thích và không thích gửi trực tiếp từ từng câu trả lời trong chatbot (có hỗ trợ hiển thị công thức toán KaTeX).</p>
          <div className="mt-4 space-y-3">
            {messageRatings.length === 0 && <p className="rounded-xl border border-dashed border-line bg-paper py-8 text-center text-sm text-muted">Chưa có đánh giá câu trả lời nào.</p>}
            {messageRatings.map((item) => {
              const isLong = item.answer.length > 360;
              const expanded = Boolean(expandedRatings[item.id]);
              return (
                <article key={item.id} className="rounded-xl border border-line bg-paper p-4">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                    {item.rating === 1 ? <ThumbsUp size={16} className="text-accent" /> : <ThumbsDown size={16} className="text-rose-600" />}
                    <span>{item.full_name}</span>
                    <span className="text-xs font-normal text-muted">{item.email}</span>
                    <span className="ml-auto text-[11px] font-normal text-muted">{new Date(`${item.created_at}Z`).toLocaleString('vi-VN')}</span>
                  </div>
                  {item.question && <p className="mt-2.5 rounded-lg bg-surface px-3 py-2 text-xs leading-5 text-muted"><strong className="text-ink">Câu hỏi:</strong> {item.question}</p>}
                  <div className="mt-2.5 rounded-lg border border-line bg-surface p-3 text-sm leading-6 text-ink">
                    <div className={isLong && !expanded ? 'max-h-40 overflow-hidden' : ''}>
                      <MathMarkdown content={item.answer} font="katex" />
                    </div>
                    {isLong && (
                      <button
                        type="button"
                        onClick={() => setExpandedRatings((prev) => ({ ...prev, [item.id]: !expanded }))}
                        className="mt-2 text-xs font-semibold text-accent hover:underline"
                      >
                        {expanded ? 'Thu gọn' : 'Xem toàn bộ câu trả lời'}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* TAB 3: PHẢN HỒI HỌC VIÊN */}
      {tab === 'feedback' && (
        <section className="card p-5 sm:p-6">
          <h2 className="section-title text-ink">Phản hồi từ học viên</h2>
          <p className="mt-1 text-xs text-muted">Đánh giá, góp ý và báo lỗi gửi tới quản trị.</p>
          <div className="mt-4 space-y-3">
            {feedbacks.length === 0 && (
              <div className="rounded-2xl border border-dashed border-line bg-paper py-10 text-center">
                <p className="font-semibold text-ink">Chưa có phản hồi nào</p>
              </div>
            )}
            {feedbacks.map((feedback) => (
              <article key={feedback.id} className="rounded-xl border border-line bg-paper p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft font-bold text-accent">{feedback.full_name.slice(0, 1).toUpperCase()}</div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">{feedback.full_name}</p>
                    <p className="text-[11px] text-muted">{feedback.email} · {feedback.rating}/5 sao · {categoryLabels[feedback.category]}</p>
                  </div>
                  <span className={`pill ${feedback.status === 'new' ? 'bg-amber-50 text-amber-700' : feedback.status === 'read' ? 'bg-sky-50 text-sky-700' : 'bg-emerald-50 text-emerald-700'}`}>
                    {feedback.status === 'new' ? 'Chờ xem' : feedback.status === 'read' ? 'Đã xem' : 'Đã trả lời'}
                  </span>
                </div>
                <p className="mt-2 text-sm leading-6 text-ink">{feedback.content}</p>
                {feedback.admin_reply && (
                  <p className="mt-2 rounded-lg border-l-4 border-accent bg-accent-soft px-3 py-2 text-sm leading-6 text-ink">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-accent">Đã trả lời: </span>{feedback.admin_reply}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {feedback.status === 'new' && (
                    <button onClick={() => void markFeedbackRead(feedback.id)} className="btn btn-outline px-3 py-2 text-xs">Đánh dấu đã xem</button>
                  )}
                  {replyingId === feedback.id ? (
                    <>
                      <input value={replyText} onChange={(e) => setReplyText(e.target.value)} placeholder="Nhập câu trả lời..." maxLength={2000} className="input min-w-[220px] flex-1 py-2 text-xs" />
                      <button onClick={() => void sendReply(feedback.id)} disabled={!replyText.trim()} className="btn btn-primary px-3 py-2 text-xs disabled:cursor-not-allowed disabled:bg-[#dcd7cb] disabled:text-[#57534e]">Gửi</button>
                      <button onClick={() => { setReplyingId(null); setReplyText(''); }} className="btn btn-outline px-3 py-2 text-xs">Hủy</button>
                    </>
                  ) : (
                    <button onClick={() => { setReplyingId(feedback.id); setReplyText(feedback.admin_reply ?? ''); }} className="btn btn-outline px-3 py-2 text-xs">Trả lời</button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* TAB 4: CẤU HÌNH HỆ THỐNG */}
      {tab === 'settings' && (
        <section className="card p-5 sm:p-6">
          <h2 className="section-title text-ink">Cấu hình hệ thống</h2>
          <p className="mt-1 text-xs text-muted">Thiết lập giới hạn tải tài liệu cho học viên (áp dụng ngay lập tức trên trang Tài liệu).</p>
          <div className="mt-5 flex max-w-lg flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex-1">
              <span className="field-label">Dung lượng tối đa mỗi tệp (MB)</span>
              <input type="number" min="1" max="500" value={maxUploadMb} onChange={(e) => setMaxUploadMb(e.target.value)} className="input" />
            </label>
            <button onClick={() => void saveMaxUpload()} disabled={savingSettings} className="btn btn-primary px-5 py-3 text-xs">
              {savingSettings ? <><Loader2 className="animate-spin" size={14} />Đang lưu...</> : 'Lưu cấu hình'}
            </button>
          </div>
        </section>
      )}

      {/* Modal Lịch sử hỏi đáp của người dùng */}
      {historyUser && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setHistoryUser(null); }}>
          <div role="dialog" aria-modal="true" className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between">
              <div><span className="eyebrow text-accent">Lịch sử hỏi đáp</span><h2 className="section-title mt-1 text-xl text-ink">{historyUser.full_name}</h2><p className="mt-1 text-xs text-muted">{historyUser.email}</p></div>
              <button aria-label="Đóng" onClick={() => setHistoryUser(null)} className="rounded-lg p-2 text-muted hover:bg-[#f1eee6] hover:text-ink"><X size={19} /></button>
            </div>
            <div className="mt-4 min-h-0 flex-1 space-y-5 overflow-y-auto pr-1">
              {historyLoading && <p className="py-8 text-center text-sm text-muted">Đang tải...</p>}
              {!historyLoading && history.length === 0 && <p className="py-8 text-center text-sm text-muted">Người dùng chưa hỏi câu nào.</p>}
              {history.map((conversation) => (
                <div key={conversation.id} className="rounded-xl border border-line bg-paper p-4">
                  <p className="text-sm font-semibold text-ink">{conversation.title}</p>
                  <div className="mt-3 space-y-2">
                    {conversation.messages.map((message) => (
                      <div key={message.id} className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-6 ${message.role === 'user' ? 'ml-auto bg-accent text-white' : 'border border-line bg-surface text-ink'}`}>
                        {message.role === 'assistant' ? <MathMarkdown content={message.content} font="katex" /> : <p className="whitespace-pre-line">{message.content}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận xóa tài khoản */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600"><AlertTriangle size={20} /></div>
              <div>
                <h2 className="section-title text-lg text-ink">Xóa tài khoản người dùng?</h2>
                <p className="mt-1 text-sm leading-6 text-muted">Tài khoản <strong className="text-ink">{deleteTarget.email}</strong> cùng toàn bộ tài liệu và hội thoại sẽ bị xóa vĩnh viễn.</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setDeleteTarget(null)} className="btn btn-outline">Hủy</button>
              <button onClick={() => void confirmDeleteUser()} className="btn bg-rose-600 px-4 py-2.5 text-white hover:bg-rose-700">Xóa tài khoản</button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Đặt lại mật khẩu */}
      {resetTarget && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setResetTarget(null); }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl">
            <h2 className="section-title text-lg text-ink">Đặt lại mật khẩu</h2>
            <p className="mt-1 text-xs text-muted">Nhập mật khẩu mới cho <strong>{resetTarget.email}</strong> (tối thiểu 8 ký tự).</p>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự..."
              className="input mt-4"
            />
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setResetTarget(null)} className="btn btn-outline">Hủy</button>
              <button onClick={() => void submitResetPassword()} disabled={newPassword.length < 8} className="btn btn-primary disabled:bg-[#dcd7cb] disabled:text-[#57534e]">Lưu mật khẩu mới</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
