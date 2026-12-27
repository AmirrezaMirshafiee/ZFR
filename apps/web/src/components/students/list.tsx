'use client';
import { ValidatedForm } from '../ui/form';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useTransition, type FormEvent } from 'react';
import { Search, ArrowLeft, Users, Plus } from 'lucide-react';
import { studentTypeLabels, studentStatusLabels, type StudentList } from '@zfr/shared';
import { Button } from '../ui/button';
import { Field } from '../ui/field';
import { EmptyState } from '../ui/states';
import { SelectField } from './editor';
export function StudentsList({
  data,
  query,
}: {
  data: StudentList;
  query: { q: string; type: string; status: string };
}) {
  const router = useRouter(),
    [pending, startTransition] = useTransition();
  function href(page: number) {
    return `/coach/students?${new URLSearchParams({ ...query, page: String(page) })}`;
  }
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const params = new URLSearchParams({
      q: String(values.get('q') || ''),
      type: String(values.get('type') || 'all'),
      status: String(values.get('status') || 'all'),
    });
    startTransition(() => router.push(`/coach/students?${params}`));
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">هر مسیر، یک داستان</span>
          <h1>
            شاگردان<span className="orange">.</span>
          </h1>
          <p className="muted">اطلاعات، وضعیت و یادداشت‌های هر شاگرد، یک‌جا.</p>
        </div>
        <Button variant="accent" asChild>
          <Link href="/coach/students/new">
            <Plus size={19} />
            شاگرد جدید
          </Link>
        </Button>
      </div>
      <section className="card students-card" aria-busy={pending}>
        <ValidatedForm
          onSubmit={search}
          method="get"
          action="/coach/students"
          className="student-filters"
          key={`${query.q}:${query.type}:${query.status}`}
        >
          <Field
            label="جست‌وجو"
            name="q"
            defaultValue={query.q}
            placeholder="نام یا شماره موبایل…"
            maxLength={80}
            icon={<Search size={19} />}
          />
          <SelectField label="نوع همکاری" name="type" defaultValue={query.type}>
            <option value="all">همه نوع‌ها</option>
            <option value="in_person">حضوری</option>
            <option value="online">آنلاین</option>
          </SelectField>
          <SelectField label="وضعیت حساب" name="status" defaultValue={query.status}>
            <option value="all">همه به‌جز آرشیو</option>
            <option value="active">فعال</option>
            <option value="inactive">غیرفعال</option>
            <option value="archived">آرشیوشده</option>
          </SelectField>
          <Button type="submit" variant="secondary" disabled={pending}>
            {pending ? 'جست‌وجو…' : 'اعمال فیلتر'}
          </Button>
        </ValidatedForm>
        <div className="section-heading">
          <h2>
            <Users size={18} /> فهرست شاگردان
          </h2>
          <span className="muted">{new Intl.NumberFormat('fa-IR').format(data.total)} نفر</span>
        </div>
        {data.items.length ? (
          <div className="students-table-wrap">
            <table className="students-table">
              <thead>
                <tr>
                  <th>شاگرد</th>
                  <th>نوع همکاری</th>
                  <th>هدف تمرین</th>
                  <th>وضعیت حساب</th>
                  <th>
                    <span className="sr-only">پروفایل</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((student) => (
                  <tr key={student.id}>
                    <td>
                      <Link className="student-name" href={`/coach/students/${student.id}`}>
                        <span className="avatar">{student.name.slice(0, 1)}</span>
                        <span>
                          <b>{student.name}</b>
                          <small dir="ltr">{student.mobile}</small>
                        </span>
                      </Link>
                    </td>
                    <td data-label="نوع همکاری">{studentTypeLabels[student.type]}</td>
                    <td data-label="هدف تمرین">
                      <span className="table-goal">{student.goal || 'ثبت نشده'}</span>
                    </td>
                    <td data-label="وضعیت حساب">
                      <span
                        className={`badge ${student.status === 'active' ? 'blue' : student.status === 'inactive' ? 'danger-badge' : ''}`}
                      >
                        {studentStatusLabels[student.status]}
                      </span>
                    </td>
                    <td>
                      <Link
                        className="profile-link"
                        href={`/coach/students/${student.id}`}
                        aria-label={`پروفایل ${student.name}`}
                      >
                        <span className="mobile-only">مشاهده پروفایل</span>
                        <ArrowLeft size={18} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title={query.q ? 'شاگردی با این مشخصات پیدا نشد' : 'هنوز شاگردی در این فهرست نیست'}
          >
            از «شاگرد جدید» شروع کنید یا فیلترها را تغییر دهید.
          </EmptyState>
        )}
        <nav className="pagination" aria-label="صفحه‌بندی شاگردان">
          {data.page > 1 ? (
            <Button asChild variant="secondary" size="small">
              <Link href={href(data.page - 1)}>صفحه قبل</Link>
            </Button>
          ) : (
            <span />
          )}
          <span className="muted">
            صفحه {new Intl.NumberFormat('fa-IR').format(data.page)} از{' '}
            {new Intl.NumberFormat('fa-IR').format(Math.max(1, data.pages))}
          </span>
          {data.page < data.pages ? (
            <Button asChild variant="secondary" size="small">
              <Link href={href(data.page + 1)}>صفحه بعد</Link>
            </Button>
          ) : (
            <span />
          )}
        </nav>
      </section>
    </>
  );
}
