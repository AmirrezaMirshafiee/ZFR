import { exerciseSchema, normalizeSearch } from '@zfr/shared';
import { families, publishers } from './catalog-data.js';
import { ExerciseModel } from './models.js';

export function exerciseCatalog() {
  const keys = new Set<string>();
  const names = new Set<string>();
  return families.flatMap(([purpose, primaryMuscle, instructions, mistakes, variations]) =>
    variations.map(([source, slug, nameFa, nameEn, equipment, difficulty]) => {
      const catalogId = source + ':' + slug;
      if (!/^[a-z0-9-]+$/.test(slug) || keys.has(catalogId) || names.has(normalizeSearch(nameFa)))
        throw new Error('Invalid or duplicate exercise: ' + catalogId);
      keys.add(catalogId);
      names.add(normalizeSearch(nameFa));
      const videoUrl = publishers[source] + slug + (source === 'wtg' ? '/' : '');
      const exercise = exerciseSchema.parse({
        nameFa,
        nameEn,
        equipment,
        primaryMuscle,
        purpose,
        difficulty,
        instructions,
        mistakes,
        videoUrl,
      });
      return { ...exercise, catalogId, searchName: normalizeSearch(nameFa + ' ' + nameEn) };
    }),
  );
}

// Only add missing rows. An archived or renamed entry still belongs to the coach.
export async function seedExercises() {
  const catalog = exerciseCatalog();
  const existing = await ExerciseModel.find({}, 'catalogId nameFa').lean();
  const keys = new Set(existing.map((row) => row.catalogId));
  const names = new Set(existing.map((row) => normalizeSearch(row.nameFa ?? '')));
  const missing = catalog.filter(
    (ex) => !keys.has(ex.catalogId) && !names.has(normalizeSearch(ex.nameFa)),
  );
  if (!missing.length) return { total: catalog.length, added: 0 };
  const now = new Date();
  const result = await ExerciseModel.bulkWrite(
    missing.map((ex) => ({
      updateOne: {
        filter: { catalogId: ex.catalogId },
        update: {
          $setOnInsert: { ...ex, createdAt: now, updatedAt: now, revision: 0, archivedAt: null },
        },
        timestamps: false,
        upsert: true,
      },
    })),
  );
  return { total: catalog.length, added: result.upsertedCount };
}
