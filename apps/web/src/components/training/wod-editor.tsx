'use client';
import { useState } from 'react';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { wodLabels, wodSummary, wodBlockSchema, type WodBlock } from '@zfr/shared';
import { Button } from '../ui/button';
import { Field, SelectField } from '../ui/field';

import { panelApi, resource as queryResource } from '@/store/data';
import { Pagination } from '../ui/list-controls';
import { useSearchTerm, LoadState } from './common';

type Format = WodBlock['format'];
function newBlock(format: Format): WodBlock {
  const base = { id: crypto.randomUUID(), title: wodLabels[format], note: '', items: [] };
  switch (format) {
    case 'amrap':
      return { ...base, format, durationSec: 600 };
    case 'emom':
      return { ...base, format, durationSec: 600, intervalSec: 60 };
    case 'tabata':
      return { ...base, format, rounds: 8, workSec: 20, restSec: 10 };
    case 'for_time':
      return { ...base, format, rounds: 3, timeCapSec: null };
    case 'rounds':
      return { ...base, format, rounds: 3, restBetweenRoundsSec: 60 };
  }
}
function moved<T>(items: T[], index: number, offset: number): T[] {
  const next = [...items],
    target = index + offset;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}
function MovementPicker({
  block,
  onChange,
}: {
  block: WodBlock;
  onChange: (block: WodBlock) => void;
}) {
  const [q, setQ] = useState(''),
    [page, setPage] = useState(1),
    [selected, setSelected] = useState('');
  const term = useSearchTerm(q);
  const resource = queryResource(panelApi.useExercisesQuery({ q: term, page }));
  return (
    <div className="wod-picker">
      <Field
        label="جست‌وجوی حرکت WOD"
        value={q}
        maxLength={80}
        onChange={(e) => {
          setPage(1);
          setQ(e.target.value);
          setSelected('');
        }}
      />
      <SelectField
        disabled={term !== q.trim() || !resource.data}
        label="حرکت WOD"
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
      >
        <option value="">انتخاب حرکت از بانک…</option>
        {resource.data?.items.map((ex) => (
          <option key={ex.id} value={ex.id}>
            {ex.nameFa}
          </option>
        ))}
      </SelectField>
      <Pagination
        list={{
          go: (p) => {
            setSelected('');
            setPage(p);
          },
        }}
        data={resource.data}
        busy={resource.loading || term !== q.trim()}
      />
      {!resource.data && <LoadState error={resource.error} reload={resource.reload} />}
      <Button
        variant="secondary"
        disabled={term !== q.trim() || !selected || !resource.data || block.items.length >= 20}
        onClick={() => {
          const ex = resource.data?.items.find((i) => i.id === selected);
          if (!ex) return;
          onChange({
            ...block,
            items: [
              ...block.items,
              {
                id: crypto.randomUUID(),
                exerciseId: ex.id,
                nameSnapshot: ex.nameFa,
                sets: 1,
                reps: '10',
                weight: '',
                restSec: 0,
                tempo: '',
                note: '',
                mediaIds: ex.mediaIds,
              },
            ],
          });
        }}
      >
        افزودن حرکت به WOD
      </Button>
    </div>
  );
}
export function WodEditor({
  blocks,
  onChange,
}: {
  blocks: WodBlock[];
  onChange: (blocks: WodBlock[]) => void;
}) {
  const [format, setFormat] = useState<Format>('amrap');
  const update = (block: WodBlock) => onChange(blocks.map((b) => (b.id === block.id ? block : b)));
  return (
    <div className="wod-editor">
      <h3>بخش‌های کراس‌فیت (WOD)</h3>
      <p className="muted">
        چند قالب را به ترتیب دلخواه ترکیب کنید. مقدار حرکت می‌تواند تکرار، متر یا کالری باشد.
      </p>
      {blocks.map((block, index) => {
        const numeric = (
          key: string,
          label: string,
          value: number | null,
          min: number,
          max: number,
          optional = false,
        ) => (
          <Field
            key={key}
            name={`wod-${block.id}-${key}`}
            label={label}
            type="number"
            min={min}
            max={max}
            step={1}
            required={!optional}
            value={value ?? ''}
            onChange={(e) =>
              update({
                ...block,
                [key]: e.target.value === '' && optional ? null : e.target.valueAsNumber,
              } as WodBlock)
            }
          />
        );
        return (
          <section
            className="wod-block"
            key={block.id}
            aria-label={`بخش ${index + 1} ${wodLabels[block.format]}`}
          >
            <div className="item-heading">
              <b dir="ltr">{wodLabels[block.format]}</b>
              <Button
                size="icon"
                variant="ghost"
                aria-label="بخش قبلی"
                disabled={index === 0}
                onClick={() => onChange(moved(blocks, index, -1))}
              >
                <ArrowUp size={18} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="بخش بعدی"
                disabled={index === blocks.length - 1}
                onClick={() => onChange(moved(blocks, index, 1))}
              >
                <ArrowDown size={18} />
              </Button>
              <Button
                size="icon"
                variant="ghost"
                aria-label="حذف بخش WOD"
                onClick={() => {
                  if (!block.items.length || window.confirm('این بخش و حرکت‌های آن حذف شود؟'))
                    onChange(blocks.filter((b) => b.id !== block.id));
                }}
              >
                <Trash2 size={18} />
              </Button>
            </div>
            <div className="form-grid">
              <Field
                name={`wod-${block.id}-title`}
                label="عنوان بخش"
                required
                maxLength={120}
                value={block.title}
                onChange={(e) => update({ ...block, title: e.target.value })}
              />
              {(block.format === 'amrap' || block.format === 'emom') &&
                numeric('durationSec', 'مدت کل (ثانیه)', block.durationSec, 1, 7200)}
              {block.format === 'emom' &&
                numeric('intervalSec', 'فاصله شروع (ثانیه)', block.intervalSec, 10, 600)}
              {'rounds' in block && numeric('rounds', 'تعداد راند', block.rounds, 1, 100)}
              {block.format === 'tabata' && (
                <>
                  {numeric('workSec', 'زمان کار (ثانیه)', block.workSec, 5, 600)}
                  {numeric('restSec', 'زمان استراحت (ثانیه)', block.restSec, 0, 600)}
                </>
              )}
              {block.format === 'for_time' &&
                numeric('timeCapSec', 'سقف زمان (ثانیه، اختیاری)', block.timeCapSec, 1, 7200, true)}
              {block.format === 'rounds' &&
                numeric(
                  'restBetweenRoundsSec',
                  'استراحت بین راندها (ثانیه)',
                  block.restBetweenRoundsSec,
                  0,
                  1800,
                )}
              <Field
                name={`wod-${block.id}-note`}
                label="توضیح بخش"
                maxLength={1000}
                value={block.note}
                onChange={(e) => update({ ...block, note: e.target.value })}
              />
            </div>
            {wodBlockSchema.safeParse(block).success && (
              <p className="muted">{wodSummary(block)}</p>
            )}
            {block.items.map((item, itemIndex) => (
              <div className="wod-movement" key={item.id}>
                <div className="item-heading">
                  <b>{item.nameSnapshot}</b>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="حرکت قبلی WOD"
                    disabled={itemIndex === 0}
                    onClick={() => update({ ...block, items: moved(block.items, itemIndex, -1) })}
                  >
                    <ArrowUp size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="حرکت بعدی WOD"
                    disabled={itemIndex === block.items.length - 1}
                    onClick={() => update({ ...block, items: moved(block.items, itemIndex, 1) })}
                  >
                    <ArrowDown size={16} />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label="حذف حرکت WOD"
                    onClick={() =>
                      update({ ...block, items: block.items.filter((i) => i.id !== item.id) })
                    }
                  >
                    <Trash2 size={16} />
                  </Button>
                </div>
                <div className="form-grid">
                  {(
                    [
                      ['reps', 'تکرار / مسافت / کالری', 80],
                      ['weight', 'وزنه / مقیاس', 80],
                      ['note', 'توضیح حرکت WOD', 1000],
                    ] as const
                  ).map(([key, label, maxLength]) => (
                    <Field
                      key={key}
                      name={`wod-item-${item.id}-${key}`}
                      label={label}
                      required={key === 'reps'}
                      maxLength={maxLength}
                      value={item[key]}
                      onChange={(e) =>
                        update({
                          ...block,
                          items: block.items.map((i) =>
                            i.id === item.id ? { ...i, [key]: e.target.value } : i,
                          ),
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            ))}
            {!block.items.length && (
              <p className="muted">برای انتشار، حداقل یک حرکت به این بخش اضافه کنید.</p>
            )}
            <MovementPicker block={block} onChange={update} />
          </section>
        );
      })}
      <div className="form-grid">
        <SelectField
          label="قالب بخش تازه"
          value={format}
          onChange={(e) => setFormat(e.target.value as Format)}
        >
          {Object.entries(wodLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </SelectField>
        <Button
          variant="secondary"
          disabled={blocks.length >= 12}
          onClick={() => onChange([...blocks, newBlock(format)])}
        >
          افزودن بخش WOD
        </Button>
      </div>
    </div>
  );
}
