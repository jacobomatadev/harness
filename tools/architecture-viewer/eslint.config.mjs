import tseslint from 'typescript-eslint'

const BOOLEANS = ['variable', 'parameter', 'classProperty', 'typeProperty']
const booleansAreQuestions = {
  selector: BOOLEANS,
  types: ['boolean'],
  format: ['PascalCase'],
  prefix: ['is', 'has', 'can', 'with'],
}
const whatALibraryNamed = {
  selector: ['variable', 'parameter'],
  types: ['boolean'],
  modifiers: ['destructured'],
  format: null,
}

export default tseslint.config(
  { ignores: ['structure/document.ts'] },
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: { noInlineConfig: true },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/no-shadow': 'error',
      '@typescript-eslint/naming-convention': [
        'error',
        booleansAreQuestions,
        whatALibraryNamed,
      ],
      complexity: ['error', 10],
    },
  },
)
