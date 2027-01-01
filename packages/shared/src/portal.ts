import type { PaymentStatus, Membership, Term } from './billing';
import type { ExerciseInput, TrainingDay } from './training';
import { z } from 'zod';
export type Guide = Pick<
  ExerciseInput,
  'instructions' | 'mistakes' | 'videoUrl' | 'equipment' | 'primaryMuscle'
>;
export type StudentDashboard = {
  today: string;
  resume?: { versionId: string; dayId: string; title: string; running: boolean } | null;
  membership: {
    status: Membership['status'];
    resumeDate?: string | null;
    through: string | null;
    started: string | null;
    kind: Term['kind'] | null;
    remaining: number;
    total: number;
  };
  payment: { status: PaymentStatus; reason: string; free: boolean; extended: boolean } | null;
  notices: { id: string; message: string; createdAt: string; type: string }[];
  active: {
    id: string;
    title: string;
    number: number;
    day: (Pick<TrainingDay, 'title' | 'date' | 'isRest'> & { count: number; index: number }) | null;
  } | null;
  locked: boolean;
  offlineUntil: number;
};
export const preferenceSchema = z.strictObject({ push: z.boolean(), sms: z.boolean() });
export type Preferences = z.infer<typeof preferenceSchema> & {
  publicKey: string | null;
  subscribed: boolean;
};
