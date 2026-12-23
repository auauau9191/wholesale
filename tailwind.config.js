import animate from "tailwindcss-animate";

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ["class"],
  content: ["./index.html", "./src/**/*.{ts,tsx,js,jsx}"],
  theme: {
    extend: {
      opacity: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [i, `${i / 100}`])),
      borderRadius: {
        sheet: "0",
        card: "0",
        control: "0",
        lg: "var(--radius)",
        md: "0",
        sm: "0",
      },
      colors: {
        ground: "#eef0f0",
        surface: "#dedcd5",
        paper: "#f8f7f3",
        ink: {
          DEFAULT: "#15130f",
          soft: "#3a3024",
        },
        frame: "#c6a06d",
        sheet: "#ffffff",
        "sheet-edge": "#9e998d",
        app: {
          ink: "#15130f",
          soft: "#3a3024",
          meta: "#47423b",
        },
        data: "#604010",
        alert: "#b42318",
        edge: "#b9b6af",
        rule: "#dddbd5",
        control: "#746f66",
        pill: {
          green: "#e2eee7",
          "green-ink": "#214432",
          amber: "#fff0c6",
          "amber-ink": "#5c3800",
          grey: "#dddbd5",
          "grey-ink": "#302c28",
        },
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        chart: {
          1: "hsl(var(--chart-1))",
          2: "hsl(var(--chart-2))",
          3: "hsl(var(--chart-3))",
          4: "hsl(var(--chart-4))",
          5: "hsl(var(--chart-5))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          "primary-foreground": "hsl(var(--sidebar-primary-foreground))",
          accent: "hsl(var(--sidebar-accent))",
          "accent-foreground": "hsl(var(--sidebar-accent-foreground))",
          border: "hsl(var(--sidebar-border))",
          ring: "hsl(var(--sidebar-ring))",
        },
      },
      fontFamily: {
        heading: ["var(--font-heading)"],
        body: ["var(--font-body)"],
        display: ["var(--font-display)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        label: ["14px", { lineHeight: "19px" }],
        body: ["16px", { lineHeight: "22px" }],
        lead: ["20px", { lineHeight: "26px" }],
        title: ["30px", { lineHeight: "34px" }],
        section: ["30px", { lineHeight: "36px" }],
        display: ["64px", { lineHeight: "66px" }],
        giant: ["clamp(52px, 10.5vw, 128px)", { lineHeight: "0.94" }],
      },
      keyframes: {
        "accordion-down": { from: { height: "0" }, to: { height: "var(--radix-accordion-content-height)" } },
        "accordion-up": { from: { height: "var(--radix-accordion-content-height)" }, to: { height: "0" } },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [animate],
}
