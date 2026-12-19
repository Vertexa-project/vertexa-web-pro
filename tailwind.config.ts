import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

const config: Config = {
  // Quadro #3445: o tema é o data-theme do <html> (light | dark); dark: segue ele.
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      colors: {
        // Quadro #3445: paleta do Ernani (public/fonts/cores.css), com opacidade (bg-brand/15).
        "canvas": "rgb(var(--bg-rgb) / <alpha-value>)",
        "surface": "rgb(var(--surface-rgb) / <alpha-value>)",
        "surface-2": "rgb(var(--surface-2-rgb) / <alpha-value>)",
        "ink": "rgb(var(--text-rgb) / <alpha-value>)",
        "ink-muted": "rgb(var(--text-muted-rgb) / <alpha-value>)",
        "action": "rgb(var(--action-rgb) / <alpha-value>)",
        "on-action": "rgb(var(--on-action-rgb) / <alpha-value>)",
        "action-text": "rgb(var(--action-text-rgb) / <alpha-value>)",
        "brand": "rgb(var(--brand-rgb) / <alpha-value>)",
        "done": "rgb(var(--done-rgb) / <alpha-value>)",
        "done-fill": "rgb(var(--done-fill-rgb) / <alpha-value>)",
        "done-bg": "rgb(var(--done-bg-rgb) / <alpha-value>)",
        "water": "rgb(var(--water-rgb) / <alpha-value>)",
        "water-bg": "rgb(var(--water-bg-rgb) / <alpha-value>)",
        "diet": "rgb(var(--diet-rgb) / <alpha-value>)",
        "diet-fill": "rgb(var(--diet-fill-rgb) / <alpha-value>)",
        "diet-bg": "rgb(var(--diet-bg-rgb) / <alpha-value>)",
        "training": "rgb(var(--training-rgb) / <alpha-value>)",
        "training-bg": "rgb(var(--training-bg-rgb) / <alpha-value>)",
        "danger": "rgb(var(--danger-rgb) / <alpha-value>)",
        "danger-bg": "rgb(var(--danger-bg-rgb) / <alpha-value>)",
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
          // Texto laranja sobre tinta laranja suave (AA nos dois temas).
          ink: "hsl(var(--primary-ink))",
        },
        // Laranja de marca #FE4927: só acento não-textual (barra do menu, progresso).
        brand: "hsl(var(--brand))",
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info))",
          foreground: "hsl(var(--info-foreground))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        sidebar: {
          DEFAULT: "hsl(var(--sidebar-background))",
          foreground: "hsl(var(--sidebar-foreground))",
          primary: "hsl(var(--sidebar-primary))",
          accent: "hsl(var(--sidebar-accent))",
          border: "hsl(var(--sidebar-border))",
        },
      },
      borderRadius: {
        // --radius 12px: lg=12 (campos/menus), md=10 (botão/campo do protótipo), sm=8 (chip).
        xl: "calc(var(--radius) + 4px)", // 16px = cartão do protótipo
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      fontFamily: {
        // Redesign P2: Google Sans Flex (protótipo) em corpo e títulos; fallback Google Sans e fontes do sistema.
        // Quadro #3445: a fonte vem de public/fonts/fontes.css (Google Sans Flex servida pelo próprio app).
        sans: ["var(--font-sans)"],
        display: ["var(--font-sans)"],
      },
      // Quadro #3445: pesos 300, 400, 500 e 600; nada de 700 (bold/extrabold/black viram 600).
      fontWeight: { bold: "600", extrabold: "600", black: "600" },
      boxShadow: {
        // NÃO sobrescrever 'sm' — shadcn/ui (TabsTrigger ativo, etc.) usa shadow-sm e o
        // token dark (--shadow-sm) é forte demais para um pill. Só nomes novos, sem colisão.
        card: "var(--shadow-card)",
        elevated: "var(--shadow-elevated)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
      },
    },
  },
  plugins: [animate],
};

export default config;
