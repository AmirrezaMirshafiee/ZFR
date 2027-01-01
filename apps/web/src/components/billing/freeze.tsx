'use client';
import { useState, type FormEvent } from 'react';
import { Snowflake, History, Play, CalendarCheck2 } from 'lucide-react';
import {
  addDays,
  formatPersianDate,
  freezeDays,
  freezeLabels,
  tehranDate,
  type Freeze,
  type Membership,
} from '@zfr/shared';
import { toast } from 'sonner';
import { useCommand } from '@/store/commands';
import { Button } from '../ui/button';
import { Dialog } from '../ui/dialog';
import { ValidatedForm } from '../ui/form';
import { TextAreaField } from '../ui/field';
import { JalaliDateField } from '../ui/jalali-date-field';
const fa = (n: number) => n.toLocaleString('fa-IR');
const date = formatPersianDate;
type Action = 'request' | 'direct' | 'approve' | 'reject' | 'withdraw' | 'resume';
const titles = {
  request: 'درخواست فریز',
  direct: 'فریز عضویت',
  approve: 'تأیید فریز',
  reject: 'رد درخواست',
  withdraw: 'لغو درخواست',
  resume: 'بازگشت زودتر',
};
const labels = {
  request: 'ارسال درخواست',
  direct: 'شروع فریز',
  approve: 'تأیید و شروع فریز',
  reject: 'ثبت دلیل و رد درخواست',
  withdraw: 'تأیید لغو درخواست',
  resume: 'پایان فریز و بازگشت',
};
type Props = {
  studentId: string;
  csrfToken: string;
  info: Membership;
  archived?: boolean;
  reload: () => void;
};
function FreezeDialog({
  action,
  studentId,
  csrfToken,
  info,
  current,
  close,
  reload,
}: Props & { action: Action; current?: Freeze; close: () => void }) {
  const command = useCommand();
  const today = tehranDate();
  const [resume, setResume] = useState(current?.resumeDate ?? addDays(today, 7)),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const create = action === 'request' || action === 'direct',
    decline = action === 'reject',
    early = action === 'resume';
  const days = early ? freezeDays(current!.startedOn!, today) : freezeDays(today, resume);
  const change = early ? days - current!.days : days;
  const path = (studentId === 'me' ? '/me' : '/students/' + studentId) + '/freezes';
  const description =
    action === 'request'
      ? 'فریز فقط با تأیید مربی شروع می‌شود. روزهای قبل از تأیید به اعتبار اضافه نمی‌شوند.'
      : decline
        ? 'دلیل رد برای شاگرد نمایش داده می‌شود.'
        : action === 'withdraw'
          ? 'درخواست از صف بررسی مربی خارج می‌شود. اعتبار عضویت تغییر نمی‌کند.'
          : early
            ? 'از امروز امکان ثبت تمرین برمی‌گردد. فقط روزهای سپری‌شده به اعتبار اضافه می‌شوند.'
            : 'از امروز تا پیش از روز بازگشت، ثبت تمرین متوقف می‌شود. سوابق و برنامه‌های قبلی قابل مشاهده می‌مانند.';
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const body = create
        ? { resumeDate: resume, reason: reason.trim() }
        : { id: current!.id, action, ...(decline ? { response: reason.trim() } : {}) };
      await command(path, { method: create ? 'POST' : 'PUT', csrfToken, body });
      toast.success(
        action === 'request'
          ? 'درخواست برای مربی ارسال شد.'
          : early
            ? 'فریز پایان یافت.'
            : action === 'withdraw'
              ? 'درخواست لغو شد.'
              : decline
                ? 'درخواست رد شد.'
                : 'فریز عضویت شروع شد.',
      );
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ثبت انجام نشد. دوباره تلاش کنید.');
      reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      open
      title={titles[action]}
      description={description}
      busy={busy}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <ValidatedForm className="freeze-form" onSubmit={submit}>
        {create && (
          <JalaliDateField
            name="date-resume"
            required
            label="اولین روز بازگشت"
            value={resume}
            onChange={setResume}
            minDate={addDays(today, 1)}
            maxDate={addDays(today, 365)}
          />
        )}
        {current && <p className="freeze-note">{current.reason}</p>}
        {(create || decline) && (
          <TextAreaField
            name="freezeReason"
            label={decline ? 'دلیل رد' : 'دلیل فریز'}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            minLength={2}
            maxLength={400}
            rows={3}
            required
          />
        )}
        {(early || create || action === 'approve') && info.through && (
          <div className="freeze-preview">
            <span>
              <CalendarCheck2 size={17} />
              {early ? 'بازگشت امروز' : 'تاریخ بازگشت'}
              <strong>{date(early ? today : resume)}</strong>
            </span>
            <span>
              روزهای قابل جبران<strong>{fa(days)} روز</strong>
            </span>
            <span>
              {action === 'request' ? 'پایان در صورت تأیید امروز' : 'پایان جدید عضویت'}
              <strong>{date(addDays(info.through, change))}</strong>
            </span>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="freeze-buttons">
          <Button
            type="submit"
            variant={decline ? 'danger' : 'accent'}
            disabled={(create || decline) && reason.trim().length < 2}
            loading={busy}
          >
            {labels[action]}
          </Button>
          <Button disabled={busy} variant="secondary" onClick={close}>
            انصراف
          </Button>
        </div>
      </ValidatedForm>
    </Dialog>
  );
}
export function FreezePanel(props: Props) {
  const { studentId, info, archived } = props,
    self = studentId === 'me';
  const [modal, setModal] = useState<{ action: Action; current?: Freeze } | null>(null);
  const current = info.freezes.find((r) => r.status === 'pending' || r.status === 'frozen');
  const frozen = current?.status === 'frozen';
  const history = info.freezes.filter((r) => r !== current);
  if (!info.canFreeze && !info.freezes.length) return null;
  return (
    <section id="membership-freeze" className={'freeze-panel' + (current ? ' has-freeze' : '')}>
      <div className="freeze-head">
        <span className="freeze-icon">
          <Snowflake size={20} />
        </span>
        <div>
          <h3>
            {frozen ? 'عضویت فریز شده' : current ? 'درخواست فریز در انتظار تأیید' : 'فریز عضویت'}
          </h3>
          {current ? (
            <p>
              {frozen ? 'از ' + date(current.startedOn!) + ' تا پیش از ' : 'بازگشت پیشنهادی در '}
              {date(current.resumeDate)}
              {frozen ? ' · ' + fa(current.days) + ' روز' : ''}
            </p>
          ) : (
            <p>
              {info.canFreeze ? 'در مدت توقف، روزهای اعتبارتان حفظ می‌شود.' : 'سوابق توقف و بازگشت'}
            </p>
          )}
        </div>
      </div>
      {current && <p className="freeze-note">{current.reason}</p>}
      {frozen && (
        <p className="muted">ثبت تمرین تا روز بازگشت متوقف است. اعتبار دوره به‌روز شده است.</p>
      )}
      {!archived && (
        <div className="freeze-buttons">
          {info.canFreeze && (
            <Button
              variant="secondary"
              size="small"
              onClick={() => setModal({ action: self ? 'request' : 'direct' })}
            >
              {self ? titles.request : titles.direct}
            </Button>
          )}
          {current &&
            (frozen ? (
              <Button
                variant="secondary"
                size="small"
                onClick={() => setModal({ action: 'resume', current })}
              >
                <Play size={14} />
                {titles.resume}
              </Button>
            ) : self ? (
              <Button
                size="small"
                variant="secondary"
                onClick={() => setModal({ action: 'withdraw', current })}
              >
                {titles.withdraw}
              </Button>
            ) : (
              <>
                <Button
                  size="small"
                  variant="accent"
                  onClick={() => setModal({ action: 'approve', current })}
                >
                  {titles.approve}
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  onClick={() => setModal({ action: 'reject', current })}
                >
                  {titles.reject}
                </Button>
              </>
            ))}
        </div>
      )}
      {!!history.length && (
        <details className="freeze-history">
          <summary>
            <History size={16} />
            سوابق فریز ({fa(history.length)})
          </summary>
          {history.map((row) => (
            <article key={row.id}>
              <div>
                <strong>{freezeLabels[row.status]}</strong>
                <span>
                  {date(row.requestedOn)} · {row.requestedBy === 'coach' ? 'مربی' : 'شاگرد'}
                </span>
              </div>
              <p className="freeze-note">{row.reason}</p>
              {row.response && <p className="freeze-note">پاسخ مربی — {row.response}</p>}
              {row.startedOn && row.closedOn ? (
                <p>
                  {date(row.startedOn)} تا {date(row.closedOn)} · {fa(row.days)} روز جبران شد
                </p>
              ) : (
                <p>بازگشت درخواستی {date(row.resumeDate)}</p>
              )}
            </article>
          ))}
        </details>
      )}
      {modal && <FreezeDialog {...props} {...modal} close={() => setModal(null)} />}
    </section>
  );
}
