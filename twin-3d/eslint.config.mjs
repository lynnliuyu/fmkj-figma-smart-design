import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import tseslint from 'typescript-eslint'

/**
 * 轻量语义 ESLint 配置（对齐主仓 eslint.config.mjs）：
 * 只启用真实语义 bug、TypeScript 明显错误与 React Hooks 规则，不做风格格式化约束。
 */
export default tseslint.config(
  {
    ignores: ['dist/**', 'dist-ha-card/**', 'node_modules/**', 'public/**', 'vite.config.ts', 'vite.ha-card.config.ts', 'scripts/**'],
  },
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['{src,tests}/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',

      // tsconfig.json 已严格开启 noUnusedLocals / noUnusedParameters，仅在 ESLint 关闭格式/冗余噪音规则
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-empty-object-type': 'off',
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/ban-ts-comment': 'off',
      'no-empty': 'off',
      'no-useless-escape': 'off',
      'no-control-regex': 'off',
      'no-irregular-whitespace': 'off',
      'no-useless-assignment': 'off',
      'no-constant-binary-expression': 'off',
      'no-self-assign': 'off',
      'no-sparse-arrays': 'off',
      'no-fallthrough': 'off',
      'no-unused-private-class-members': 'off',
      'prefer-const': 'off',
      'no-undef': 'off',
    },
  },
)
