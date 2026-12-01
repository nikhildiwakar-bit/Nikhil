"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Input, Label, Select, Textarea } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { ApiError, api } from "@/lib/api-client";
import { toDateInput, toLocalInput } from "@/lib/format";
import { cn } from "@/lib/utils";
import { shrinkImage } from "@/lib/image";
import { Camera, X } from "lucide-react";

export type FieldDef = {
  name: string;
  label: string;
  type?:
    | "text"
    | "email"
    | "number"
    | "date"
    | "datetime"
    | "select"
    | "textarea"
    | "checkbox"
    | "url"
    | "color"
    | "password"
    | "photo";
  required?: boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  help?: string;
  min?: number;
  max?: number;
  maxLength?: number;
  defaultValue?: string | number | boolean | null;
  /** For type "photo": after the record is created, PUT the picture here (":id" = new record id). */
  photoUploadUrl?: string;
  /** Span both columns on wide screens. */
  wide?: boolean;
};

type Props = {
  fields: FieldDef[];
  method: "POST" | "PATCH" | "PUT";
  action: string;
  submitLabel: string;
  successMessage: string;
  /** Navigate here on success; ":id" is replaced with the created record's id. */
  redirectTo?: string;
  resetOnSuccess?: boolean;
  className?: string;
};

function initialValue(f: FieldDef) {
  if (f.type === "checkbox") return Boolean(f.defaultValue);
  if (f.type === "photo") return "";
  if (f.type === "datetime") return toLocalInput(f.defaultValue as string | null);
  if (f.type === "date") return toDateInput(f.defaultValue as string | null);
  return f.defaultValue == null ? "" : String(f.defaultValue);
}

function findId(data: unknown): string | undefined {
  if (!data || typeof data !== "object") return;
  const o = data as Record<string, unknown>;
  if (typeof o.id === "string") return o.id;
  for (const v of Object.values(o))
    if (v && typeof v === "object" && typeof (v as { id?: unknown }).id === "string")
      return (v as { id: string }).id;
}

/**
 * Config-driven form used across modules. Browser constraints give instant
 * feedback; the server's Zod validation is authoritative and its field errors
 * are shown inline.
 */
