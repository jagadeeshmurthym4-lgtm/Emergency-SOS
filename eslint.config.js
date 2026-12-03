import js from "@eslint/js";
import babelParser from "@babel/eslint-parser";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

const sourceFiles = ["**/*.{js,jsx,ts,tsx}"];

export default [
  {
    ignores: ["dist/**", "coverage/**", "node_modules/**"],
  },
  js.configs.recommended,
  {
    files: sourceFiles,
    languageOptions: {
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        sourceType: "module",
        ecmaVersion: "latest",
        babelOptions: {
          parserOpts: {
            plugins: ["jsx", ["typescript", { isTSX: true }]],
          },
        },
      },
    },
  },
  // Babel parses TypeScript syntax but cannot resolve TypeScript identifiers.
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      "no-undef": "off",
      "no-unused-vars": "off",
    },
  },
  {
    files: ["src/**/*.{js,jsx,ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
    },
  },
  {
    files: ["api/**/*.{js,jsx,ts,tsx}", "vite.config.ts", "eslint.config.js"],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    files: ["api/sos/contacts.ts", "api/sos/test-sms.ts"],
    rules: {
      "no-control-regex": "off",
    },
  },
  // These effects intentionally synchronize local form/demo state from props.
  {
    files: ["src/screens/Bystander.tsx", "src/screens/Dashboard.tsx"],
    rules: {
      "react-hooks/set-state-in-effect": "off",
    },
  },
  // The timeline module intentionally exports formatting helpers with its component.
  {
    files: ["src/components/EventTimeline.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
];
