import { createApi, type BaseQueryFn } from '@reduxjs/toolkit/query/react';
import { api, ApiError, type RequestOptions } from '../lib/api';
import type {
  BodyProgress,
  Performance,
  Operations,
  Workout,
  WorkoutState,
  Dashboard,
  ReportKind,
  ReportPage,
  StudioSettings,
  SmsInfo,
  StudentDashboard,
  Preferences,
  BillingSettings,
  Membership,
  Payment,
  Exercise,
  NotesPage,
  Program,
  ProgramVersion,
  Student,
  StudentList,
} from '@zfr/shared';

export type QueryParams = Record<string, string | number>;
type ArchiveItem = Pick<
  ProgramVersion,
  'id' | 'number' | 'publishedAt' | 'status' | 'pdfStatus'
> & { snapshot: Pick<ProgramVersion['snapshot'], 'title' | 'startDate' | 'endDate'> };
type Page<T> = { items: T[]; total: number; pages: number; page: number };
type Notice = {
  studentId?: string;
  readAt: string | null;
  id: string;
  type: string;
  message: string;
  createdAt: string;
};
type SessionDay = {
  programId: string;
  dayTitle: string;
  title: string;
  date: string;
  isRest: boolean;
  state: string;
};
type Failure = { status: number; code: string; message: string; fields?: Record<string, string[]> };
type Request = RequestOptions & { path: string };
const request: BaseQueryFn<Request, unknown, Failure> = async (
  { path, ...options },
  { signal },
) => {
  try {
    return { data: await api(path, { ...options, signal }) };
  } catch (e) {
    if (e instanceof ApiError) {
      const { status, code, message, fields } = e;
      return { error: { status, code, message, fields } };
    }
    return { error: { status: 0, code: 'NETWORK', message: 'دریافت اطلاعات انجام نشد.' } };
  }
};
export function url(path: string, params: QueryParams = {}) {
  const values = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== '' && (v !== 'all' || k === 'q' || k === 'muscle')) values.set(k, String(v));
  values.sort();
  return { path: values.size ? path + '?' + values : path };
}
export const tags = [
  'Studio',
  'Preferences',
  'Membership',
  'Payments',
  'BillingSettings',
  'Students',
  'Notes',
  'Exercises',
  'Programs',
  'Versions',
  'Templates',
  'Calendar',
  'Notifications',
  'MyPrograms',
  'Workouts',
  'Progress',
] as const;
type Tag = (typeof tags)[number];
export function changes(path: string): Tag[] {
  if (path.endsWith('/freezes'))
    return ['Membership', 'Students', 'Payments', 'MyPrograms', 'Workouts', 'Notifications'];
  if (path.includes('/progress')) return ['Progress'];
  if (path === '/me/notification-preferences' || path === '/push/subscriptions')
    return ['Preferences'];
  if (path === '/settings/studio') return ['Studio'];
  if (path.startsWith('/notifications/')) return ['Notifications'];
  if (path === '/settings') return ['BillingSettings', 'Membership'];
  if (path.startsWith('/payments') || path === '/me/payments' || path.endsWith('/periods'))
    return ['Payments', 'Membership', 'Notifications', 'MyPrograms'];
  if (path.endsWith('/notes')) return ['Notes', 'Students'];
  if (path.startsWith('/students') || path === '/me/profile') return ['Students', 'Membership'];
  if (path.startsWith('/exercises')) return ['Exercises'];
  if (path === '/templates') return ['Templates'];
  if (path.startsWith('/versions/')) return ['Versions', 'MyPrograms'];
  if (path.endsWith('/publish'))
    return ['Programs', 'Versions', 'Calendar', 'Notifications', 'MyPrograms'];
  if (path.startsWith('/programs') || path.endsWith('/apply')) return ['Programs', 'Calendar'];
  return [];
}
export const panelApi = createApi({
  reducerPath: 'panelApi',
  baseQuery: request,
  tagTypes: tags,
  keepUnusedDataFor: 60,
  refetchOnReconnect: true,
  refetchOnFocus: true,
  refetchOnMountOrArgChange: 30,
  endpoints: (build) => ({
    coachDashboard: build.query<Dashboard, void>({
      query: () => url('/reports/dashboard'),
      providesTags: ['Students', 'Payments', 'Programs', 'Notifications', 'Versions'],
      keepUnusedDataFor: 0,
    }),
    report: build.query<ReportPage, { kind: ReportKind; params: QueryParams }>({
      query: ({ kind, params }) => url('/reports/' + kind, params),
      providesTags: ['Students', 'Payments', 'Programs', 'Versions'],
      keepUnusedDataFor: 0,
    }),
    operations: build.query<Operations, void>({
      query: () => url('/settings/operations'),
      providesTags: ['Notifications'],
      keepUnusedDataFor: 0,
    }),
    studio: build.query<StudioSettings, void>({
      query: () => url('/settings/studio'),
      providesTags: ['Studio'],
      keepUnusedDataFor: 0,
    }),
    smsInfo: build.query<SmsInfo, void>({
      query: () => url('/settings/sms'),
      providesTags: ['Studio'],
      keepUnusedDataFor: 60,
    }),
    unread: build.query<{ count: number }, void>({
      query: () => url('/notifications/unread-count'),
      providesTags: ['Notifications'],
      keepUnusedDataFor: 0,
    }),
    failures: build.query<
      Page<{
        id: string;
        name: string;
        channel: string;
        type: string;
        attempts: number;
        reason: string;
        updatedAt: string;
      }>,
      QueryParams
    >({
      query: (p) => url('/notifications/deliveries', p),
      providesTags: ['Notifications'],
      keepUnusedDataFor: 0,
    }),
    dashboard: build.query<StudentDashboard, void>({
      query: () => url('/me/dashboard'),
      providesTags: ['Membership', 'Payments', 'MyPrograms', 'Notifications'],
      keepUnusedDataFor: 0,
    }),
    notificationPreferences: build.query<Preferences, void>({
      query: () => url('/me/notification-preferences'),
      providesTags: ['Preferences'],
      keepUnusedDataFor: 0,
    }),
    billingSettings: build.query<BillingSettings, void>({
      query: () => url('/settings'),
      providesTags: ['BillingSettings'],
      keepUnusedDataFor: 0,
    }),
    membership: build.query<Membership, string>({
      query: (id) => url(id === 'me' ? '/me/membership' : '/students/' + id + '/membership'),
      providesTags: ['Membership'],
      keepUnusedDataFor: 0,
    }),
    payments: build.query<
      Page<Payment> & { pending: number },
      { self: boolean; params: QueryParams }
    >({
      query: ({ self, params }) => url(self ? '/me/payments' : '/payments', params),
      providesTags: ['Payments'],
      keepUnusedDataFor: 0,
    }),
    students: build.query<StudentList, QueryParams>({
      query: (p) => url('/students', p),
      providesTags: ['Students'],
    }),
    student: build.query<Student, string>({
      query: (path) => ({ path }),
      providesTags: ['Students'],
    }),
    notes: build.query<NotesPage, { id: string; params: QueryParams }>({
      query: ({ id, params }) => url('/students/' + id + '/notes', params),
      providesTags: ['Notes'],
      keepUnusedDataFor: 0,
    }),
    exercises: build.query<Page<Exercise>, QueryParams>({
      query: (p) => url('/exercises', p),
      providesTags: ['Exercises'],
    }),
    programs: build.query<Page<Program>, QueryParams>({
      query: (p) => url('/programs', p),
      providesTags: ['Programs'],
    }),
    // A draft is owned by its editor until it unmounts. Never replace local edits on refetch.
    program: build.query<Program, string>({
      query: (id) => url('/programs/' + id),
      keepUnusedDataFor: 0,
    }),
    versions: build.query<Page<ProgramVersion>, { id: string; params: QueryParams }>({
      query: ({ id, params }) => url('/programs/' + id + '/versions', params),
      providesTags: ['Versions'],
    }),
    templates: build.query<Page<{ id: string; title: string }>, QueryParams>({
      query: (p) => url('/templates', p),
      providesTags: ['Templates'],
    }),
    calendar: build.query<{ items: SessionDay[]; truncated: boolean }, QueryParams>({
      query: (p) =>
        url('/calendar', {
          q: p.q ?? '',
          from: p.from!,
          to: p.to!,
          kind: p.kind ?? 'all',
          sort: p.sort ?? 'oldest',
        }),
      providesTags: ['Calendar'],
    }),
    myPrograms: build.query<Page<ArchiveItem>, QueryParams>({
      query: (p) => url('/me/programs', p),
      providesTags: ['MyPrograms'],
    }),
    myVersion: build.query<ProgramVersion, string>({
      query: (id) => url('/me/versions/' + id),
      providesTags: ['MyPrograms'],
      keepUnusedDataFor: 0,
    }),
    bodyProgress: build.query<BodyProgress, string>({
      query: (path) => ({ path }),
      providesTags: ['Progress'],
      keepUnusedDataFor: 0,
    }),
    personalRecords: build.query<Performance, string>({
      query: (path) => ({ path: path + '/records' }),
      providesTags: ['Workouts'],
      keepUnusedDataFor: 0,
    }),
    currentWorkout: build.query<WorkoutState, { versionId: string; dayId: string }>({
      query: (p) => url('/me/workouts/current', p),
      providesTags: ['Membership'],
      keepUnusedDataFor: 0,
    }),
    workoutHistory: build.query<Page<Workout>, { studentId: string; params: QueryParams }>({
      query: ({ studentId, params }) =>
        url((studentId === 'me' ? '/me' : '/students/' + studentId) + '/workouts', params),
      keepUnusedDataFor: 0,
      providesTags: ['Workouts'],
    }),
    notifications: build.query<Page<Notice>, QueryParams>({
      query: (p) => url('/notifications', p),
      providesTags: ['Notifications'],
    }),
    write: build.mutation<unknown, Request>({
      query: (request) => request,
      invalidatesTags: (_, error, { path }) => (error ? [] : changes(path)),
    }),
  }),
});

export function resource<
  Q extends {
    currentData?: unknown;
    error?: { message?: string };
    isFetching: boolean;
    refetch: () => unknown;
  },
>(query: Q) {
  return {
    data: query.error ? undefined : (query.currentData as Q['currentData']),
    error: query.error?.message ?? '',
    loading: query.isFetching,
    reload: () => {
      query.refetch();
    },
  };
}