export function ResourceForm({
  fields,
  method,
  action,
  submitLabel,
  successMessage,
  redirectTo,
  resetOnSuccess,
  className,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, initialValue(f)])),
  );
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setErrors({});
    setFormError(null);
    const payload: Record<string, unknown> = {};
    for (const f of fields) {
      const v = values[f.name];
      if (f.type === "datetime") payload[f.name] = v ? new Date(v as string).toISOString() : null;
      else if (f.type === "photo") continue;
      else if (f.type === "number") payload[f.name] = v === "" ? null : Number(v);
      else payload[f.name] = v;
    }
    try {
      const data = await api(method, action, payload);
      for (const f of fields) {
        const pic = values[f.name];
        if (f.type !== "photo" || !pic || !f.photoUploadUrl) continue;
        const newId = findId(data);
        if (!newId) continue;
        try {
          await api("PUT", f.photoUploadUrl.replace(":id", newId), { dataUrl: pic });
        } catch {
          toast.error("Saved, but the photo couldn't be uploaded. Add it from the player's page.");
        }
      }
      toast.success(successMessage);
      if (
        data &&
        typeof data === "object" &&
        (data as { inviteEmailed?: boolean }).inviteEmailed === false
      ) {
        toast.error(
          "E-mail isn't configured, so the invite link was written to the server log instead.",
        );
      }
      if (resetOnSuccess)
        setValues(
          Object.fromEntries(
            fields.map((f) => [f.name, initialValue({ ...f, defaultValue: null })]),
          ),
        );
      if (redirectTo) router.push(redirectTo.replace(":id", findId(data) ?? ""));
      router.refresh();
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors ?? {});
        setFormError(err.message);
      } else setFormError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  const set = (name: string, v: string | boolean) => setValues((s) => ({ ...s, [name]: v }));

  return (
    <form
      onSubmit={onSubmit}
      noValidate={false}
      className={cn("grid gap-4 sm:grid-cols-2", className)}
    >
      {fields.map((f) => {
        const id = `f-${f.name}`;
        const err = errors[f.name]?.[0];
        const common = {
          id,
          name: f.name,
          required: f.required,
          "aria-invalid": err ? true : undefined,
          "aria-describedby": err ? `${id}-err` : undefined,
        };
        return (
          <div
            key={f.name}
            className={cn(
              "flex flex-col gap-1.5",
              (f.wide || f.type === "textarea") && "sm:col-span-2",
              f.type === "checkbox" && "flex-row items-center gap-2 self-end pb-2",
            )}
          >
            {f.type === "photo" ? (
              <PhotoField
                id={id}
                label={f.label}
                value={values[f.name] as string}
                onChange={(v) => set(f.name, v)}
                onError={(m) => setFormError(m)}
              />
            ) : f.type === "checkbox" ? (
              <>
                <input
                  type="checkbox"
                  {...common}
                  checked={Boolean(values[f.name])}
                  onChange={(e) => set(f.name, e.target.checked)}
                  className="h-4 w-4 accent-[hsl(var(--primary))]"
                />
                <Label htmlFor={id}>{f.label}</Label>
              </>
            ) : (
              <>
                <Label htmlFor={id}>
                  {f.label}
                  {f.required && <span className="text-danger"> *</span>}
                </Label>
                {f.type === "select" ? (
                  <Select
                    {...common}
                    value={values[f.name] as string}
                    onChange={(e) => set(f.name, e.target.value)}
                  >
                    {!f.required && <option value="">—</option>}
                    {f.options?.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </Select>
                ) : f.type === "textarea" ? (
                  <Textarea
                    {...common}
                    value={values[f.name] as string}
                    placeholder={f.placeholder}
                    maxLength={f.maxLength}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                ) : (
                  <Input
                    {...common}
                    type={f.type === "datetime" ? "datetime-local" : (f.type ?? "text")}
                    value={values[f.name] as string}
                    placeholder={f.placeholder}
                    min={f.min}
                    max={f.max}
                    maxLength={f.maxLength}
                    onChange={(e) => set(f.name, e.target.value)}
                  />
                )}
                {f.help && !err && <p className="text-xs text-muted-foreground">{f.help}</p>}
              </>
            )}
            {err && (
              <p id={`${id}-err`} role="alert" className="text-sm text-danger">
                {err}
              </p>
            )}
          </div>
        );
      })}
      <div className="flex flex-col gap-3 sm:col-span-2">
        <FieldError message={formError ?? undefined} />
        <div>
          <Button type="submit" loading={pending}>
            {submitLabel}
          </Button>
        </div>
      </div>
    </form>
  );
}

/** Pick a picture from the gallery or take one with the camera (phones offer both). */
function PhotoField({
  id,
  label,
  value,
  onChange,
  onError,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  onError: (m: string) => void;
}) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-dashed bg-muted text-muted-foreground">
        {value ? (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of the chosen picture
          <img src={value} alt="Chosen photo" className="h-full w-full object-cover" />
        ) : (
          <Camera className="h-7 w-7" aria-hidden />
        )}
      </div>
      <div className="flex flex-col items-start gap-1.5">
        <Label htmlFor={id}>{label}</Label>
        <input
          id={id}
          type="file"
          accept="image/*"
          className="text-sm file:mr-3 file:rounded-md file:border file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            try {
              onChange(await shrinkImage(file));
            } catch (err) {
              onError(err instanceof Error ? err.message : "Couldn't read that image");
              e.target.value = "";
            }
          }}
        />
        <p className="text-xs text-muted-foreground">
          On a phone you can take a picture or choose one from the gallery.
        </p>
        {value && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="inline-flex items-center gap-1 text-xs text-danger hover:underline"
          >
            <X className="h-3 w-3" /> Remove
          </button>
        )}
      </div>
    </div>
  );
}
