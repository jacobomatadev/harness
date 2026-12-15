// source: {{source}}
{{eslint_base_import}}
import tseslint from 'typescript-eslint'

const standards = {
  rules: {
    'no-comments': {
      meta: {
        messages: {
          comment:
            'No comments. Say it in the code (a better name, an extracted function, a type); the why of a decision lives in its ADR.',
        },
        schema: [],
      },
      create: (context) => ({
        Program() {
          for (const comment of context.sourceCode.getAllComments()) {
            context.report({ loc: comment.loc, messageId: 'comment' })
          }
        },
      }),
    },
  },
}

const environmentRead = {
  selector: "MemberExpression[object.name='process'][property.name='env']",
  message:
    'Only the composition root (src/main.ts) reads the environment: take the value as a parameter.',
}

const codeInAnIndex = {
  selector:
    'Program > :not(ExportNamedDeclaration[source], ExportAllDeclaration)',
  message:
    'An index is the interface of its module and only re-exports: put the code in a file named after its concept.',
}

const BOOLEANS = ['variable', 'parameter', 'classProperty', 'typeProperty']
const booleansAreQuestions = {
  selector: BOOLEANS,
  types: ['boolean'],
  format: ['PascalCase'],
  prefix: ['is', 'has', 'can'],
}
// A value taken apart keeps the name its owner gave it.
const whatALibraryNamed = {
  selector: ['variable', 'parameter'],
  types: ['boolean'],
  modifiers: ['destructured'],
  format: null,
}

export default tseslint.config(
{{eslint_base}}
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    // Nothing is suppressed: a rule that gets in the way is fixed in the code
    // or removed here for everyone.
    linterOptions: { noInlineConfig: true },
    plugins: { standards },
    rules: {
      'standards/no-comments': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // One word names one thing: an inner name never hides an outer one.
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/naming-convention': [
        'error',
        booleansAreQuestions,
        whatALibraryNamed,
      ],
      'no-restricted-syntax': ['error', environmentRead],
    },
  },
  {
    files: ['src/main.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },
  {
    files: ['src/*/index.ts'],
    rules: {
      'no-restricted-syntax': ['error', environmentRead, codeInAnIndex],
    },
  },
)
