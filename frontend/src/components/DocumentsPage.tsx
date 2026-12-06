import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Clock3,
  Download,
  FileImage,
  FileText,
  Filter,
  Grid2X2,
  List,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  API_BASE,
  apiRequest,
  apiUpload,
  formatFileSize,
  getToken,
  type DocumentItem,
  type DocumentListResponse,
  type DocumentStatusResponse,
} from '../lib/auth';
import type { HealthInfo } from '../App';
import { StatCard } from './DashboardCards';
import { MathMarkdown } from './MathMarkdown';

type FileType = 'PDF' | 'DOCX' | 'XLSX' | 'Ảnh';
type ViewStyle = 'Sẵn sàng' | 'Đang xử lý' | 'Lỗi';

const ACCEPTED = '.pdf,.docx,.xlsx,.png,.jpg,.jpeg';
const PROCESSING_STATUSES: DocumentItem['status'][] = ['uploading', 'ocr_processing', 'embedding'];

const TYPE_LABEL: Record<DocumentItem['file_type'], FileType> = {
  pdf: 'PDF',
  docx: 'DOCX',
  xlsx: 'XLSX',
  image: 'Ảnh',
};

const typeStyle: Record<FileType, string> = {
  PDF: 'bg-rose-50 text-rose-700',
  DOCX: 'bg-sky-50 text-sky-700',
  XLSX: 'bg-emerald-50 text-emerald-700',
  'Ảnh': 'bg-accent-soft text-accent',
};

function FileBadge({ type }: { type: FileType }) {
  return (
    <div className={`grid size-11 shrink-0 place-items-center rounded-lg text-[10px] font-bold ${typeStyle[type]}`}>
      {type === 'Ảnh' ? <FileImage size={19} /> : type}
    </div>
  );
}

function viewStyle(status: DocumentItem['status']): ViewStyle {
  if (status === 'ready') return 'Sẵn sàng';
  if (status === 'error') return 'Lỗi';
  return 'Đang xử lý';
}

function statusStyle(status: DocumentItem['status']) {
  const style = viewStyle(status);
  if (style === 'Sẵn sàng') return 'bg-emerald-50 text-emerald-700';
  if (style === 'Lỗi') return 'bg-rose-50 text-rose-700';
  return 'bg-amber-50 text-amber-700';
}

function progressOf(status: DocumentItem['status']): number {
  if (status === 'ready') return 100;
  if (status === 'error') return 0;
  if (status === 'embedding') return 85;
  if (status === 'ocr_processing') return 45;
  return 15;
}

function relativeTime(value: string): string {
  const parsed = new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  const minutes = Math.floor((Date.now() - parsed.getTime()) / 60000);
  if (minutes < 1) return 'Vừa xong';
  if (minutes < 60) return `${minutes} phút trước`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} giờ trước`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} ngày trước`;
  return parsed.toLocaleDateString('vi-VN');
}

