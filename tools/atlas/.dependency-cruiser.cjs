const rule = (name, from, to) => ({ name, severity: 'error', from, to })

module.exports = {
  forbidden: [
    rule('no-cycles', {}, { circular: true }),
    rule(
      'the-page-never-runs-the-reader',
      { path: '^page/' },
      { path: '^structure/typescript\\.mts$' },
    ),
    rule(
      'the-reader-knows-nothing-of-the-page',
      { path: '^structure/' },
      { path: '^page/' },
    ),
    rule(
      'nothing-imports-the-composition-root',
      {},
      { path: '^page/main\\.ts$' },
    ),
  ],
  options: {
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: { path: 'node_modules' },
  },
}
