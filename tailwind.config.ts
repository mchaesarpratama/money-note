import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./lib/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: "#F8F9F6",
          card: "#FFFFFF",
          subtle: "#EEF1EC",
          border: "#D8E0D9",
        },
        ink: {
          DEFAULT: "#111C18",
          muted: "#4A5953",
          faint: "#7A8B84",
        },
        stamp: {
          DEFAULT: "#0D6E52",
          hover: "#09543E",
          light: "#E3F2EC",
          amber: "#C86D14",
          amberLight: "#FDF3E7",
          red: "#B91C1C",
          redLight: "#FDECEC",
        },
      },
      fontFamily: {
        sans: ["var(--font-jakarta)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
