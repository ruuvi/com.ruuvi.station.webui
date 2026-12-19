import reactPlugin from "@eslint-react/eslint-plugin";
import js from "@eslint/js";
import globals from "globals";

export default [
    js.configs.recommended,
    {
        files: ["src/**/*.{js,jsx}"],
        plugins: {
            "@eslint-react": reactPlugin,
        },
        languageOptions: {
            ecmaVersion: "latest",
            sourceType: "module",
            parserOptions: {
                ecmaFeatures: { jsx: true },
            },
            globals: {
                ...globals.browser,
                ...globals.es2021,
            },
        },
        rules: {
            // React
            "@eslint-react/dom-no-unsafe-target-blank": "warn",
            "@eslint-react/dom-no-render": "warn",
            "@eslint-react/dom-no-hydrate": "warn",
            "@eslint-react/dom-no-find-dom-node": "warn",
            "@eslint-react/no-component-will-mount": "warn",
            "@eslint-react/no-component-will-receive-props": "warn",
            "@eslint-react/no-component-will-update": "warn",

            // Hooks
            "@eslint-react/rules-of-hooks": "error",
            "@eslint-react/exhaustive-deps": "warn",

            // General quality
            "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
            "no-console": "warn",
            "eqeqeq": ["warn", "smart"],
            "no-debugger": "error",
            "no-duplicate-imports": "error",
        },
    },
    {
        ignores: ["build/**", "node_modules/**", "public/**"],
    },
];
