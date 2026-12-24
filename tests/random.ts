/** Raise this for a longer search, for example MEDKIT_RANDOM_RUNS=5000. */
export const runs = Number(process.env.MEDKIT_RANDOM_RUNS ?? 60);
if (!Number.isInteger(runs) || runs < 1)
  throw new Error('Set MEDKIT_RANDOM_RUNS to a whole number above zero.');

/** A small seeded generator (mulberry32), so a failing run can be repeated. */
export function seeded(seed: number) {
  let value = seed >>> 0;
  const next = () => {
    value = (value + 0x6d2b79f5) >>> 0;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const int = (limit: number) => Math.floor(next() * limit);
  return {
    int,
    chance: (share: number) => next() < share,
    pick: <T>(items: readonly T[]): T => items[int(items.length)]!,
  };
}
export type Random = ReturnType<typeof seeded>;

/** Removes steps while the run still fails, so the report shows only what matters. */
export async function shortest<T>(
  steps: T[],
  fails: (steps: T[]) => Promise<unknown> | unknown,
): Promise<T[]> {
  let current = steps;
  for (let size = Math.ceil(steps.length / 2); size >= 1;) {
    let removed = false;
    for (let start = 0; start < current.length;) {
      const fewer = current.toSpliced(start, size);
      if (await fails(fewer)) {
        current = fewer;
        removed = true;
      } else start += size;
    }
    if (size > 1) size = Math.floor(size / 2);
    else if (!removed) break;
  }
  return current;
}

/** Runs many random step lists and reports the first failure with its shortest steps. */
export async function check<T>(
  options: { runs: number; seed: number; steps(random: Random): T[] },
  run: (steps: T[]) => Promise<void> | void,
) {
  const failure = async (steps: T[]) => {
    try {
      await run(steps);
      return null;
    } catch (error) {
      return error as Error;
    }
  };
  for (let index = 0; index < options.runs; index++) {
    const seed = options.seed + index;
    const steps = options.steps(seeded(seed));
    if (!(await failure(steps))) continue;
    const few = await shortest(steps, failure);
    const error = (await failure(few))!;
    error.message = `Seed ${seed}: ${error.message}\nSteps:\n${few.map((step) => JSON.stringify(step)).join('\n')}`;
    throw error;
  }
}