export function DocumentsPage({ health }: { health?: HealthInfo | null }) {
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [totalAll, setTotalAll] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [subject, setSubject] = useState('Tất cả môn học');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [subjectTag, setSubjectTag] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [summaryDoc, setSummaryDoc] = useState<DocumentItem | null>(null);
  const [summaryText, setSummaryText] = useState('');
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const [embeddingWarning, setEmbeddingWarning] = useState('');
  const [maxUploadMb, setMaxUploadMb] = useState<number>(health?.max_upload_mb ?? 20);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast((cur) => (cur === message ? '' : cur)), 3200);
  };

  const loadDocuments = useCallback(async () => {
    try {
      const params = new URLSearchParams({ limit: '100' });
      if (search.trim()) params.set('q', search.trim());
      if (subject !== 'Tất cả môn học') params.set('subject_tag', subject);
      const data = await apiRequest<DocumentListResponse>(`/api/documents?${params}`);
      setDocuments(data.items);
      setTotalAll(data.total_all);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được danh sách tài liệu.');
    } finally {
      setLoading(false);
    }
  }, [search, subject]);

  useEffect(() => {
    void loadDocuments();
    apiRequest<HealthInfo>('/api/health')
      .then((h) => {
        if (h.max_upload_mb) setMaxUploadMb(h.max_upload_mb);
        if (h.ollama !== 'connected') {
          setEmbeddingWarning(
            h.llm_provider === 'gemini'
              ? 'Không kết nối được Gemini API. Hãy kiểm tra GEMINI_API_KEY trong tệp backend/.env.'
              : 'Không kết nối được máy AI (Ollama). Hãy mở Ollama rồi tải lại trang.',
          );
        } else if (!h.embedding_model_available) {
          setEmbeddingWarning(
            h.llm_provider === 'gemini'
              ? `Gemini API không hỗ trợ model embedding '${h.embedding_model}'. Hãy kiểm tra GEMINI_EMBEDDING_MODEL trong backend/.env.`
              : `Máy AI chưa có model embedding '${h.embedding_model}' — tài liệu sẽ kẹt ở 85%. ` +
                `Hãy mở PowerShell chạy: ollama pull ${h.embedding_model}`,
          );
        } else {
          setEmbeddingWarning('');
        }
      })
      .catch(() => undefined);
  }, [loadDocuments]);

  useEffect(() => {
    const pending = documents.filter((doc) => PROCESSING_STATUSES.includes(doc.status));
    if (pending.length === 0) return;
    const timer = setTimeout(() => {
      void Promise.all(
        pending.map((doc) =>
          apiRequest<DocumentStatusResponse>(`/api/documents/${doc.id}/status`)
            .then((status) =>
              setDocuments((items) =>
                items.map((item) => (item.id === doc.id ? { ...item, ...status } : item)),
              ),
            )
            .catch(() => undefined),
        ),
      );
    }, 1500);
    return () => clearTimeout(timer);
  }, [documents]);

  const subjectOptions = useMemo(() => {
    const found = new Set<string>();
    documents.forEach((doc) => doc.subject_tag && found.add(doc.subject_tag));
    return ['Tất cả môn học', ...Array.from(found)];
  }, [documents]);

  const readyCount = documents.filter((doc) => doc.status === 'ready').length;
  const processingCount = documents.filter((doc) => PROCESSING_STATUSES.includes(doc.status)).length;

  const closeModal = () => {
    setUploadOpen(false);
    setDragging(false);
    setFile(null);
    setSubjectTag('');
    setError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
      setError('');
    }
  };

  const submitUpload = async () => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const form = new FormData();
      form.append('file', file);
      if (subjectTag.trim()) form.append('subject_tag', subjectTag.trim());
      await apiUpload<DocumentItem>('/api/documents', form);
      closeModal();
      showToast('Đã tải tài liệu lên thành công! Hệ thống đang xử lý...');
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải lên được tài liệu.');
    } finally {
      setUploading(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      await apiRequest<{ message: string }>(`/api/documents/${deleteTarget.id}`, { method: 'DELETE' });
      const deletedName = deleteTarget.file_name;
      setDeleteTarget(null);
      showToast(`Đã xóa tài liệu "${deletedName}".`);
      await loadDocuments();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xoá được tài liệu.');
    } finally {
      setDeleting(false);
    }
  };

  const retryDocument = async (documentId: number) => {
    setError('');
    setRetryingId(documentId);
    try {
      const updated = await apiRequest<DocumentItem>(`/api/documents/${documentId}/retry`, { method: 'POST' });
      setDocuments((items) => items.map((item) => (item.id === documentId ? { ...item, ...updated } : item)));
      showToast('Đã kích hoạt xử lý lại tài liệu.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không chạy lại được tài liệu.');
    } finally {
      setRetryingId(null);
    }
  };

  const downloadDocument = async (doc: DocumentItem) => {
    try {
      const token = getToken();
      const res = await fetch(`${API_BASE}/api/documents/${doc.id}/download`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) throw new Error('Không tải được tệp gốc.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.file_name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được tệp gốc.');
    }
  };

  const openSummary = async (doc: DocumentItem) => {
    setSummaryDoc(doc);
    setSummaryText('');
    setSummaryError('');
    setSummaryLoading(true);
    try {
      const data = await apiRequest<{ content: string; cached?: boolean }>(`/api/documents/${doc.id}/summary`);
      setSummaryText(data.content);
    } catch (err) {
      setSummaryError(err instanceof Error ? err.message : 'Không tạo được bản tóm tắt tài liệu.');
    } finally {
      setSummaryLoading(false);
    }
  };

  return (
    <>
      <section className="animate-fade-up flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="eyebrow text-accent">Thư viện kiến thức</p>
          <h1 className="page-title mt-2 text-3xl text-ink">Tài liệu của bạn</h1>
          <p className="mt-2 text-sm text-muted">Tải lên, tóm tắt tự động và khai thác tài liệu học tập cục bộ.</p>
        </div>
        <button onClick={() => setUploadOpen(true)} className="btn btn-primary"><Plus size={17} />Tải tài liệu lên</button>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard title="Tổng tài liệu" value={String(totalAll)} detail="Tất cả định dạng" icon={FileText} tone="indigo" />
        <StatCard title="Đã sẵn sàng" value={String(readyCount)} detail="Có thể hỏi đáp & tóm tắt ngay" icon={Check} tone="emerald" />
        <StatCard title="Đang xử lý" value={String(processingCount)} detail="OCR và tạo vector 768d" icon={Clock3} tone="orange" />
      </section>

      {toast && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          <Check size={16} className="shrink-0" />
          <span className="flex-1">{toast}</span>
          <button aria-label="Đóng thông báo" onClick={() => setToast('')}><X size={15} /></button>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
          <X className="mt-0.5 shrink-0" size={17} />
          <span className="flex-1">{error}</span>
          <button aria-label="Đóng thông báo" onClick={() => setError('')}><X size={15} /></button>
        </div>
      )}

      {embeddingWarning && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm font-semibold text-amber-800">
          <Clock3 className="mt-0.5 shrink-0" size={17} />
          <span className="flex-1">{embeddingWarning}</span>
          <button aria-label="Đóng cảnh báo" onClick={() => setEmbeddingWarning('')}><X size={15} /></button>
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" size={17} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm theo tên tài liệu..." className="input input-icon h-11" />
          </div>
          <div className="flex items-center gap-2">
            <div className="relative flex h-11 min-w-[180px] items-center rounded-[10px] border border-line bg-surface px-3 text-sm text-ink focus-within:border-accent">
              <Filter size={15} className="mr-2 shrink-0 text-muted" />
              <select
                aria-label="Lọc môn học"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                style={{ appearance: 'none', WebkitAppearance: 'none', MozAppearance: 'none' }}
                className="w-full cursor-pointer bg-transparent py-2 pr-6 text-sm font-semibold leading-5 text-ink outline-none"
              >
                {subjectOptions.map((option) => <option key={option}>{option}</option>)}
              </select>
              <ChevronDown size={15} className="pointer-events-none absolute right-3 text-muted" />
            </div>
            <div className="flex h-11 shrink-0 items-center rounded-[10px] bg-[#efece3] p-1">
              <button aria-label="Xem dạng lưới" onClick={() => setView('grid')} className={`grid size-9 place-items-center rounded-md transition ${view === 'grid' ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-ink'}`}><Grid2X2 size={17} /></button>
              <button aria-label="Xem dạng danh sách" onClick={() => setView('list')} className={`grid size-9 place-items-center rounded-md transition ${view === 'list' ? 'bg-surface text-accent shadow-sm' : 'text-muted hover:text-ink'}`}><List size={17} /></button>
            </div>
          </div>
        </div>
      </section>

      {loading ? (
        <div className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-surface py-16 text-muted">
          <Loader2 className="animate-spin" size={22} />
          <span className="text-sm font-semibold">Đang tải tài liệu…</span>
        </div>
      ) : documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface py-16 text-center">
          <FileText className="mx-auto text-[#c9c3b6]" size={40} />
          <p className="mt-3 font-semibold text-ink">Chưa có tài liệu nào</p>
          <p className="mt-1 text-sm text-muted">Hãy tải lên tài liệu PDF, Word, Excel hoặc ảnh để bắt đầu hỏi đáp AI.</p>
          <button onClick={() => setUploadOpen(true)} className="btn btn-primary mt-5"><Plus size={16} />Tải tài liệu đầu tiên</button>
        </div>
      ) : (
        <section className={view === 'grid' ? 'grid grid-cols-1 gap-4 md:grid-cols-2 2xl:grid-cols-3' : 'space-y-3'}>
          {documents.map((doc) => (
            <article key={doc.id} className="card group flex flex-col justify-between p-5 transition hover:border-accent">
              <div>
                <div className="flex items-start gap-3.5">
                  <FileBadge type={TYPE_LABEL[doc.file_type]} />
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 font-semibold leading-snug text-ink group-hover:text-accent" title={doc.file_name}>{doc.file_name}</h2>
                    <p className="mt-1 truncate text-xs text-muted">{doc.subject_tag || doc.chapter_tag || 'Chưa phân loại'}</p>
                  </div>
                  <button
                    aria-label="Xoá tài liệu"
                    title="Xóa tài liệu"
                    onClick={() => setDeleteTarget(doc)}
                    className="shrink-0 rounded-lg p-2 text-muted transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 size={17} />
                  </button>
                </div>

                <div className="mt-4 flex items-center justify-between text-xs text-muted">
                  <span>{formatFileSize(doc.file_size_kb)} • {doc.page_count ? `${doc.page_count} trang` : 'chưa rõ số trang'}</span>
                  <span className={`pill ${statusStyle(doc.status)}`}>{viewStyle(doc.status)}</span>
                </div>

                <div className="mt-3 flex items-center gap-3">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#efece3]">
                    <div className={`h-full rounded-full ${doc.status === 'error' ? 'bg-rose-400' : 'bg-accent'}`} style={{ width: `${progressOf(doc.status)}%` }} />
                  </div>
                  <span className="text-[10px] font-bold text-muted">{progressOf(doc.status)}%</span>
                </div>
              </div>

              <div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                  <p className="truncate text-[11px] text-muted" title={doc.error_message ?? undefined}>
                    {doc.status === 'error' && doc.error_message ? doc.error_message : `Cập nhật ${relativeTime(doc.created_at)}`}
                  </p>
                  <div className="flex items-center gap-1.5">
                    {doc.status === 'ready' && (
                      <button
                        onClick={() => void openSummary(doc)}
                        className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1.5 text-[11px] font-semibold text-accent transition hover:bg-accent hover:text-white"
                      >
                        <Sparkles size={13} />Tóm tắt AI
                      </button>
                    )}
                    <button
                      onClick={() => void downloadDocument(doc)}
                      title="Tải tệp gốc"
                      className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-muted transition hover:border-accent hover:text-accent"
                    >
                      <Download size={13} />Tải về
                    </button>
                  </div>
                </div>

                {(doc.status === 'embedding' || doc.status === 'error') && (
                  <div className="mt-3 rounded-lg bg-paper p-3">
                    <p className="text-[11px] leading-5 text-muted">
                      {doc.status === 'embedding' && !doc.job?.last_error
                        ? 'Đang tạo vector tìm kiếm (85%)…'
                        : (doc.job?.last_error || doc.error_message || 'Xử lý thất bại.')}
                    </p>
                    {(doc.job?.last_error?.includes('embedding') || doc.job?.last_error?.includes('Ollama')) && (
                      <p className="mt-1 text-[11px] font-semibold leading-5 text-amber-700">
                        Cách sửa: mở PowerShell chạy `ollama pull nomic-embed-text` rồi bấm Thử lại bên dưới.
                      </p>
                    )}
                    <button
                      onClick={() => void retryDocument(doc.id)}
                      disabled={retryingId === doc.id}
                      className="btn btn-outline mt-2 px-3 py-2 text-xs"
                    >
                      {retryingId === doc.id ? (<><Loader2 className="animate-spin" size={14} />Đang thử lại…</>) : (<><RefreshCw size={14} />Thử lại</>)}
                    </button>
                  </div>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      {/* Modal Tải tài liệu mới (hỗ trợ Kéo-Thả Drag & Drop + dung lượng động từ Admin) */}
      {uploadOpen && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}>
          <div role="dialog" aria-modal="true" aria-labelledby="upload-title" className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 id="upload-title" className="section-title text-xl text-ink">Tải tài liệu mới</h2>
                <p className="mt-1 text-sm text-muted">Tối đa {maxUploadMb} MB mỗi tệp · Kéo thả hoặc bấm chọn từ máy</p>
              </div>
              <button aria-label="Đóng" onClick={closeModal} className="rounded-lg p-2 text-muted hover:bg-[#f1eee6] hover:text-ink"><X size={19} /></button>
            </div>

            <input ref={fileInputRef} type="file" accept={ACCEPTED} className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError(''); }} />
            <div
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`mt-5 cursor-pointer rounded-xl border-2 border-dashed px-6 py-9 text-center transition ${
                dragging ? 'border-accent bg-accent-soft' : 'border-line bg-[#faf9f5] hover:border-accent hover:bg-accent-soft/60'
              }`}
            >
              <UploadCloud className="mx-auto text-accent" size={34} />
              <p className="mt-3 text-sm font-semibold text-accent">
                {dragging ? 'Thả tệp vào đây ngay' : 'Kéo thả tệp vào đây hoặc nhấn để chọn'}
              </p>
              <p className="mt-1 text-xs text-muted">Hỗ trợ PDF, DOCX, XLSX, JPG hoặc PNG</p>
            </div>

            {file && (
              <div className="mt-4 flex items-center gap-3 rounded-lg bg-paper p-3">
                <FileText className="shrink-0 text-accent" size={20} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{file.name}</p>
                  <p className="text-[11px] text-muted">{formatFileSize(Math.max(1, Math.round(file.size / 1024)))}</p>
                </div>
                <Check size={17} className="shrink-0 text-emerald-600" />
              </div>
            )}

            <label className="field-label mt-4">Môn học (không bắt buộc)</label>
            <input value={subjectTag} onChange={(e) => setSubjectTag(e.target.value)} placeholder="Ví dụ: Trí tuệ nhân tạo" className="input" />

            {error && <p className="mt-3 text-sm font-semibold text-rose-600">{error}</p>}

            <div className="mt-6 flex justify-end gap-3">
              <button onClick={closeModal} disabled={uploading} className="btn btn-outline">Hủy</button>
              <button onClick={() => void submitUpload()} disabled={!file || uploading} className="btn btn-primary">
                {uploading ? <><Loader2 className="animate-spin" size={16} />Đang tải lên…</> : 'Tải lên'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Xác nhận xóa tài liệu */}
      {deleteTarget && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget && !deleting) setDeleteTarget(null); }}>
          <div role="dialog" aria-modal="true" className="w-full max-w-md rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-rose-50 text-rose-600"><AlertTriangle size={20} /></div>
              <div>
                <h2 className="section-title text-lg text-ink">Xác nhận xóa tài liệu?</h2>
                <p className="mt-1 text-sm leading-6 text-muted">
                  Tài liệu <strong className="text-ink">{deleteTarget.file_name}</strong> cùng toàn bộ vector tìm kiếm sẽ bị xóa vĩnh viễn và không thể hoàn tác.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button onClick={() => setDeleteTarget(null)} disabled={deleting} className="btn btn-outline">Hủy</button>
              <button onClick={() => void confirmDelete()} disabled={deleting} className="btn bg-rose-600 px-4 py-2.5 text-white hover:bg-rose-700">
                {deleting ? <><Loader2 className="animate-spin" size={15} />Đang xóa…</> : 'Xóa tài liệu'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tóm tắt AI */}
      {summaryDoc && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/45 p-4 backdrop-blur-[1px]" onMouseDown={(e) => { if (e.target === e.currentTarget) setSummaryDoc(null); }}>
          <div role="dialog" aria-modal="true" className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-line pb-4">
              <div className="min-w-0">
                <span className="eyebrow text-accent">Tóm tắt tự động bằng AI</span>
                <h2 className="section-title mt-1 truncate text-xl text-ink">{summaryDoc.file_name}</h2>
              </div>
              <button aria-label="Đóng" onClick={() => setSummaryDoc(null)} className="rounded-lg p-2 text-muted hover:bg-[#f1eee6] hover:text-ink"><X size={19} /></button>
            </div>
            <div className="mt-4 min-h-0 flex-1 overflow-y-auto pr-1 text-sm leading-7 text-ink">
              {summaryLoading && (
                <div className="flex flex-col items-center justify-center gap-3 py-12 text-muted">
                  <Loader2 className="animate-spin text-accent" size={26} />
                  <p className="text-sm font-semibold">AI cục bộ đang đọc và tổng hợp ý chính…</p>
                </div>
              )}
              {summaryError && <p className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm font-semibold text-rose-700">{summaryError}</p>}
              {!summaryLoading && !summaryError && summaryText && <MathMarkdown content={summaryText} font="katex" />}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
