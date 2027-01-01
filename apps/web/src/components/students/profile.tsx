'use client';
import { WorkoutHistory } from '../student/workout-history';
import { MembershipSummary } from '../billing/membership';
import { api as fetchFile } from '@/lib/api';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { useCommand } from '@/store/commands';
import { Skeleton } from '../ui/states';
import { ValidatedForm } from '../ui/form';
import { useEffect, useState, useRef, type FormEvent } from 'react';
import { ProgressPanel } from '../progress/panel';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import {
  ArrowRight,
  KeyRound,
  Archive,
  ShieldCheck,
  Pencil,
  LockKeyhole,
  Camera,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  formatToman,
  formatPersianDate,
  tehranDate,
  studentTypeLabels,
  studentStatusLabels,
  studentLevelLabels,
  type Student,
  type StudentCredentials,
} from '@zfr/shared';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { EmptyState } from '../ui/states';
import { TextAreaField } from '../ui/field';
import { StudentEditor, CredentialTicket } from './editor';
export function Avatar({ student }: { student: Student }) {
  const [source, setSource] = useState<{ id: string; url: string } | null>(null);
  const [loaded, setLoaded] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (student.avatarFileId)
      void fetchFile<{ url: string }>(`/files/${student.avatarFileId}/url`)
        .then(({ url }) => {
          if (active) setSource({ id: student.avatarFileId!, url });
        })
        .catch(() => {
          if (active) setLoaded(student.avatarFileId);
        });
    return () => {
      active = false;
    };
  }, [student.avatarFileId]);
  return (
    <span className="avatar avatar-large">
      {student.avatarFileId && loaded !== student.avatarFileId && (
        <span className="shimmer loading-avatar" role="status" aria-label="دریافت تصویر" />
      )}
      {source?.id === student.avatarFileId ? (
        <Image
          unoptimized
          src={source!.url}
          alt={student.name}
          width={85}
          height={85}
          onLoad={() => setLoaded(student.avatarFileId)}
          onError={() => {
            setLoaded(student.avatarFileId);
            setSource(null);
          }}
        />
      ) : (
        student.name.slice(0, 1)
      )}
    </span>
  );
}
function AvatarEditor({
  student,
  csrfToken,
  self,
  onSaved,
}: {
  student: Student;
  csrfToken: string;
  self: boolean;
  onSaved: (student: Student) => void;
}) {
  const api = useCommand();
  const [busy, setBusy] = useState(false),
    input = useRef<HTMLInputElement>(null);
  async function upload(file?: File) {
    if (!file || busy) return;
    if (
      !file.size ||
      file.size > 5 * 1024 * 1024 ||
      !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    ) {
      if (input.current) input.current.value = '';
      toast.error('تصویر JPG، PNG یا WebP تا ۵ مگابایت انتخاب کنید.');
      return;
    }
    setBusy(true);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('kind', 'avatar');
      if (!self) body.set('ownerStudentId', student.id);
      const uploaded = await api<{ id: string }>('/files', { method: 'POST', body, csrfToken });
      onSaved(
        await api<Student>(self ? '/me/profile' : `/students/${student.id}`, {
          method: 'PATCH',
          body: { avatarFileId: uploaded.id, revision: student.revision },
          csrfToken,
        }),
      );
      toast.success('تصویر ذخیره شد.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'بارگذاری انجام نشد.');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }
  return (
    <>
      <input
        className="sr-only"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        disabled={busy}
        ref={input}
        onChange={(event) => void upload(event.target.files?.[0])}
        aria-label="تصویر پروفایل"
        tabIndex={-1}
      />
      <Button
        size="small"
        variant="secondary"
        loading={busy}
        onClick={() => input.current?.click()}
      >
        <Camera size={16} />
        {busy ? 'بارگذاری…' : 'تغییر تصویر'}
      </Button>
    </>
  );
}
function PrivateNotes({
  studentId,
  csrfToken,
  archived,
  onChanged,
}: {
  studentId: string;
  csrfToken: string;
  archived: boolean;
  onChanged: () => void;
}) {
  const api = useCommand();
  const [failure, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const list = useList('notes:' + studentId);
  const {
    data,
    error: loadError,
    loading: fetching,
    reload,
  } = resource(panelApi.useNotesQuery({ id: studentId, params: list.params }));
  const error = failure || loadError;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const text = String(new FormData(form).get('text') || '').trim();
    if (!text) return;
    setBusy(true);
    setError('');
    try {
      await api(`/students/${studentId}/notes`, { method: 'POST', csrfToken, body: { text } });
      form.reset();
      list.reset();
      onChanged();
      toast.success('یادداشت ذخیره شد.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ذخیره انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="notes-grid">
      <div>
        <div className="privacy-notice">
          <LockKeyhole size={18} />
          <p>این یادداشت‌ها فقط برای مربی قابل مشاهده‌اند.</p>
        </div>
        {!archived && (
          <ValidatedForm method="post" onSubmit={submit} className="note-form">
            <TextAreaField
              label="یادداشت تازه"
              name="text"
              disabled={busy}
              placeholder="نکته‌ای برای جلسه بعد…"
              rows={5}
              maxLength={5000}
              required
            />
            <Button type="submit" loading={busy}>
              {busy ? 'ذخیره…' : 'ذخیره یادداشت'}
            </Button>
          </ValidatedForm>
        )}
        {error && (
          <div className="form-error" role="alert">
            {error}
            <Button
              size="small"
              variant="ghost"
              loading={fetching}
              onClick={() => {
                setError('');
                reload();
              }}
            >
              تلاش دوباره
            </Button>
          </div>
        )}
      </div>
      <div className="notes-list">
        <ListControls
          list={list}
          label="فیلتر یادداشت‌ها"
          busy={fetching}
          placeholder="متن یادداشت…"
          compact
        />
        {fetching ? (
          <Skeleton />
        ) : !data ? null : data.items.length ? (
          data.items.map((note) => (
            <article className="coach-note" key={note.id}>
              <header>
                <b>{note.authorName}</b>
                <time>{formatPersianDate(tehranDate(new Date(note.createdAt)))}</time>
              </header>
              <p>{note.text}</p>
            </article>
          ))
        ) : (
          <EmptyState title={list.filtered ? 'یادداشتی پیدا نشد' : 'هنوز یادداشتی ثبت نشده'}>
            نکات پیگیری این شاگرد را اینجا نگه دارید.
          </EmptyState>
        )}
        <Pagination list={list} data={data} busy={fetching} />
      </div>
    </div>
  );
}
export function StudentDetail({
  initial,
  csrfToken,
  self = false,
}: {
  initial: Student;
  csrfToken: string;
  self?: boolean;
}) {
  const api = useCommand();
  const [refreshStudent] = panelApi.useLazyStudentQuery();
  const search = useSearchParams();
  const tabs = (['info', 'notes', 'progress'] as const).filter((t) => t !== 'notes' || !self);
  const tab = tabs.find((t) => t === search.get('tab')) ?? 'info';
  function setTab(key: (typeof tabs)[number]) {
    const url = new URL(window.location.href);
    if (key === 'info') url.searchParams.delete('tab');
    else url.searchParams.set('tab', key);
    window.history.replaceState(null, '', url);
  }
  const [student, setStudent] = useState(initial),
    [editing, setEditing] = useState(false),
    [savingProfile, setSavingProfile] = useState(false),
    [action, setAction] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [credentials, setCredentials] = useState<StudentCredentials | null>(null);
  const router = useRouter();
  const archived = student.status === 'archived';
  function saved(value: Student) {
    setStudent(value);
    setEditing(false);
    router.refresh();
  }
  async function act() {
    if (!action) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<Student | StudentCredentials>(`/students/${student.id}/${action}`, {
        method: 'POST',
        csrfToken,
        body: {},
      });
      if ('temporaryPassword' in result) {
        setCredentials(result);
        setStudent(result.student);
      } else setStudent(result);
      setAction(null);
      router.refresh();
      toast.success('تغییر ثبت شد.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'عملیات انجام نشد.');
    } finally {
      setBusy(false);
    }
  }
  const actions: Record<string, { title: string; text: string }> = {
    deactivate: {
      title: 'غیرفعال‌سازی حساب',
      text: 'شاگرد از نشست‌های فعلی خارج می‌شود و تا فعال‌سازی دوباره نمی‌تواند وارد شود. سوابق حفظ می‌شوند.',
    },
    activate: { title: 'فعال‌سازی حساب', text: 'شاگرد می‌تواند دوباره با رمز خودش وارد شود.' },
    archive: {
      title: 'آرشیو شاگرد',
      text: 'ورود شاگرد بسته و پروفایل از فهرست اصلی خارج می‌شود. سوابق و یادداشت‌ها حفظ می‌شوند. پروفایل آرشیوشده قابل ویرایش یا فعال‌سازی نیست.',
    },
    'reset-password': {
      title: 'بازنشانی رمز',
      text: 'رمز و نشست‌های قبلی باطل می‌شوند. رمز موقت تازه را در اختیار شاگرد بگذارید.',
    },
  };
  return (
    <>
      <div className="profile-breadcrumb">
        {!self && (
          <Link href="/coach/students">
            <ArrowRight size={17} />
            بازگشت به شاگردان
          </Link>
        )}
      </div>
      <section className="student-profile">
        <div className="profile-cover">
          <Image src="/images/bells.jpg" alt="" fill sizes="(max-width: 760px) 100vw, 1000px" />
        </div>
        <div className="profile-header">
          <Avatar student={student} />
          <div className="profile-identity">
            <h1>{student.name}</h1>
            <div className="identity-meta">
              <span className={`badge ${student.status === 'active' ? 'blue' : ''}`}>
                {studentStatusLabels[student.status]}
              </span>
              <span className="badge">{studentTypeLabels[student.type]}</span>
              <span dir="ltr" className="muted">
                {student.mobile}
              </span>
            </div>
          </div>
          {!archived && (
            <div className="profile-tools">
              <Button variant="secondary" size="small" onClick={() => setEditing(true)}>
                <Pencil size={16} />
                ویرایش اطلاعات
              </Button>
              <AvatarEditor student={student} csrfToken={csrfToken} self={self} onSaved={saved} />
            </div>
          )}
        </div>
        {!self && !archived && (
          <div className="profile-actions">
            <Button
              size="small"
              variant="ghost"
              onClick={() => {
                setError('');
                setAction(student.status === 'active' ? 'deactivate' : 'activate');
              }}
            >
              <ShieldCheck size={16} />
              {student.status === 'active' ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
            </Button>
            <Button
              size="small"
              variant="ghost"
              onClick={() => {
                setError('');
                setAction('reset-password');
              }}
            >
              <KeyRound size={16} />
              بازنشانی رمز
            </Button>
            <Button
              size="small"
              variant="danger"
              onClick={() => {
                setError('');
                setAction('archive');
              }}
            >
              <Archive size={16} />
              آرشیو شاگرد
            </Button>
          </div>
        )}
        <div role="tablist" className="profile-tabs" aria-label="بخش‌های پروفایل">
          {tabs.map((key, i) => (
            <button
              key={key}
              id={key + '-tab'}
              role="tab"
              type="button"
              aria-selected={tab === key}
              aria-controls="profile-panel"
              tabIndex={tab === key ? 0 : -1}
              onClick={() => setTab(key)}
              onKeyDown={(e) => {
                const next = (
                  {
                    ArrowLeft: (i + 1) % tabs.length,
                    ArrowRight: (i + tabs.length - 1) % tabs.length,
                    Home: 0,
                    End: tabs.length - 1,
                  } as Record<string, number>
                )[e.key];
                if (next === undefined || !tabs[next]) return;
                e.preventDefault();
                setTab(tabs[next]);
                document.getElementById(tabs[next] + '-tab')?.focus();
              }}
            >
              {key === 'info' ? (
                'اطلاعات'
              ) : key === 'progress' ? (
                'پیشرفت'
              ) : (
                <>
                  یادداشت خصوصی
                  <LockKeyhole size={14} />
                </>
              )}
            </button>
          ))}
        </div>
        <div
          role="tabpanel"
          id="profile-panel"
          aria-labelledby={tab + '-tab'}
          className="profile-panel"
        >
          {tab === 'progress' ? (
            <ProgressPanel
              self={self}
              studentId={student.id}
              archived={archived}
              csrfToken={csrfToken}
            />
          ) : tab === 'notes' && !self ? (
            <PrivateNotes
              studentId={student.id}
              csrfToken={csrfToken}
              archived={archived}
              onChanged={() => {
                void refreshStudent(`/students/${student.id}`)
                  .unwrap()
                  .then(setStudent)
                  .catch(() => {});
              }}
            />
          ) : (
            <div className="profile-info-grid">
              <MembershipSummary
                archived={archived}
                csrfToken={csrfToken}
                studentId={self ? 'me' : student.id}
              />
              <WorkoutHistory studentId={self ? 'me' : student.id} />
              <section className="card">
                <h2>اطلاعات فردی</h2>
                <dl>
                  <div>
                    <dt>تاریخ تولد</dt>
                    <dd>{student.birthDate ? formatPersianDate(student.birthDate) : 'ثبت نشده'}</dd>
                  </div>
                  <div>
                    <dt>قد</dt>
                    <dd>
                      {student.heightCm
                        ? `${new Intl.NumberFormat('fa-IR').format(student.heightCm)} سانتی‌متر`
                        : 'ثبت نشده'}
                    </dd>
                  </div>
                  <div>
                    <dt>وزن</dt>
                    <dd>
                      {student.weightKg
                        ? `${new Intl.NumberFormat('fa-IR').format(student.weightKg)} کیلوگرم`
                        : 'ثبت نشده'}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="card">
                <h2>مسیر تمرین</h2>
                <dl>
                  <div>
                    <dt>سطح</dt>
                    <dd>{studentLevelLabels[student.level]}</dd>
                  </div>
                  <div>
                    <dt>هدف</dt>
                    <dd>{student.goal || 'ثبت نشده'}</dd>
                  </div>
                  <div>
                    <dt>مدت پیش‌فرض</dt>
                    <dd>
                      {new Intl.NumberFormat('fa-IR').format(student.defaultDuration)} ماه شمسی
                    </dd>
                  </div>
                  <div>
                    <dt>شهریه اختصاصی</dt>
                    <dd>
                      {student.feeOverride === null
                        ? 'شهریه عمومی'
                        : formatToman(student.feeOverride)}
                    </dd>
                  </div>
                </dl>
              </section>
              <section className="card limitations-card">
                <h2>محدودیت‌های جسمی</h2>
                <p>{student.limitations || 'محدودیتی ثبت نشده است.'}</p>
                <small>قابل مشاهده برای شاگرد و مربی</small>
              </section>
            </div>
          )}
        </div>
      </section>
      <Dialog
        busy={savingProfile}
        open={editing}
        onOpenChange={(open) => {
          if (!savingProfile) setEditing(open);
        }}
        title="ویرایش پروفایل"
        description="اطلاعات شاگرد را به‌روز کنید."
      >
        <StudentEditor
          key={student.revision}
          student={student}
          csrfToken={csrfToken}
          self={self}
          onSaved={saved}
          onBusy={setSavingProfile}
        />
      </Dialog>
      <Dialog
        open={Boolean(action)}
        busy={busy}
        onOpenChange={(open) => {
          if (!open && !busy) setAction(null);
        }}
        title={action ? actions[action]!.title : 'تأیید عملیات'}
        description={action ? actions[action]!.text : ''}
      >
        {error && (
          <div role="alert" className="form-error">
            {error}
          </div>
        )}
        <div className="form-actions">
          <Button variant={action === 'archive' ? 'danger' : 'accent'} onClick={act} loading={busy}>
            {busy ? 'در حال انجام…' : 'تأیید و ادامه'}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => setAction(null)}>
            انصراف
          </Button>
        </div>
      </Dialog>
      <Dialog
        open={Boolean(credentials)}
        onOpenChange={(open) => {
          if (!open) setCredentials(null);
        }}
        title="رمز موقت"
        description="رمز جدید را برای شاگرد نگه دارید."
      >
        {credentials && (
          <CredentialTicket credentials={credentials} onDone={() => setCredentials(null)} />
        )}
      </Dialog>
    </>
  );
}
