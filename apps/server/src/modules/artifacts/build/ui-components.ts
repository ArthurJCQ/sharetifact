/**
 * Équivalents légers des composants shadcn/ui courants dans les artefacts générés par IA
 * (`import { Card } from "@/components/ui/card"`). Ils reprennent les noms, les props
 * courantes et les classes Tailwind de shadcn, sans dépendre de Radix.
 * Chaque entrée est une source JSX compilée avec l'artefact.
 */
export const UI_COMPONENTS: Record<string, string> = {
  button: `
import * as React from "react";
import { cn } from "@/lib/utils";
const variants = {
  default: "bg-primary text-primary-foreground hover:bg-primary/90",
  destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  link: "text-primary underline-offset-4 hover:underline",
};
const sizes = { default: "h-10 px-4 py-2", sm: "h-9 rounded-md px-3", lg: "h-11 rounded-md px-8", icon: "h-10 w-10" };
export function buttonVariants({ variant = "default", size = "default", className } = {}) {
  return cn("inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50", variants[variant] ?? variants.default, sizes[size] ?? sizes.default, className);
}
export const Button = React.forwardRef(({ className, variant, size, asChild, ...props }, ref) => (
  <button ref={ref} className={buttonVariants({ variant, size, className })} {...props} />
));
export default Button;
`,
  card: `
import * as React from "react";
import { cn } from "@/lib/utils";
export const Card = React.forwardRef(({ className, ...p }, ref) => <div ref={ref} className={cn("rounded-lg border bg-card text-card-foreground shadow-sm", className)} {...p} />);
export const CardHeader = React.forwardRef(({ className, ...p }, ref) => <div ref={ref} className={cn("flex flex-col space-y-1.5 p-6", className)} {...p} />);
export const CardTitle = React.forwardRef(({ className, ...p }, ref) => <h3 ref={ref} className={cn("text-2xl font-semibold leading-none tracking-tight", className)} {...p} />);
export const CardDescription = React.forwardRef(({ className, ...p }, ref) => <p ref={ref} className={cn("text-sm text-muted-foreground", className)} {...p} />);
export const CardContent = React.forwardRef(({ className, ...p }, ref) => <div ref={ref} className={cn("p-6 pt-0", className)} {...p} />);
export const CardFooter = React.forwardRef(({ className, ...p }, ref) => <div ref={ref} className={cn("flex items-center p-6 pt-0", className)} {...p} />);
`,
  badge: `
import * as React from "react";
import { cn } from "@/lib/utils";
const variants = {
  default: "border-transparent bg-primary text-primary-foreground hover:bg-primary/80",
  secondary: "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
  destructive: "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
  outline: "text-foreground",
};
export function Badge({ className, variant = "default", ...p }) {
  return <div className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors", variants[variant] ?? variants.default, className)} {...p} />;
}
export default Badge;
`,
  input: `
import * as React from "react";
import { cn } from "@/lib/utils";
export const Input = React.forwardRef(({ className, type, ...p }, ref) => (
  <input type={type} ref={ref} className={cn("flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", className)} {...p} />
));
export default Input;
`,
  textarea: `
import * as React from "react";
import { cn } from "@/lib/utils";
export const Textarea = React.forwardRef(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn("flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50", className)} {...p} />
));
export default Textarea;
`,
  label: `
import * as React from "react";
import { cn } from "@/lib/utils";
export const Label = React.forwardRef(({ className, ...p }, ref) => <label ref={ref} className={cn("text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70", className)} {...p} />);
export default Label;
`,
  alert: `
import * as React from "react";
import { cn } from "@/lib/utils";
const variants = { default: "bg-background text-foreground", destructive: "border-destructive/50 text-destructive [&>svg]:text-destructive" };
export const Alert = React.forwardRef(({ className, variant = "default", ...p }, ref) => (
  <div ref={ref} role="alert" className={cn("relative w-full rounded-lg border p-4 [&>svg~*]:pl-7 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg]:text-foreground", variants[variant] ?? variants.default, className)} {...p} />
));
export const AlertTitle = React.forwardRef(({ className, ...p }, ref) => <h5 ref={ref} className={cn("mb-1 font-medium leading-none tracking-tight", className)} {...p} />);
export const AlertDescription = React.forwardRef(({ className, ...p }, ref) => <div ref={ref} className={cn("text-sm [&_p]:leading-relaxed", className)} {...p} />);
`,
  separator: `
import * as React from "react";
import { cn } from "@/lib/utils";
export function Separator({ className, orientation = "horizontal", ...p }) {
  return <div role="separator" className={cn("shrink-0 bg-border", orientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]", className)} {...p} />;
}
export default Separator;
`,
  progress: `
import * as React from "react";
import { cn } from "@/lib/utils";
export function Progress({ className, value = 0, ...p }) {
  return (
    <div className={cn("relative h-4 w-full overflow-hidden rounded-full bg-secondary", className)} {...p}>
      <div className="h-full w-full flex-1 bg-primary transition-all" style={{ transform: \`translateX(-\${100 - (value || 0)}%)\` }} />
    </div>
  );
}
export default Progress;
`,
  tabs: `
import * as React from "react";
import { cn } from "@/lib/utils";
const Ctx = React.createContext({ value: undefined, setValue: () => {} });
export function Tabs({ defaultValue, value, onValueChange, className, children, ...p }) {
  const [inner, setInner] = React.useState(defaultValue);
  const current = value !== undefined ? value : inner;
  const setValue = (v) => { if (value === undefined) setInner(v); onValueChange?.(v); };
  return <Ctx.Provider value={{ value: current, setValue }}><div className={className} {...p}>{children}</div></Ctx.Provider>;
}
export function TabsList({ className, ...p }) {
  return <div role="tablist" className={cn("inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground", className)} {...p} />;
}
export function TabsTrigger({ className, value, ...p }) {
  const ctx = React.useContext(Ctx);
  const active = ctx.value === value;
  return <button type="button" role="tab" aria-selected={active} data-state={active ? "active" : "inactive"} onClick={() => ctx.setValue(value)} className={cn("inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium ring-offset-background transition-all focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50", active && "bg-background text-foreground shadow-sm", className)} {...p} />;
}
export function TabsContent({ className, value, ...p }) {
  const ctx = React.useContext(Ctx);
  if (ctx.value !== value) return null;
  return <div role="tabpanel" className={cn("mt-2 ring-offset-background focus-visible:outline-none", className)} {...p} />;
}
`,
  switch: `
import * as React from "react";
import { cn } from "@/lib/utils";
export function Switch({ checked, defaultChecked, onCheckedChange, disabled, className, ...p }) {
  const [inner, setInner] = React.useState(!!defaultChecked);
  const on = checked !== undefined ? checked : inner;
  const toggle = () => { if (checked === undefined) setInner(!on); onCheckedChange?.(!on); };
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} data-state={on ? "checked" : "unchecked"} onClick={toggle} className={cn("peer inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50", on ? "bg-primary" : "bg-input", className)} {...p}>
      <span className={cn("pointer-events-none block h-5 w-5 rounded-full bg-background shadow-lg ring-0 transition-transform", on ? "translate-x-5" : "translate-x-0")} />
    </button>
  );
}
export default Switch;
`,
  checkbox: `
import * as React from "react";
import { cn } from "@/lib/utils";
export function Checkbox({ checked, defaultChecked, onCheckedChange, className, ...p }) {
  const [inner, setInner] = React.useState(!!defaultChecked);
  const on = checked !== undefined ? !!checked : inner;
  return <input type="checkbox" checked={on} onChange={(e) => { if (checked === undefined) setInner(e.target.checked); onCheckedChange?.(e.target.checked); }} className={cn("h-4 w-4 shrink-0 rounded-sm border border-primary accent-[hsl(var(--primary))]", className)} {...p} />;
}
export default Checkbox;
`,
  slider: `
import * as React from "react";
import { cn } from "@/lib/utils";
export function Slider({ value, defaultValue, onValueChange, min = 0, max = 100, step = 1, className, ...p }) {
  const [inner, setInner] = React.useState((defaultValue ?? [min])[0]);
  const current = value !== undefined ? value[0] : inner;
  return <input type="range" min={min} max={max} step={step} value={current} onChange={(e) => { const v = Number(e.target.value); if (value === undefined) setInner(v); onValueChange?.([v]); }} className={cn("w-full accent-[hsl(var(--primary))]", className)} {...p} />;
}
export default Slider;
`,
  select: `
import * as React from "react";
import { cn } from "@/lib/utils";
const Ctx = React.createContext(null);
export function Select({ value, defaultValue, onValueChange, children }) {
  const [inner, setInner] = React.useState(defaultValue);
  const [open, setOpen] = React.useState(false);
  const labels = React.useRef({});
  const current = value !== undefined ? value : inner;
  const select = (v) => { if (value === undefined) setInner(v); onValueChange?.(v); setOpen(false); };
  return <Ctx.Provider value={{ value: current, select, open, setOpen, labels }}><div className="relative">{children}</div></Ctx.Provider>;
}
export function SelectTrigger({ className, children, ...p }) {
  const ctx = React.useContext(Ctx);
  return <button type="button" onClick={() => ctx.setOpen(!ctx.open)} className={cn("flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2", className)} {...p}>{children}<span aria-hidden className="ml-2 opacity-50">▾</span></button>;
}
export function SelectValue({ placeholder }) {
  const ctx = React.useContext(Ctx);
  const label = ctx.value !== undefined ? ctx.labels.current[ctx.value] ?? ctx.value : undefined;
  return <span className={cn(label === undefined && "text-muted-foreground")}>{label ?? placeholder}</span>;
}
export function SelectContent({ className, children }) {
  const ctx = React.useContext(Ctx);
  return <div className={cn("absolute z-50 mt-1 max-h-72 w-full min-w-[8rem] overflow-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md", !ctx.open && "hidden", className)}>{children}</div>;
}
export function SelectItem({ value, className, children }) {
  const ctx = React.useContext(Ctx);
  ctx.labels.current[value] = children;
  return <div role="option" aria-selected={ctx.value === value} onClick={() => ctx.select(value)} className={cn("relative flex w-full cursor-pointer select-none items-center rounded-sm py-1.5 px-2 text-sm outline-none hover:bg-accent hover:text-accent-foreground", ctx.value === value && "font-semibold", className)}>{children}</div>;
}
export function SelectGroup({ children }) { return <div>{children}</div>; }
export function SelectLabel({ className, ...p }) { return <div className={cn("py-1.5 px-2 text-sm font-semibold", className)} {...p} />; }
`,
};

