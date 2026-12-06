import { useEffect, useRef, useState } from 'react';
import { apiRequest, apiStream, type Citation, type DocumentItem, type User } from '../lib/auth';
import type { HealthInfo } from '../App';
import { MATH_FONTS, MathMarkdown, getMathFont, setMathFont, type MathFontId } from './MathMarkdown';
import {
  AlertTriangle,
  Bot,
  BookOpen,
  Check,
  Copy,
  FileText,
  Lightbulb,
  Menu,
  MessageSquarePlus,
  Plus,
  Send,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';

type CitationChip = { title: string; page: string; snippet?: string; score?: number };

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  time: string;
  citations?: CitationChip[];
  backendId?: number;
  rating?: number | null;
};

type ConversationItem = {
  id: number;
  title: string;
  created_at: string;
  message_count: number;
};

type LoadedMessage = {
  id: number;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  user_rating?: number | null;
  citations?: Citation[];
};

const suggestions = [
  'Gradient Descent hoạt động như thế nào?',
  'So sánh thuật toán tìm kiếm tối ưu',
  'Giải thích khái niệm hàm mất mát',
];

function toChips(citations: Citation[]): CitationChip[] {
  return citations.map((item, index) => ({
    title: item.file_name,
    page: item.page_number ? `Trang ${item.page_number}` : `Nguồn ${index + 1}`,
    snippet: item.snippet,
    score: item.score,
  }));
}

