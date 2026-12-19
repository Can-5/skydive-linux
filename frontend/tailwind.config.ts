import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#060809",
          900: "#0a0e11",
          850: "#0d1216",
          800: "#11171d",
          700: "#182027",
          600: "#212b34",
        },
        signal: {
          DEFAULT: "#f5a524",
          dim: "#b97a12",
        },
      },
      fontFamily: {
        sans: ["Cantarell", "Noto Sans", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "DejaVu Sans Mono", "ui-monospace", "monospace"],
      },
      boxShadow: {
        cockpit: "0 18px 50px -18px rgba(0,0,0,0.75)",
        glow: "0 0 0 1px rgba(245,165,36,0.35), 0 8px 30px -10px rgba(245,165,36,0.35)",
      },
      animation: {
        "fade-up": "fadeUp 0.45s cubic-bezier(0.22,1,0.36,1) both",
        "modal-in": "modalIn 0.28s cubic-bezier(0.22,1,0.36,1) both",
        "pulse-dot": "pulseDot 2s ease-in-out infinite",
      },
      keyframes: {
        fadeUp: {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        modalIn: {
          from: { opacity: "0", transform: "scale(0.97)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        pulseDot: {
          "0%,100%": { boxShadow: "0 0 0 0 rgba(52,211,153,0.45)" },
          "50%": { boxShadow: "0 0 0 6px rgba(52,211,153,0)" },
        },
      },
    },
  },
  plugins: [],
};

export default config;
