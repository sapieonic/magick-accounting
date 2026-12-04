import type { ChangeEvent, Dispatch, SetStateAction } from "react";

type InputEvent = ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>;

/**
 * `{ value, onChange }` for a string field of a state object, to spread on an
 * input, select or textarea: `<input {...bind("name")} />`.
 */
export function binder<T extends object>(state: T, set: Dispatch<SetStateAction<T>>) {
  return (key: keyof T & string) => ({
    value: String(state[key] ?? ""),
    onChange: (e: InputEvent) => set((prev) => ({ ...prev, [key]: e.target.value })),
  });
}
