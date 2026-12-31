import { makeEdges } from '../../../src/dot/edges';
import { parseEffectsFromText } from '../../../src/scan/effects';

// The example in #42 repeats effect1$. Check both that input and distinct property names.
test.each(['effect1$', 'effect2$'])('keeps callback edges separate when the second effect is %s', async second => {
  const src = `
    class LoadingStateEffects {
      private do = (callback: () => Action) => map(() => callback());

      effect1$ = createEffect(() => this.actions$.pipe(ofType(action1), this.do(dispatchAction2)));
      ${second} = createEffect(() => this.actions$.pipe(ofType(action3), this.do(dispatchAction4)));
    }
    function dispatchAction2() {
      function unused() { return action4(); }
      return action2();
    }
    function dispatchAction4() { return action4(); }
  `;
  const { mapping } = await parseEffectsFromText(src);
  const edges = makeEdges({ allActions: [], fromComponents: {}, fromReducers: {}, fromEffects: mapping });
  expect(edges.filter(edge => edge.includes(' -> action'))).toEqual(['action1 -> action2', 'action3 -> action4']);
});

test('only follows the callback invoked by the current class operator and preserves its payload', async () => {
  const { mapping, loaded } = await parseEffectsFromText(`
    class Other { private run = (first, second) => map(() => first()); }
    class E {
      effect$ = createEffect(() => this.actions$.pipe(ofType(start), this.run(unused, selected)));
      private run(first, second) { return map(() => second()); }
    }
    function unused() { return wrong(); }
    const selected = () => actions.done({ next: followUp() });
  `);
  expect(mapping.effect$.output).toContain('done');
  expect(mapping.effect$.output).not.toContain('wrong');
  expect(loaded).toEqual([{ name: 'done', payloadActions: ['followUp'] }]);
});

test('respects shadowed names and ignores unrelated callbacks', async () => {
  const { mapping } = await parseEffectsFromText(`
    function choose() { return wrong(); }
    class E {
      private run = cb => map(() => cb());
      private shadow = cb => map(({ cb }) => cb());
      effect$ = createEffect(() => {
        const choose = () => right();
        return this.actions$.pipe(ofType(start), this.run(choose));
      });
      other$ = createEffect(() => this.actions$.pipe(ofType(other), this.shadow(choose), service.run(choose)));
    }
  `);
  expect(mapping.effect$.output).toContain('right');
  expect(mapping.effect$.output).not.toContain('wrong');
  expect(mapping.other$.output).not.toContain('wrong');
});

test('detects ofType inputs and map output actions', async () => {
  const src = `
    class X {
      some$ = createEffect(() => this.actions$.pipe(ofType(loadItems), map(() => itemsLoaded())));
    }
  `;
  const res = await parseEffectsFromText(src);
  const mapping = res.mapping as Record<string, { input: string[]; output: string[] }>;
  const loaded = res.loaded as Array<{ name: string; payloadActions: string[] }>;
  expect(mapping.some$).toBeDefined();
  expect(mapping.some$.input).toContain('loadItems');
  expect(mapping.some$.output).toContain('itemsLoaded');
  expect(loaded.length).toBe(0);
});

test('extracts payload actions from object literal in map handler', async () => {
  const src = `
    class Y {
      a$ = createEffect(() => this.actions$.pipe(ofType(aIn), mergeMap(() => someAction({ payload: nestedAction() }))));
    }
  `;
  const res = await parseEffectsFromText(src);
  const mapping = res.mapping as Record<string, { input: string[]; output: string[] }>;
  const loaded = res.loaded as Array<{ name: string; payloadActions: string[] }>;
  expect(mapping.a$).toBeDefined();
  expect(mapping.a$.output).toContain('someAction');
  expect(
    loaded.some(
      (l: { name: string; payloadActions: string[] }) =>
        l.name === 'someAction' && l.payloadActions.includes('nestedAction'),
    ),
  ).toBeTruthy();
});

test('handles store.dispatch with object-literal payloads and identifier dispatch', async () => {
  const src = `
    class Z {
      z$ = createEffect(() => this.actions$.pipe(ofType(zIn), map(() => { this.store.dispatch(otherAction({ a: nested()})); return another(); })))
    }
  `;
  const res = await parseEffectsFromText(src);
  const mapping = res.mapping as Record<string, { input: string[]; output: string[] }>;
  const loaded = res.loaded as Array<{ name: string; payloadActions: string[] }>;
  expect(mapping.z$).toBeDefined();
  expect(mapping.z$.output).toContain('otherAction');
  expect(
    loaded.some(
      (l: { name: string; payloadActions: string[] }) =>
        l.name === 'otherAction' && l.payloadActions.includes('nested'),
    ),
  ).toBeTruthy();
});

test('array literal of actions is parsed and payloads extracted', async () => {
  const src = `
    class A {
      a$ = createEffect(() => this.actions$.pipe(ofType(aIn), map(() => [one({ p: p1() }), two(), three({ q: q1() })])));
    }
  `;
  const res = await parseEffectsFromText(src);
  const mapping = res.mapping as Record<string, { input: string[]; output: string[] }>;
  const loaded = res.loaded as Array<{ name: string; payloadActions: string[] }>;
  expect(mapping.a$).toBeDefined();
  expect(mapping.a$.output).toEqual(expect.arrayContaining(['one', 'two', 'three']));
  expect(
    loaded.some((l: { name: string; payloadActions: string[] }) => l.name === 'one' && l.payloadActions.includes('p1')),
  ).toBeTruthy();
  expect(
    loaded.some(
      (l: { name: string; payloadActions: string[] }) => l.name === 'three' && l.payloadActions.includes('q1'),
    ),
  ).toBeTruthy();
});
