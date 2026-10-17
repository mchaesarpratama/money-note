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
      keyframes: {
        "fade-in": {
          "0%": { opacity: "0" },
          "100%": { opacity: "1" },
        },
        "fade-in-up": {
          "0%": { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        "sheet-up": {
          "0%": { opacity: "0", transform: "translateY(24px) scale(0.98)" },
          "100%": { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "modal-pop": {
          "0%": { opacity: "0", transform: "scale(0.96)" },
          "100%": { opacity: "1", transform: "scale(1)" },
        },
        "toast-slide": {
          "0%": { opacity: "0", transform: "translate(-50%, 12px) scale(0.96)" },
          "100%": { opacity: "1", transform: "translate(-50%, 0) scale(1)" },
        },
        "scan-beam": {
          "0%": { top: "0%" },
          "50%": { top: "100%" },
          "100%": { top: "0%" },
        },
        "pulse-subtle": {
          "0%, 100%": { opacity: "1" },
          "50%": { opacity: "0.6" },
        },
      },
      animation: {
        "fade-in": "fade-in 180ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "fade-in-up": "fade-in-up 220ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "sheet-up": "sheet-up 260ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "modal-pop": "modal-pop 200ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "toast-slide": "toast-slide 220ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
        "scan-beam": "scan-beam 2.2s ease-in-out infinite",
        "pulse-subtle": "pulse-subtle 2s ease-in-out infinite",
      },
    },
  },
  plugins: [],
};

export default config;
