import hooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

// Rules that find bugs, not style: a promise nobody waits for, a broken React hook, a comparison that is always true.
export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "**/*.{js,mjs,cjs}", "client/vite.config.ts", "server/prisma/**", "server/vitest.config.ts"] },
  {
    files: ["{server,client}/src/**/*.{ts,tsx}"],
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    plugins: { "@typescript-eslint": tseslint.plugin, "react-hooks": hooks },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true }],
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
      "no-constant-condition": "error",
      "no-constant-binary-expression": "error",
      "no-self-compare": "error",
      "no-unsafe-finally": "error",
      "no-dupe-else-if": "error",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
);
