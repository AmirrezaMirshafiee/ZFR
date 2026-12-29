import { Router } from 'express';
import { z } from 'zod';
import { objectIdSchema } from '@zfr/shared';
import { Session, User } from '../../core/models.js';
import { AppError } from '../../core/errors.js';
import { listQuery, order, pageResult, search } from '../../core/list.js';
import { csrf, requireRole, principal } from '../../core/security.js';
import { Notification } from '../training/models.js';
import { Delivery } from './delivery.js';

export function centerRouter() {
  const r = Router();
  const connections = new Map<string, number>();
  r.get('/unread-count', async (req, res) => {
    res.json({
      count: await Notification.countDocuments({ userId: principal(req).user.id, readAt: null }),
    });
  });
  r.post('/read-all', csrf, async (req, res) => {
    await Notification.updateMany(
      { userId: principal(req).user.id, readAt: null },
      { $set: { readAt: new Date() } },
    );
    res.sendStatus(204);
  });
  r.post('/:id/read', csrf, async (req, res) => {
    const filter = { _id: objectIdSchema.parse(req.params.id), userId: principal(req).user.id };
    const result = await Notification.updateOne(
      { ...filter, readAt: null },
      { $set: { readAt: new Date() } },
    );
    if (!result.matchedCount && !(await Notification.exists(filter)))
      throw new AppError(404, 'NOT_FOUND', 'اعلان پیدا نشد.');
    res.sendStatus(204);
  });
  r.get('/deliveries', requireRole('coach'), async (req, res) => {
    const q = listQuery.extend({ channel: z.enum(['sms', 'push']).optional() }).parse(req.query);
    const matching = q.q
      ? await Notification.distinct('_id', {
          userId: { $in: (await User.distinct('_id', search(q.q, 'name'))).map(String) },
        })
      : null;
    const filter = {
      status: 'failed' as const,
      ...(q.channel ? { channel: q.channel } : {}),
      ...(matching ? { notificationId: { $in: matching.map(String) } } : {}),
    };
    const [rows, total] = await Promise.all([
      Delivery.find(filter)
        .select('notificationId channel attempts updatedAt error')
        .sort(order(q.sort, 'channel', 'updatedAt'))
        .skip((q.page - 1) * 30)
        .limit(30)
        .lean(),
      Delivery.countDocuments(filter),
    ]);
    const notices = await Notification.find({ _id: { $in: rows.map((d) => d.notificationId) } })
      .select('userId type')
      .lean();
    const users = await User.find({ _id: { $in: notices.map((n) => n.userId) } })
      .select('name')
      .lean();
    const names = new Map(users.map((u) => [String(u._id), u.name]));
    const events = new Map(notices.map((n) => [String(n._id), n]));
    res.json(
      pageResult(
        rows.map((d) => {
          const event = events.get(String(d.notificationId));
          return {
            id: String(d._id),
            channel: d.channel,
            attempts: d.attempts,
            updatedAt: d.updatedAt,
            name: names.get(String(event?.userId)) || 'کاربر',
            type: event?.type || '',
            reason:
              d.error === 'OPERATOR_BLOCKED'
                ? 'مسدود شده توسط اپراتور (کد ۸)'
                : d.error === 'SMS_TEMPLATE_REQUIRED'
                  ? 'خط ارسال یا الگو تنظیم نشده است'
                  : d.error === 'DELIVERY_UNCONFIRMED'
                    ? 'نتیجه ارسال نامشخص است'
                    : 'تحویل تأیید نشد',
          };
        }),
        total,
        q.page,
      ),
    );
  });
  r.get('/stream', (req, res) => {
    const { sessionId, user, authVersion } = principal(req),
      userId = user.id;
    if ((connections.get(userId) ?? 0) >= 6)
      throw new AppError(429, 'RATE_LIMIT', 'تعداد اتصال‌ها بیش از حد مجاز است.');
    connections.set(userId, (connections.get(userId) ?? 0) + 1);
    let timeout: NodeJS.Timeout | undefined;
    let previous = '',
      elapsed = 0;
    res.on('close', () => {
      clearTimeout(timeout);
      const remaining = (connections.get(userId) ?? 1) - 1;
      if (remaining > 0) connections.set(userId, remaining);
      else connections.delete(userId);
    });
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    res.write('retry: 4000\n\n');
    async function send() {
      try {
        const [session, active] = await Promise.all([
          Session.exists({ _id: sessionId, userId, expiresAt: { $gt: new Date() } }),
          User.exists({
            _id: userId,
            authVersion,
            status: 'active',
            archivedAt: null,
            mustChangePassword: false,
            role: user.role,
          }),
        ]);
        if (!session || !active) {
          res.end('event: expired\ndata: {}\n\n');
          return;
        }
        const [count, latest] = await Promise.all([
          Notification.countDocuments({ userId, readAt: null }),
          Notification.findOne({ userId }).select('_id').sort({ createdAt: -1, _id: -1 }).lean(),
        ]);
        if (res.destroyed) return;
        const payload = JSON.stringify({ count, latest: latest ? String(latest._id) : null });
        if (payload !== previous) {
          res.write('data: ' + payload + '\n\n');
          previous = payload;
        } else if (elapsed % 3 === 0) res.write(': keep-alive\n\n');
        elapsed++;
        if (!res.destroyed) timeout = setTimeout(send, 5000);
      } catch {
        res.end();
      }
    }
    void send();
  });
  return r;
}
