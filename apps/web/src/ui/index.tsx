/**
 * Kit d'interface de Sharetifact : petits composants accessibles, sans dépendance, stylés par ui.css
 * (tokens --ui-*). Les composants qui acceptent `render` se rendent dans l'élément fourni (par exemple
 * un <Link>), en lui passant classes et contenu.
 */
import {
  type ButtonHTMLAttributes,
  type ChangeEvent,
  type CSSProperties,
  type DragEvent,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
  cloneElement,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

export { ToastProvider, useToast } from "./toast";

type RenderElement = ReactElement<Record<string, unknown>>;

export function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(" ");
}

function renderInto(render: RenderElement, props: Record<string, unknown>): ReactElement {
  const own = render.props as { className?: string };
  return cloneElement(render, { ...props, className: cx(props.className as string, own.className) });
}

// ─── Boutons ────────────────────────────────────────────────────────────

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "link" | "negative";

type ActionButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  iconLeft?: ReactNode;
  loading?: boolean;
  fullWidth?: boolean;
  render?: RenderElement;
};

export function ActionButton({
  variant = "primary",
  iconLeft,
  loading,
  fullWidth,
  render,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ActionButtonProps) {
  const props = {
    ...rest,
    className: cx("ui-button", `ui-button--${variant}`, fullWidth && "ui-button--full", className),
    children: (
      <>
        {loading ? (
          <span className="ui-spinner ui-spinner--s" aria-hidden="true" />
        ) : (
          iconLeft && (
            <span className="ui-button__icon" aria-hidden="true">
              {iconLeft}
            </span>
          )
        )}
        <span>{children}</span>
      </>
    ),
  };
  if (render) return renderInto(render, props);
  return <button type={type} disabled={disabled || loading} aria-busy={loading || undefined} {...props} />;
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: ReactNode;
  "aria-label": string;
  render?: RenderElement;
};

export function IconButton({ icon, render, className, type = "button", ...rest }: IconButtonProps) {
  const props = { ...rest, className: cx("ui-icon-button", className), children: icon };
  if (render) return renderInto(render, props);
  return <button type={type} {...props} />;
}

// ─── Badges et tags ─────────────────────────────────────────────────────

export type BadgeStatus = "neutral" | "info" | "positive" | "warning" | "negative" | "inactive";

export function Badge({ status = "neutral", children }: { status?: BadgeStatus; children: ReactNode }) {
  return <span className={cx("ui-badge", `ui-badge--${status}`)}>{children}</span>;
}

type TagProps = HTMLAttributes<HTMLSpanElement> & {
  status?: "info";
  outlined?: boolean;
  onRemove?: () => void;
  removeLabel?: string;
  render?: RenderElement;
};

export function Tag({ status, outlined, onRemove, removeLabel, render, className, children, ...rest }: TagProps) {
  const cls = cx(
    "ui-tag",
    status && `ui-tag--${status}`,
    outlined && "ui-tag--outlined",
    render && "ui-tag--interactive",
    className,
  );
  if (render) return renderInto(render, { ...rest, className: cls, children });
  return (
    <span className={cls} {...rest}>
      {children}
      {onRemove && (
        <button type="button" className="ui-tag__remove" aria-label={removeLabel} onClick={onRemove}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </span>
  );
}

// ─── Champs de formulaire ───────────────────────────────────────────────

type FieldProps = {
  label?: ReactNode;
  /** Garde le libellé pour les lecteurs d'écran sans l'afficher (ex. champ dans un tableau). */
  hideLabel?: boolean;
  helpText?: ReactNode;
  error?: string;
  className?: string;
};

function Field({
  id,
  label,
  hideLabel,
  helpText,
  error,
  className,
  children,
}: FieldProps & { id: string; children: (describedBy: string | undefined) => ReactNode }) {
  const helpId = helpText ? `${id}-help` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className={cx("ui-field", error && "ui-field--error", className)}>
      {label && (
        <label className={cx("ui-field__label", hideLabel && "visually-hidden")} htmlFor={id}>
          {label}
        </label>
      )}
      {children(describedBy)}
      {helpText && (
        <p id={helpId} className="ui-field__help">
          {helpText}
        </p>
      )}
      {error && (
        <p id={errorId} className="ui-field__error">
          {error}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hideLabel,
  helpText,
  error,
  className,
  id,
  ...input
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field id={fieldId} label={label} hideLabel={hideLabel} helpText={helpText} error={error} className={className}>
      {(describedBy) => (
        <input
          id={fieldId}
          className="ui-input"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...input}
        />
      )}
    </Field>
  );
}

export function Textarea({
  label,
  hideLabel,
  helpText,
  error,
  className,
  id,
  ...input
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Field id={fieldId} label={label} hideLabel={hideLabel} helpText={helpText} error={error} className={className}>
      {(describedBy) => (
        <textarea
          id={fieldId}
          className="ui-input ui-textarea"
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...input}
        />
      )}
    </Field>
  );
}

export type DropdownOption = { value: string; label: string };

export function Dropdown({
  label,
  hideLabel,
  helpText,
  className,
  options,
  value,
  onValueChange,
  disabled,
}: FieldProps & {
  options: DropdownOption[];
  value: string;
  onValueChange: (value: string | null) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label} hideLabel={hideLabel} helpText={helpText} className={cx("ui-dropdown", className)}>
      {(describedBy) => (
        <select
          id={id}
          className="ui-input ui-select"
          value={value}
          disabled={disabled}
          aria-describedby={describedBy}
          onChange={(e) => onValueChange(e.target.value || null)}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function SearchField({
  clearLabel,
  onClear,
  className,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { clearLabel: string; onClear?: () => void }) {
  return (
    <div className={cx("ui-search", className)}>
      <svg className="ui-search__icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <circle cx="11" cy="11" r="7" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <input type="search" className="ui-input ui-search__input" {...input} />
      {onClear && input.value ? (
        <button type="button" className="ui-search__clear" aria-label={clearLabel} onClick={onClear}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      ) : null}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
  children: ReactNode;
}) {
  return (
    <label className="ui-checkbox">
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="ui-checkbox__label">{children}</span>
    </label>
  );
}

export function Switch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (e: ChangeEvent<HTMLInputElement>) => void;
}) {
  return <input type="checkbox" role="switch" className="ui-switch" checked={checked} onChange={onChange} />;
}

// ─── Fichiers ───────────────────────────────────────────────────────────

export type FileRejection = { file: File; reason: "type" | "size" };

export function FileUpload({
  accept,
  files,
  onFilesChange,
  maxFileSize,
  onFilesRejected,
  formatsText,
  helpText,
  describeFile,
  removeLabel,
  children,
}: {
  accept: string;
  files: File[];
  onFilesChange: (files: File[]) => void;
  maxFileSize: number;
  onFilesRejected?: (rejections: FileRejection[]) => void;
  formatsText?: ReactNode;
  helpText?: ReactNode;
  describeFile?: (file: File) => ReactNode;
  removeLabel?: (file: File) => string;
  children: ReactNode;
}) {
  const inputId = useId();
  const [over, setOver] = useState(false);
  const extensions = useMemo(
    () =>
      accept
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    [accept],
  );

  const take = (list: FileList | null) => {
    if (!list?.length) return;
    const accepted: File[] = [];
    const rejected: FileRejection[] = [];
    for (const file of Array.from(list)) {
      const name = file.name.toLowerCase();
      if (extensions.length && !extensions.some((ext) => name.endsWith(ext))) rejected.push({ file, reason: "type" });
      else if (file.size > maxFileSize) rejected.push({ file, reason: "size" });
      else accepted.push(file);
    }
    if (rejected.length) onFilesRejected?.(rejected);
    if (accepted.length) onFilesChange([...files, ...accepted]);
  };

  const onDrop = (e: DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setOver(false);
    take(e.dataTransfer.files);
  };

  return (
    <div className="ui-file-upload">
      <label
        htmlFor={inputId}
        className={cx("ui-file-upload__zone", over && "is-over")}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true">
          <path
            d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <span className="ui-file-upload__cta">{children}</span>
        {formatsText && <span className="ui-file-upload__formats">{formatsText}</span>}
        <input
          id={inputId}
          type="file"
          className="visually-hidden"
          accept={accept}
          onChange={(e) => {
            take(e.target.files);
            e.target.value = "";
          }}
        />
      </label>
      {helpText && <p className="ui-field__help">{helpText}</p>}
      {files.length > 0 && (
        <ul className="ui-file-upload__list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="ui-file-upload__file">
              <span className="ui-file-upload__name">{f.name}</span>
              {describeFile && <span className="ui-file-upload__meta">{describeFile(f)}</span>}
              <IconButton
                icon={
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                }
                aria-label={removeLabel?.(f) ?? `Retirer ${f.name}`}
                onClick={() => onFilesChange(files.filter((_, j) => j !== i))}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Onglets segmentés ──────────────────────────────────────────────────

const TabsContext = createContext<{ value: string; onValueChange: (v: string) => void; baseId: string } | null>(null);

function useTabs() {
  const ctx = useContext(TabsContext);
  if (!ctx) throw new Error("Composant d'onglet hors de <TabsSegmented>");
  return ctx;
}

export function TabsSegmented({
  value,
  onValueChange,
  children,
}: {
  value: string;
  onValueChange: (v: string) => void;
  children: ReactNode;
}) {
  const baseId = useId();
  return (
    <TabsContext.Provider value={{ value, onValueChange, baseId }}>
      <div className="ui-tabs">{children}</div>
    </TabsContext.Provider>
  );
}

export function TabsSegmentedList({ children, ...rest }: HTMLAttributes<HTMLDivElement>) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const i = tabs.indexOf(document.activeElement as HTMLButtonElement);
    const next = tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    next?.focus();
    next?.click();
  };
  return (
    <div role="tablist" className="ui-tabs__list" onKeyDown={onKeyDown} {...rest}>
      {children}
    </div>
  );
}

export function TabsSegmentedTab({ value, children }: { value: string; children: ReactNode }) {
  const tabs = useTabs();
  const selected = tabs.value === value;
  return (
    <button
      type="button"
      role="tab"
      id={`${tabs.baseId}-tab-${value}`}
      aria-controls={`${tabs.baseId}-panel-${value}`}
      aria-selected={selected}
      tabIndex={selected ? 0 : -1}
      className="ui-tabs__tab"
      onClick={() => tabs.onValueChange(value)}
    >
      {children}
    </button>
  );
}

export function TabsSegmentedPanel({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  const tabs = useTabs();
  if (tabs.value !== value) return null;
  return (
    <div
      role="tabpanel"
      id={`${tabs.baseId}-panel-${value}`}
      aria-labelledby={`${tabs.baseId}-tab-${value}`}
      className={className}
    >
      {children}
    </div>
  );
}

export function ChipGroup({
  options,
  value,
  onValueChange,
  "aria-label": ariaLabel,
}: {
  options: { value: string; label: ReactNode }[];
  value: string;
  onValueChange: (v: string) => void;
  "aria-label": string;
}) {
  return (
    <div className="ui-chips" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          className="ui-chip"
          aria-pressed={o.value === value}
          onClick={() => onValueChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ─── Messages et états ──────────────────────────────────────────────────

export type BannerStatus = "info" | "positive" | "alert" | "negative";

export function InformationBanner({
  status = "info",
  title,
  actions,
  role,
  children,
}: {
  status?: BannerStatus;
  title?: ReactNode;
  actions?: ReactNode;
  role?: "status" | "alert";
  children?: ReactNode;
}) {
  return (
    <div className={cx("ui-banner", `ui-banner--${status}`)} role={role}>
      <div className="ui-banner__body">
        {title && <p className="ui-banner__title">{title}</p>}
        {children && <div className="ui-banner__text">{children}</div>}
      </div>
      {actions && <div className="ui-banner__actions">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  titleRender,
  action,
  className,
  children,
}: {
  icon?: ReactNode;
  title: ReactNode;
  titleRender?: RenderElement;
  action?: ReactNode;
  className?: string;
  children?: ReactNode;
}) {
  const heading = titleRender ? (
    renderInto(titleRender, { className: "ui-empty__title", children: title })
  ) : (
    <h2 className="ui-empty__title">{title}</h2>
  );
  return (
    <div className={cx("ui-empty", className)}>
      {icon && (
        <span className="ui-empty__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      {heading}
      {children && <p className="ui-empty__text">{children}</p>}
      {action && <div className="ui-empty__action">{action}</div>}
    </div>
  );
}

export function Spinner({ size = "M", children }: { size?: "S" | "M" | "L"; children?: ReactNode }) {
  return (
    <span className="ui-spinner-wrap" role="status">
      <span className={cx("ui-spinner", `ui-spinner--${size.toLowerCase()}`)} aria-hidden="true" />
      {children && <span className="visually-hidden">{children}</span>}
    </span>
  );
}

export function Skeleton({
  shape = "text",
  lines = 1,
  className,
  style,
}: {
  shape?: "text" | "rect";
  lines?: number;
  className?: string;
  style?: CSSProperties;
}) {
  if (shape === "rect") return <span className={cx("ui-skeleton", "ui-skeleton--rect", className)} style={style} />;
  return (
    <span className={cx("ui-skeleton-lines", className)} style={style}>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="ui-skeleton" />
      ))}
    </span>
  );
}

// ─── Tableau ────────────────────────────────────────────────────────────

export type DataTableColumn<T> = { key: string; header: ReactNode; render: (row: T) => ReactNode };

export function DataTable<T>({
  caption,
  loading,
  rows,
  rowKey,
  columns,
}: {
  caption: string;
  loading?: boolean;
  rows: T[];
  rowKey: (row: T) => string;
  columns: DataTableColumn<T>[];
}) {
  return (
    <div className="ui-table-wrap">
      <table className="ui-table" aria-busy={loading || undefined}>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading ? (
            <tr>
              <td colSpan={columns.length}>
                <Spinner size="S">Chargement</Spinner>
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="ui-table__empty">
                Aucun résultat.
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)}>
                {columns.map((c) => (
                  <td key={c.key}>{c.render(row)}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

// ─── Fil d'Ariane ───────────────────────────────────────────────────────

export function Breadcrumb({ children, ...rest }: HTMLAttributes<HTMLElement>) {
  return (
    <nav className="ui-breadcrumb" {...rest}>
      <ol>{children}</ol>
    </nav>
  );
}

export function BreadcrumbItem({
  home,
  render,
  children,
  "aria-label": ariaLabel,
}: {
  home?: boolean;
  render?: RenderElement;
  children?: ReactNode;
  "aria-label"?: string;
}) {
  const content = home ? (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path
        d="M3 11l9-7 9 7v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  ) : (
    children
  );
  return (
    <li className="ui-breadcrumb__item">
      {render ? (
        renderInto(render, { className: "ui-breadcrumb__link", "aria-label": ariaLabel, children: content })
      ) : (
        <span aria-current="page" aria-label={ariaLabel}>
          {content}
        </span>
      )}
    </li>
  );
}

// ─── Menu déroulant ─────────────────────────────────────────────────────

const MenuContext = createContext<() => void>(() => {});

export function DropdownMenu({
  trigger,
  header,
  children,
}: {
  trigger: RenderElement;
  header?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    root.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'));
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div className="ui-menu" ref={root}>
      {cloneElement(trigger, {
        onClick: () => setOpen((o) => !o),
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? menuId : undefined,
      })}
      {open && (
        <div className="ui-menu__popover">
          {header && <div className="ui-menu__header">{header}</div>}
          <div id={menuId} role="menu" className="ui-menu__list" onKeyDown={onMenuKey}>
            <MenuContext.Provider value={close}>{children}</MenuContext.Provider>
          </div>
        </div>
      )}
    </div>
  );
}

export function DropdownMenuItem({
  icon,
  tone,
  onClick,
  children,
}: {
  icon?: ReactNode;
  tone?: "brand";
  onClick: () => void;
  children: ReactNode;
}) {
  const close = useContext(MenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      className={cx("ui-menu__item", tone && `ui-menu__item--${tone}`)}
      onClick={() => {
        close();
        onClick();
      }}
    >
      {icon && (
        <span className="ui-menu__icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span>{children}</span>
    </button>
  );
}

// ─── Fenêtres ───────────────────────────────────────────────────────────

function useModalDialog(open: boolean, onOpenChange: (open: boolean) => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const onCancel = (e: React.SyntheticEvent) => {
    e.preventDefault();
    onOpenChange(false);
  };
  const onBackdrop = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget) onOpenChange(false);
  };
  return { ref, onCancel, onClick: onBackdrop };
}

const CloseIcon = () => (
  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
  </svg>
);

export function SidePanel({
  open,
  onOpenChange,
  title,
  actions,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useModalDialog(open, onOpenChange);
  const titleId = useId();
  return (
    <dialog className="ui-side-panel" aria-labelledby={titleId} {...dialog}>
      <div className="ui-side-panel__head">
        <h2 id={titleId}>{title}</h2>
        <IconButton icon={<CloseIcon />} aria-label="Fermer" onClick={() => onOpenChange(false)} />
      </div>
      <div className="ui-side-panel__body">{open && children}</div>
      {actions && <div className="ui-side-panel__actions">{actions}</div>}
    </dialog>
  );
}

export function MessageModal({
  open,
  onOpenChange,
  status = "info",
  title,
  description,
  loading,
  actions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status?: "info" | "warning" | "negative";
  title: ReactNode;
  description?: ReactNode;
  loading?: boolean;
  actions: ReactNode;
}) {
  const dialog = useModalDialog(open, (o) => !loading && onOpenChange(o));
  const titleId = useId();
  const descId = useId();
  return (
    <dialog
      className={cx("ui-modal", `ui-modal--${status}`)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      aria-busy={loading || undefined}
      {...dialog}
    >
      <h2 id={titleId} className="ui-modal__title">
        {title}
      </h2>
      {description && (
        <p id={descId} className="ui-modal__text">
          {description}
        </p>
      )}
      <div className="ui-modal__actions">{actions}</div>
    </dialog>
  );
}
