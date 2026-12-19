import type { Config } from "tailwindcss";

/** `rgb(var(--x) / <alpha-value>)` so every token supports `/alpha` modifiers. */
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  darkMode: "class",
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        // Hum tokens under the Ledger names (see globals.css and docs/design/ledger.md).
        background: v("bg"),
        surface: v("surface"),
        sunk: v("sunk"),
        ink: {
          DEFAULT: v("ink"),
          2: v("ink-2"),
          3: v("ink-3"),
        },
        rule: {
          DEFAULT: v("rule"),
          2: v("rule-2"),
        },
        // Boundary of form controls (inputs, selects, chips): >= 3:1 against the surface.
        "control-line": v("control-line"),
        overlay: v("overlay"),
        hover: v("hover"),
        bar: v("bar"),
        rail: {
          DEFAULT: v("rail"),
          active: v("rail-active"),
          line: v("rail-line"),
        },
        pocket: v("pocket"),
        // The Telegram brand mark (SourceMark); the one brand colour.
        telegram: v("telegram"),
        // `amber` keeps Tailwind's default 50–950 scale (deep-merged);
        // DEFAULT and `soft` are the Ledger pocket/owed tokens.
        amber: {
          DEFAULT: v("amber"),
          soft: v("amber-soft"),
        },
        success: {
          DEFAULT: v("success"),
          soft: v("success-soft"),
        },
        danger: {
          DEFAULT: v("danger"),
          soft: v("danger-soft"),
        },
        accent: {
          DEFAULT: v("accent"),
          ink: v("accent-ink"),
          hover: v("accent-hover"),
          soft: v("accent-soft"),
          line: v("accent-line"),
        },
        tint: {
          DEFAULT: "var(--tint)",
          2: "var(--tint-2)",
        },
        // Hum: pear (accent) is a fill only; blue carries links and the focus ring.
        link: v("link"),
        focus: v("focus"),
        fringe: v("fringe"),
        "paper-edge": v("paper-edge"),
        // Category hues: card-stock fills, their darker edge and the text that reads on them.
        cat: {
          blue: { DEFAULT: v("cat-blue"), edge: v("cat-blue-edge"), ink: v("cat-blue-ink") },
          coral: { DEFAULT: v("cat-coral"), edge: v("cat-coral-edge"), ink: v("cat-coral-ink") },
          mint: { DEFAULT: v("cat-mint"), edge: v("cat-mint-edge"), ink: v("cat-mint-ink") },
          pear: { DEFAULT: v("cat-pear"), edge: v("cat-pear-edge"), ink: v("cat-pear-ink") },
          sand: { DEFAULT: v("cat-sand"), edge: v("cat-sand-edge"), ink: v("cat-sand-ink") },
        },
      },
      fontFamily: {
        sans: ["Chillax", "ui-rounded", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
        mono: ["ui-monospace", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: {
        // Hum: round everywhere. 12px controls, 16px card stock (buttons), 20px panels, 24px cards and sheets.
        control: "12px",
        stock: "16px",
        panel: "20px",
        card: "24px",
      },
      // One curve and one short duration for every transition-* utility, so
      // call sites never repeat them (`ease-out` and `duration-140` are aliases).
      transitionDuration: {
        DEFAULT: "140ms",
        140: "140ms",
      },
      transitionTimingFunction: {
        DEFAULT: "cubic-bezier(0.22, 1, 0.36, 1)",
        out: "cubic-bezier(0.22, 1, 0.36, 1)",
      },
      boxShadow: {
        // Rules, not shadows: only floating layers (menus, dialogs) and the
        // mobile Add button get one.
        elevated: "0 1px 2px rgb(18 22 28 / 0.05), 0 12px 32px -12px rgb(18 22 28 / 0.22)",
        fab: "0 6px 16px -6px rgb(18 22 28 / 0.35)",
        // The active rail row in light: a card step lifted by a hairline shadow.
        lift: "0 1px 2px rgb(18 22 28 / 0.06), 0 0 0 1px rgb(18 22 28 / 0.06)",
      },
    },
  },
  plugins: [],
};
export default config;
