export type PickerKind = 'date' | 'datetime-local' | 'time';

/** Stands for a value that the person started and did not finish. No parser accepts it. */
export const unfinished = '…';

export interface DateFieldProps {
  label: string;
  /** `2026-12-31`, `2026-12-31 09:30` or `09:30`, as the forms parse it. */
  value: string;
  onChange(value: string): void;
  kind?: PickerKind;
}
