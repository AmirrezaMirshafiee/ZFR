'use client';
import Link from 'next/link';
import { ArrowLeft, Users, Plus } from 'lucide-react';
import { studentTypeLabels, studentStatusLabels } from '@zfr/shared';
import { panelApi, resource, type QueryParams } from '@/store/data';
import { ListControls, Pagination, useList } from '../ui/list-controls';
import { Button } from '../ui/button';
import { LoadState } from '../training/common';
import { EmptyState } from '../ui/states';
export function StudentsList({ query }: { query: QueryParams }) {
  const list = useList('students', { type: 'all', status: 'all', limit: 20 }, query);
  const { data, error, loading, reload } = resource(panelApi.useStudentsQuery(list.params));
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
      <ListControls
        list={list}
        label="فیلتر شاگردان"
        busy={loading}
        placeholder="نام یا شماره موبایل…"
        alphabetical
        filters={[
          {
            name: 'type',
            label: 'نوع همکاری',
            options: { all: 'همه نوع‌ها', ...studentTypeLabels },
          },
          {
            name: 'status',
            label: 'وضعیت حساب',
            options: { all: 'همه به‌جز آرشیو', ...studentStatusLabels },
          },
        ]}
      />
      {!data ? (
        <LoadState error={error} reload={reload} />
      ) : (
        <section className="card students-card" aria-busy={loading}>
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
              title={
                list.filtered ? 'شاگردی با این مشخصات پیدا نشد' : 'هنوز شاگردی در این فهرست نیست'
              }
            >
              از «شاگرد جدید» شروع کنید یا فیلترها را تغییر دهید.
            </EmptyState>
          )}
          <Pagination list={list} data={data} busy={loading} />
        </section>
      )}
    </>
  );
}
