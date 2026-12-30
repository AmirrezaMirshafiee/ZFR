'use client';
import { useCommand } from '@/store/commands';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';
import { tehranDate, addDays, type Program, type TrainingDay } from '@zfr/shared';
import { Button } from '../ui/button';
import { Field } from '../ui/field';
import { ValidatedForm } from '../ui/form';
import { Dialog } from '../ui/dialog';
import { EmptyState } from '../ui/states';
import { panelApi, resource } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { DateInput, StudentPicker, LoadState, messageOf, stateLabel } from './common';
export const emptyDay = (): TrainingDay => ({
  id: crypto.randomUUID(),
  title: 'روز تمرین',
  date: null,
  isRest: false,
  note: '',
  warmup: [],
  items: [],
  cooldown: [],
  blocks: [],
});
export function Programs({ csrfToken }: { csrfToken: string }) {
  const api = useCommand();
  const router = useRouter(),
    [open, setOpen] = useState(false),
    [studentId, setStudent] = useState(''),
    [startDate, setStart] = useState(tehranDate()),
    [endDate, setEnd] = useState(addDays(tehranDate(), 29)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [template, setTemplate] = useState('');
  const programs = useList('programs', { state: 'all' }),
    patterns = useList('templates');
  const list = resource(panelApi.useProgramsQuery(programs.params)),
    templates = resource(panelApi.useTemplatesQuery(patterns.params));
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">هر جلسه، یک قدم جلوتر</span>
          <h1>برنامه‌های تمرینی</h1>
          <p className="muted">پیش‌نویس، نسخه‌های منتشرشده و الگوهای شما</p>
        </div>
        <Button variant="accent" onClick={() => setOpen(true)}>
          برنامه تازه
        </Button>
      </div>
      <ListControls
        list={programs}
        busy={list.loading}
        label="فیلتر برنامه‌ها"
        placeholder="عنوان یا هدف برنامه…"
        alphabetical
        filters={[
          {
            name: 'state',
            label: 'وضعیت برنامه',
            options: {
              all: 'همه وضعیت‌ها',
              draft: 'پیش‌نویس',
              ready: 'آماده انتشار',
              published: 'منتشرشده',
            },
          },
        ]}
      />
      {!list.data ? (
        <LoadState error={list.error} reload={list.reload} />
      ) : (
        <>
          <div className="program-grid">
            {list.data.items.map((p) => (
              <Link className="card program-card" href={`/coach/programs/${p.id}`} key={p.id}>
                <span className="badge blue">{stateLabel(p.state)}</span>
                <h2>{p.title}</h2>
                <p>{p.goal || 'هدف برنامه ثبت نشده است.'}</p>
                <small>{p.days.length} روز · مشاهده و ویرایش ←</small>
              </Link>
            ))}
          </div>
          {!list.data.items.length && (
            <EmptyState title={programs.filtered ? 'برنامه‌ای پیدا نشد' : 'اولین برنامه را بسازید'}>
              از یک پیش‌نویس ساده یا الگوی ذخیره‌شده شروع کنید.
            </EmptyState>
          )}
          <Pagination list={programs} data={list.data} busy={list.loading} />
        </>
      )}
      <section className="card">
        <h2>الگوهای ذخیره‌شده</h2>
        <p className="muted">
          در برنامه‌ساز «ذخیره الگو» را بزنید؛ سپس برای شاگرد دیگر از همان ساختار شروع کنید.
        </p>
        <ListControls
          compact
          list={patterns}
          label="فیلتر الگوها"
          busy={templates.loading}
          placeholder="عنوان الگو…"
          alphabetical
        />
        {templates.data ? (
          templates.data.items.length ? (
            <div className="template-list">
              {templates.data.items.map((t) => (
                <Button
                  variant="secondary"
                  key={t.id}
                  onClick={() => {
                    setTemplate(t.id);
                    setOpen(true);
                  }}
                >
                  {t.title} · استفاده از الگو
                </Button>
              ))}
            </div>
          ) : (
            <p>{patterns.filtered ? 'الگویی پیدا نشد.' : 'هنوز الگویی ذخیره نشده است.'}</p>
          )
        ) : (
          <LoadState error={templates.error} reload={templates.reload} />
        )}
        <Pagination list={patterns} data={templates.data} busy={templates.loading} />
      </section>
      <Dialog
        open={open}
        busy={busy}
        onOpenChange={(v) => {
          if (!busy) {
            setOpen(v);
            if (!v) {
              setTemplate('');
              setError('');
              setStudent('');
            }
          }
        }}
        title={template ? 'برنامه از روی الگو' : 'برنامه تازه'}
        description="پیش‌نویس فقط برای مربی قابل مشاهده است."
      >
        <ValidatedForm
          onSubmit={async (e) => {
            const title = String(new FormData(e.currentTarget).get('title') || '');
            if (!studentId || !startDate || !endDate || endDate < startDate) {
              setError('شاگرد و بازه معتبر را انتخاب کنید.');
              return;
            }
            setBusy(true);
            setError('');
            try {
              const p = await api<Program>(
                template ? `/templates/${template}/apply` : '/programs',
                {
                  method: 'POST',
                  csrfToken,
                  body: template
                    ? { studentId, startDate, endDate }
                    : { studentId, title, startDate, endDate, goal: '', days: [emptyDay()] },
                },
              );
              toast.success('پیش‌نویس آماده است.');
              router.push(`/coach/programs/${p.id}`);
            } catch (e) {
              setError(messageOf(e));
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy} className="program-fields">
            <StudentPicker value={studentId} onChange={setStudent} />
            {!template && (
              <Field name="title" label="عنوان برنامه" minLength={2} maxLength={150} required />
            )}
            <div className="form-grid">
              <DateInput name="start" label="شروع دوره" value={startDate} onChange={setStart} />
              <DateInput
                name="end"
                label="پایان دوره"
                minDate={startDate}
                value={endDate}
                onChange={setEnd}
              />
            </div>
            {error && (
              <div role="alert" className="form-error">
                {error}
              </div>
            )}
            <div className="form-actions">
              <Button type="submit" variant="accent" loading={busy}>
                ساخت پیش‌نویس
              </Button>
            </div>
          </fieldset>
        </ValidatedForm>
      </Dialog>
    </>
  );
}