/** Fonction utilitaire `cn` de shadcn (sans tailwind-merge : la dernière classe l'emporte rarement, c'est suffisant ici). */
export const LIB_UTILS = `
export function cn(...inputs) {
  const out = [];
  const add = (v) => {
    if (!v) return;
    if (typeof v === "string" || typeof v === "number") out.push(String(v));
    else if (Array.isArray(v)) v.forEach(add);
    else if (typeof v === "object") for (const k in v) if (v[k]) out.push(k);
  };
  inputs.forEach(add);
  return out.join(" ");
}
`;

/** Variables CSS du thème clair de shadcn/ui. */
export const SHADCN_CSS_VARIABLES = `:root {
  --background: 0 0% 100%; --foreground: 222.2 84% 4.9%;
  --card: 0 0% 100%; --card-foreground: 222.2 84% 4.9%;
  --popover: 0 0% 100%; --popover-foreground: 222.2 84% 4.9%;
  --primary: 222.2 47.4% 11.2%; --primary-foreground: 210 40% 98%;
  --secondary: 210 40% 96.1%; --secondary-foreground: 222.2 47.4% 11.2%;
  --muted: 210 40% 96.1%; --muted-foreground: 215.4 16.3% 46.9%;
  --accent: 210 40% 96.1%; --accent-foreground: 222.2 47.4% 11.2%;
  --destructive: 0 84.2% 60.2%; --destructive-foreground: 210 40% 98%;
  --border: 214.3 31.8% 91.4%; --input: 214.3 31.8% 91.4%; --ring: 222.2 84% 4.9%;
  --radius: 0.5rem;
}
* { border-color: hsl(var(--border)); }
body { background-color: hsl(var(--background)); color: hsl(var(--foreground)); }`;

const color = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;

/** Extension du thème Tailwind pour les classes shadcn (bg-primary, text-muted-foreground…). */
export const SHADCN_THEME = {
  extend: {
    colors: {
      border: color("border"),
      input: color("input"),
      ring: color("ring"),
      background: color("background"),
      foreground: color("foreground"),
      primary: { DEFAULT: color("primary"), foreground: color("primary-foreground") },
      secondary: { DEFAULT: color("secondary"), foreground: color("secondary-foreground") },
      destructive: { DEFAULT: color("destructive"), foreground: color("destructive-foreground") },
      muted: { DEFAULT: color("muted"), foreground: color("muted-foreground") },
      accent: { DEFAULT: color("accent"), foreground: color("accent-foreground") },
      popover: { DEFAULT: color("popover"), foreground: color("popover-foreground") },
      card: { DEFAULT: color("card"), foreground: color("card-foreground") },
    },
    borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
  },
};