function formatTime(value: string) {
  const date = new Date(value.endsWith('Z') || value.includes('+') ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function DocumentScopePicker({
  documents,
  selectedIds,
  onToggle,
  onClear,
  onSelectAll,
}: {
  documents: DocumentItem[];
  selectedIds: number[];
  onToggle: (documentId: number) => void;
  onClear: () => void;
  onSelectAll: () => void;
}) {
  const [query, setQuery] = useState('');
  const label = selectedIds.length === 0 ? 'Hỏi tự do' : `${selectedIds.length} tài liệu đã chọn`;
  const filtered = documents.filter((doc) => doc.file_name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <details className="relative min-w-0">
      <summary className={`flex h-9 cursor-pointer list-none items-center gap-2 rounded-lg border px-3 text-xs font-semibold transition ${selectedIds.length > 0 ? 'border-accent bg-accent-soft text-accent' : 'border-line bg-surface text-ink hover:border-accent'}`}>
        <BookOpen size={14} className="shrink-0" />
        <span className="truncate">{label}</span>
      </summary>
      <div className="absolute right-0 z-20 mt-2 w-80 rounded-xl border border-line bg-surface p-3 shadow-xl">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-ink">Phạm vi trả lời</p>
          {documents.length > 0 && (
            <div className="flex items-center gap-2 text-[11px] font-semibold">
              {selectedIds.length < documents.length && (
                <button type="button" onClick={onSelectAll} className="text-accent hover:underline">Chọn tất cả</button>
              )}
              {selectedIds.length > 0 && (
                <button type="button" onClick={onClear} className="text-rose-600 hover:underline">Bỏ chọn</button>
              )}
            </div>
          )}
        </div>
        <p className="mb-2.5 text-[11px] leading-4 text-muted">Không tích tài liệu nào để hỏi tự do. Khi tích tài liệu, AI chỉ trả lời từ các tài liệu đó.</p>
        {documents.length > 3 && (
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm nhanh tên tài liệu..."
            className="input mb-2 py-1.5 text-xs"
          />
        )}
        {documents.length === 0 && <p className="text-xs text-muted">Chưa có tài liệu nào đã xử lý xong.</p>}
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {filtered.map((document) => (
            <label key={document.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-paper">
              <input
                type="checkbox"
                checked={selectedIds.includes(document.id)}
                onChange={() => onToggle(document.id)}
                className="mt-0.5 size-4 accent-[var(--color-accent)]"
              />
              <span className="min-w-0 break-words text-xs leading-5 text-ink">{document.file_name}</span>
            </label>
          ))}
          {documents.length > 0 && filtered.length === 0 && (
            <p className="py-2 text-center text-xs text-muted">Không tìm thấy tài liệu phù hợp.</p>
          )}
        </div>
      </div>
    </details>
  );
}

function MessageItem({
  message,
  mathFont,
  userInitials,
  onRate,
  ratingSaving,
}: {
  message: ChatMessage;
  mathFont: MathFontId;
  userInitials: string;
  onRate: (messageId: number, rating: 1 | -1) => void;
  ratingSaving: boolean;
}) {
  const [copied, setCopied] = useState(false);

  const copyContent = () => {
    void navigator.clipboard?.writeText(message.content).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  };

  if (message.role === 'user') {
    const hasMath = /\$|\\\(|\\\[/.test(message.content);
    return (
      <div className="flex justify-end gap-3">
        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-3 text-sm leading-6 text-white sm:max-w-[72%]">
          {hasMath ? (
            <div className="[&_.math-body]:text-white [&_.katex]:text-white">
              <MathMarkdown content={message.content} font={mathFont} />
            </div>
          ) : (
            <p className="whitespace-pre-wrap">{message.content}</p>
          )}
          <p className="mt-1 text-right text-[10px] text-white/65">{message.time}</p>
        </div>
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#efece3] text-xs font-bold text-ink">{userInitials}</div>
      </div>
    );
  }

  return (
    <div className="flex gap-3">
      <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white"><Sparkles size={17} /></div>
      <div className="min-w-0 max-w-[90%] space-y-2 sm:max-w-[82%]">
        <div className="rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3 text-sm leading-6 text-ink">
          <MathMarkdown content={message.content} font={mathFont} />
          {message.citations && message.citations.length > 0 && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-muted">Nguồn tham khảo</p>
              <div className="flex flex-wrap gap-2">
                {message.citations.map((citation, idx) => (
                  <span
                    key={`${citation.title}-${citation.page}-${idx}`}
                    title={citation.snippet || undefined}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-accent-soft px-2.5 py-1.5 text-left text-[11px] font-semibold text-accent"
                  >
                    <FileText size={13} className="shrink-0" />
                    <span>
                      {citation.title} · {citation.page}
                      {typeof citation.score === 'number' ? ` (${Math.round(citation.score * 100)}%)` : ''}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
            <div className="flex items-center gap-1.5">
              {message.backendId && (
                <>
                  <span className="text-[11px] text-muted">Hữu ích?</span>
                  <button
                    type="button"
                    aria-label="Thích câu trả lời"
                    aria-pressed={message.rating === 1}
                    disabled={ratingSaving}
                    onClick={() => onRate(message.backendId!, 1)}
                    className={`rounded-md p-1.5 transition hover:bg-accent-soft disabled:opacity-50 ${message.rating === 1 ? 'bg-accent-soft text-accent' : 'text-muted'}`}
                  >
                    <ThumbsUp size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Không thích câu trả lời"
                    aria-pressed={message.rating === -1}
                    disabled={ratingSaving}
                    onClick={() => onRate(message.backendId!, -1)}
                    className={`rounded-md p-1.5 transition hover:bg-rose-50 disabled:opacity-50 ${message.rating === -1 ? 'bg-rose-50 text-rose-600' : 'text-muted'}`}
                  >
                    <ThumbsDown size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={copyContent}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-muted transition hover:bg-paper hover:text-ink"
              >
                {copied ? <><Check size={13} className="text-emerald-600" />Đã chép</> : <><Copy size={13} />Sao chép</>}
              </button>
            </div>
            <p className="text-[10px] text-muted">{message.time}</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiChatPage({
  currentUser,
  health,
  initialConversationId,
  onConsumedInitialConversation,
}: {
  currentUser: User;
  health?: HealthInfo | null;
  initialConversationId?: number | null;
  onConsumedInitialConversation?: () => void;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<number[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState('');
  const [mathFont, setMathFontState] = useState<MathFontId>(() => getMathFont());
  const [ratingSavingId, setRatingSavingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationItem | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const userInitials = getInitials(currentUser.full_name);
  const aiOk = !health || health.ollama === 'connected';
  const providerLabel = health?.llm_provider === 'gemini' ? 'Gemini API' : 'Ollama';

  const changeMathFont = (font: MathFontId) => {
    setMathFontState(font);
    setMathFont(font);
  };

  const toggleDocument = (documentId: number) => {
    setSelectedDocumentIds((previous) =>
      previous.includes(documentId) ? previous.filter((id) => id !== documentId) : [...previous, documentId],
    );
  };

  const loadConversations = async () => {
    try {
      const data = await apiRequest<{ items: ConversationItem[] }>('/api/conversations');
      setConversations(data.items);
    } catch {
      /* sidebar trống khi chưa tải được */
    }
  };

  const openConversation = async (id: number) => {
    setError('');
    setSidebarOpen(false);
    try {
      const data = await apiRequest<{ messages: LoadedMessage[] }>(`/api/conversations/${id}`);
      setActiveConversationId(id);
      setMessages(
        data.messages.map((item) => ({
          id: `m-${item.id}`,
          role: item.role,
          content: item.content,
          time: formatTime(item.created_at),
          citations: item.citations && item.citations.length > 0 ? toChips(item.citations) : undefined,
          backendId: item.role === 'assistant' ? item.id : undefined,
          rating: item.user_rating,
        })),
      );
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không mở được hội thoại.');
    }
  };

  useEffect(() => {
    void loadConversations();
    apiRequest<{ items: DocumentItem[]; total_all: number }>('/api/documents?limit=100')
      .then((data) => setDocuments(data.items.filter((item) => item.status === 'ready')))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (initialConversationId) {
      void openConversation(initialConversationId);
      onConsumedInitialConversation?.();
    }
  }, [initialConversationId, onConsumedInitialConversation]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streaming, thinking]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  const newChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setActiveConversationId(null);
    setError('');
    setSidebarOpen(false);
  };

  const confirmDeleteConversation = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    try {
      await apiRequest(`/api/conversations/${id}`, { method: 'DELETE' });
      if (activeConversationId === id) {
        setMessages([]);
        setActiveConversationId(null);
      }
      setDeleteTarget(null);
      await loadConversations();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Xóa hội thoại thất bại.');
    }
  };

  const rateMessage = async (messageId: number, rating: 1 | -1) => {
    setRatingSavingId(messageId);
    try {
      await apiRequest(`/api/chat/messages/${messageId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating }),
      });
      setMessages((previous) => previous.map((item) => (item.backendId === messageId ? { ...item, rating } : item)));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Không lưu được đánh giá.');
    } finally {
      setRatingSavingId(null);
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setThinking(false);
    setStreaming(false);
  };

  const sendMessage = async (text: string) => {
    const question = text.trim();
    if (!question || streaming || thinking) return;
    setError('');
    setThinking(true);

    const nowTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    const userMessage: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: question,
      time: nowTime,
    };
    const assistantId = `a-${Date.now()}`;
    setMessages((previous) => [...previous, userMessage]);
    setInput('');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await apiStream(
        '/api/chat/stream',
        { message: question, conversation_id: activeConversationId, document_ids: selectedDocumentIds },
        (event) => {
          if (event.type === 'meta') {
            setActiveConversationId(event.conversation_id);
            return;
          }
          if (event.type === 'delta') {
            setThinking(false);
            setStreaming(true);
            const piece = event.text;
            setMessages((previous) => {
              const exists = previous.some((item) => item.id === assistantId);
              if (!exists) {
                return [...previous, { id: assistantId, role: 'assistant', content: piece, time: nowTime }];
              }
              return previous.map((item) =>
                item.id === assistantId ? { ...item, content: item.content + piece } : item,
              );
            });
            return;
          }
          if (event.type === 'citations') {
            const chips = toChips(event.items);
            setMessages((previous) =>
              previous.map((item) => (item.id === assistantId ? { ...item, citations: chips } : item)),
            );
            return;
          }
          if (event.type === 'error') {
            throw new Error(event.detail);
          }
          if (event.type === 'done' && event.message_id) {
            setMessages((previous) =>
              previous.map((item) => (item.id === assistantId ? { ...item, backendId: event.message_id } : item)),
            );
          }
        },
        controller.signal,
      );
      await loadConversations();
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') {
        // Người dùng chủ động bấm dừng trả lời
      } else {
        setError(requestError instanceof Error ? requestError.message : 'Không gửi được câu hỏi.');
        setMessages((previous) => previous.filter((item) => item.id !== assistantId));
      }
    } finally {
      abortRef.current = null;
      setThinking(false);
      setStreaming(false);
    }
  };

  return (
    <div className="relative flex h-[calc(100vh-8.2rem)] min-h-[540px] gap-4">
      {/* Overlay Drawer cho danh sách hội thoại trên màn hình nhỏ (< lg) */}
      {sidebarOpen && (
        <button
          aria-label="Đóng danh sách hội thoại"
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-ink/40 backdrop-blur-[1px] lg:hidden"
        />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] shrink-0 flex-col gap-2.5 bg-paper p-4 shadow-2xl transition-transform duration-300 lg:static lg:z-auto lg:h-full lg:w-[260px] lg:translate-x-0 lg:bg-transparent lg:p-0 lg:shadow-none ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center gap-2">
          <button onClick={newChat} className="btn btn-primary flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-sm">
            <Plus size={16} />Hội thoại mới
          </button>
          <button aria-label="Đóng danh sách" onClick={() => setSidebarOpen(false)} className="rounded-lg border border-line bg-surface p-2.5 text-muted hover:text-ink lg:hidden">
            <X size={17} />
          </button>
        </div>
        <div className="card min-h-0 flex-1 space-y-1 overflow-y-auto p-2.5">
          {conversations.length === 0 && (
            <p className="px-2 py-8 text-center text-xs text-muted">Chưa có hội thoại nào.</p>
          )}
          {conversations.map((conversation) => (
            <div
              key={conversation.id}
              className={`group flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition ${
                conversation.id === activeConversationId
                  ? 'bg-accent-soft font-semibold text-accent'
                  : 'text-muted hover:bg-[#efece3] hover:text-ink'
              }`}
            >
              <button onClick={() => void openConversation(conversation.id)} className="min-w-0 flex-1 text-left">
                <p className="truncate font-semibold">{conversation.title}</p>
                <p className="mt-0.5 text-[11px] opacity-70">{conversation.message_count} tin nhắn</p>
              </button>
              <button
                aria-label={`Xóa hội thoại ${conversation.title}`}
                onClick={() => setDeleteTarget(conversation)}
                className="rounded-md p-1.5 text-muted opacity-70 transition hover:bg-rose-50 hover:text-rose-600 lg:opacity-0 lg:group-hover:opacity-100"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* Khung Chat chính khóa chiều cao — chỉ cuộn phần tin nhắn ở giữa */}
      <section className="card flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center gap-3 border-b border-line p-3 sm:px-5 sm:py-3.5">
          <button aria-label="Mở danh sách hội thoại" onClick={() => setSidebarOpen(true)} className="rounded-lg border border-line bg-paper p-2 text-muted hover:text-ink lg:hidden"><Menu size={18} /></button>
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-white"><Bot size={18} /></div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold text-ink">Trợ lý học tập AI</h1>
            <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted">
              <span className={`size-1.5 rounded-full ${aiOk ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {streaming ? 'Đang trả lời...' : thinking ? 'Đang suy nghĩ...' : aiOk ? 'Sẵn sàng hỗ trợ' : `${providerLabel} chưa kết nối`}
            </p>
          </div>
          <div className="hidden md:block">
            <DocumentScopePicker
              documents={documents}
              selectedIds={selectedDocumentIds}
              onToggle={toggleDocument}
              onClear={() => setSelectedDocumentIds([])}
              onSelectAll={() => setSelectedDocumentIds(documents.map((d) => d.id))}
            />
          </div>
        </header>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line bg-paper px-4 py-2 sm:px-6">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">Font công thức:</span>
          <div className="math-font-controls" role="group" aria-label="Chọn font công thức toán">
            {MATH_FONTS.map((item) => (
              <button
                key={item.id}
                type="button"
                title={item.hint}
                aria-pressed={mathFont === item.id}
                onClick={() => changeMathFont(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
          <div className="mx-auto max-w-4xl space-y-5">
            {messages.length === 0 && (
              <div className="mx-auto mt-4 max-w-xl rounded-2xl bg-accent-soft p-6 text-center">
                <div className="mx-auto grid size-11 place-items-center rounded-lg bg-surface text-accent shadow-xs"><Lightbulb size={21} /></div>
                <h2 className="section-title mt-3 text-lg text-ink">AI local có thể giúp gì cho bạn?</h2>
                <p className="mt-1 text-xs leading-5 text-muted">Câu trả lời được tạo hoàn toàn trên máy của bạn, hỗ trợ công thức LaTeX và trích dẫn nguồn tài liệu.</p>
                <div className="mt-4 grid gap-2 sm:grid-cols-3">
                  {suggestions.map((suggestion) => (
                    <button
                      key={suggestion}
                      onClick={() => void sendMessage(suggestion)}
                      className="rounded-lg border border-line bg-surface p-2.5 text-[11px] font-semibold leading-4 text-ink/80 transition hover:border-accent hover:text-accent"
                    >
                      {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((message) => (
              <MessageItem
                key={message.id}
                message={message}
                mathFont={mathFont}
                userInitials={userInitials}
                onRate={(id, rating) => void rateMessage(id, rating)}
                ratingSaving={ratingSavingId === message.backendId}
              />
            ))}
            {thinking && (
              <div className="flex gap-3">
                <div className="grid size-9 place-items-center rounded-lg bg-accent text-white"><Sparkles size={17} /></div>
                <div className="rounded-2xl rounded-tl-md border border-line bg-surface px-4 py-3 text-sm text-muted">
                  AI local đang phân tích câu hỏi
                  <span className="ml-1 inline-flex gap-1">
                    <i className="size-1 animate-pulse rounded-full bg-accent" />
                    <i className="size-1 animate-pulse rounded-full bg-accent [animation-delay:200ms]" />
                    <i className="size-1 animate-pulse rounded-full bg-accent [animation-delay:400ms]" />
                  </span>
                </div>
              </div>
            )}
            {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">{error}</div>}
            <div ref={bottomRef} />
          </div>
        </div>

        <footer className="shrink-0 border-t border-line bg-surface p-3 sm:px-5 sm:py-3.5">
          <div className="mx-auto max-w-4xl">
            <div className="mb-2 flex items-center gap-2 md:hidden">
              <div className="min-w-0 flex-1">
                <DocumentScopePicker
                  documents={documents}
                  selectedIds={selectedDocumentIds}
                  onToggle={toggleDocument}
                  onClear={() => setSelectedDocumentIds([])}
                  onSelectAll={() => setSelectedDocumentIds(documents.map((d) => d.id))}
                />
              </div>
              <button onClick={newChat} aria-label="Hội thoại mới" className="grid size-9 shrink-0 place-items-center rounded-lg border border-line text-muted hover:text-accent"><MessageSquarePlus size={17} /></button>
            </div>
            {selectedDocumentIds.length > 0 && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted">Đang hỏi trong:</span>
                {documents
                  .filter((doc) => selectedDocumentIds.includes(doc.id))
                  .map((doc) => (
                    <span key={doc.id} className="inline-flex max-w-[220px] items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-semibold text-accent">
                      <FileText size={12} className="shrink-0" />
                      <span className="truncate">{doc.file_name}</span>
                      <button type="button" aria-label={`Bỏ chọn ${doc.file_name}`} onClick={() => toggleDocument(doc.id)} className="ml-0.5 rounded-full hover:bg-accent/15"><X size={12} /></button>
                    </span>
                  ))}
                <button type="button" onClick={() => setSelectedDocumentIds([])} className="text-[11px] font-semibold text-muted hover:text-rose-600 hover:underline">
                  Về hỏi tự do
                </button>
              </div>
            )}
            <div className="flex items-end gap-2 rounded-xl border border-line bg-surface p-2 transition focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/15">
              <textarea
                ref={textareaRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void sendMessage(input); } }}
                rows={1}
                placeholder="Nhập câu hỏi của bạn... (Enter để gửi, Shift+Enter xuống dòng)"
                className="max-h-36 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-sm leading-5 text-ink outline-none placeholder:text-muted"
              />
              {thinking || streaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  aria-label="Dừng trả lời"
                  title="Dừng trả lời"
                  className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-semibold text-white transition hover:bg-rose-700"
                >
                  <Square size={13} fill="currentColor" />Dừng
                </button>
              ) : (
                <button
                  onClick={() => void sendMessage(input)}
                  disabled={!input.trim()}
                  aria-label="Gửi câu hỏi"
                  className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-white transition hover:bg-accent-deep disabled:cursor-not-allowed disabled:bg-[#dcd7cb] disabled:text-muted"
                >
                  <Send size={17} />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-center text-[10px] text-muted">Trợ lý AI có thể mắc lỗi. Hãy kiểm tra trích dẫn tài liệu.</p>
          </div>
        </footer>
      </section>

      {/* Modal Xác nhận xóa hội thoại */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600"><AlertTriangle size={20} /></div>
              <div>
                <h2 className="section-title text-lg text-ink">Xóa cuộc hội thoại?</h2>
                <p className="mt-1 text-sm leading-6 text-muted">Toàn bộ tin nhắn trong <strong className="text-ink">{deleteTarget.title}</strong> sẽ bị xóa vĩnh viễn.</p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setDeleteTarget(null)} className="btn btn-outline">Hủy</button>
              <button onClick={() => void confirmDeleteConversation()} className="btn bg-rose-600 px-4 py-2.5 text-white hover:bg-rose-700">Xóa hội thoại</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
