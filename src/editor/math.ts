type Katex = typeof import('katex').default;

let engine: Katex | undefined;
let loading: Promise<Katex> | undefined;

/** The engine is only loaded for notes with formulas. */
export function loadMath(): Promise<Katex> {
  return loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')]).then(([module]) => engine = module.default, failure => { loading = undefined; throw failure; });
}

/** The drawn formula, or null when the source cannot be drawn. `mathml` stands on its own, without fonts or styles. */
export function drawMath(latex: string, display: boolean, output: 'htmlAndMathml' | 'mathml' = 'htmlAndMathml'): string | null {
  if (!engine || !latex.trim()) return null;
  try { return engine.renderToString(latex, { displayMode: display, output, throwOnError: true, strict: 'ignore', trust: false, maxSize: 20, maxExpand: 500 }); }
  catch { return null; }
}
