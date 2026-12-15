// source: {{source}}
// A module is a folder of src/ and its index is its interface: from outside a
// module, only its index is imported. The sources live in src/ and the tests in
// tests/. Add the arrows between this program's modules below these rules.
const rule = (name, from, to) => ({ name, severity: 'error', from, to })

module.exports = {
  forbidden: [
    rule('no-cycles', {}, { circular: true }),
    rule(
      'only-the-interface-of-another-module',
      { path: '^src/([^/]+)/' },
      {
        path: '^src/[^/]+/',
        pathNot: ['^src/$1/', '^src/[^/]+/index\\.tsx?$'],
      },
    ),
    rule(
      'only-the-interface-of-a-module-from-outside',
      { pathNot: '^src/[^/]+/' },
      { path: '^src/[^/]+/', pathNot: '^src/[^/]+/index\\.tsx?$' },
    ),
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
  },
}
